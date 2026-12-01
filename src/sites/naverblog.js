/**
 * Naver blog posts. Discord shows only the blog's name today: blog.naver.com serves a frameset, and the post
 * itself lives in an inner page. The mobile post page has everything, so that is what is read.
 *
 * Accepted links:
 *   blog.naver.com/<blog>/<post>                          m.blog.naver.com/<blog>/<post>
 *   blog.naver.com/PostView.naver?blogId=…&logNo=…        m.blog.naver.com/PostView.naver?blogId=…&logNo=…   (.nhn too)
 *   blog.naver.com/<blog>?Redirect=Log&logNo=…
 */
import { decodeEntities, escapeMarkdown, fmt, htmlToText, truncate } from '../core/text.js'
import { fitPayload } from '../core/page.js'

const COLOR = 0x03c75a
const BLOG = /^[A-Za-z0-9_-]{1,50}$/
const POST = /^[1-9]\d{0,15}$/
const FIRST_PART = 100_000   // 지도가 없는 글은 앞부분(제목·첫 문단·첫 그림)만 읽는다

/** @returns {{ blog: string, post: string, original: string, fetchUrl: string } | null} */
export function match(url) {
  const host = url.hostname.toLowerCase()
  if (host !== 'blog.naver.com' && host !== 'm.blog.naver.com') return null
  const parts = url.pathname.split('/').filter(Boolean)
  let blog, post
  if (parts.length === 1 && /^PostView\.(naver|nhn)$/.test(parts[0])) {
    blog = url.searchParams.get('blogId'); post = url.searchParams.get('logNo')
  } else if (parts.length === 2) {
    ;[blog, post] = parts
  } else if (parts.length === 1 && host === 'blog.naver.com' && url.searchParams.get('logNo')) {
    blog = parts[0]; post = url.searchParams.get('logNo')
  }
  if (!BLOG.test(blog || '') || !POST.test(post || '')) return null
  const mobile = host === 'm.blog.naver.com'
  return {
    blog, post,
    original: `https://${mobile ? 'm.' : ''}blog.naver.com/${blog}/${post}`,
    fetchUrl: `https://m.blog.naver.com/${blog}/${post}`,
  }
}

const meta = (head, name) => {
  const m = head.match(new RegExp(`<meta\\s+property="${name}"\\s+content="([^"]*)"`))
  return m ? decodeEntities(m[1]).trim() : null
}
const attr = (block, name) => {
  const m = block.match(new RegExp(`\\b${name}="([^"]*)"`))
  return m ? decodeEntities(m[1]) : null
}

/** First post photo (not banners or stickers), at a size Discord shows well. */
function firstPhoto(body) {
  for (const tag of body.match(/<img\b[^>]*class="se-image-resource[^"]*"[^>]*>/g) || []) {
    const src = attr(tag, 'data-lazy-src') || attr(tag, 'src')
    if (!src || !/^https:\/\/mblogthumb-phinf\.pstatic\.net\//.test(src)) continue
    const url = new URL(src)
    url.searchParams.set('type', 'w480')   // 치지직 생방송 그림과 비슷한 크기(가로 사진 480px)
    return url.href
  }
  return null
}

/** Places pinned in the post (restaurant, café, sights…), from the map blocks' data; each place once. */
function places(body) {
  const found = new Map()
  for (const m of body.matchAll(/data-linktype="map"\s+data-linkdata='([^']*)'/g)) {
    try {
      const data = JSON.parse(decodeEntities(m[1]))
      const name = typeof data.name === 'string' ? data.name.trim() : ''
      if (!name) continue
      const id = /^\d{1,15}$/.test(String(data.placeId)) ? String(data.placeId) : null
      const key = id || name
      if (!found.has(key)) found.set(key, { name, address: typeof data.address === 'string' ? data.address.trim() : null, id })
    } catch {
      // 깨진 지도 데이터는 건너뛴다
    }
  }
  return [...found.values()]
}

/** Exported for tests. Mobile post page → fields, or null for private, deleted or unreadable posts. */
export function parsePost(page) {
  page = String(page)
  const headEnd = page.indexOf('</head>')
  const head = headEnd > 0 ? page.slice(0, headEnd) : page.slice(0, 20_000)
  const title = meta(head, 'og:title')
  if (!title) return null
  const propsAt = page.indexOf('id="_post_property"')
  const props = propsAt > 0 ? page.slice(propsAt, page.indexOf('>', propsAt) + 1) : ''
  const mainAt = page.indexOf('class="se-main-container"')
  const body = mainAt > 0 ? page.slice(mainAt).replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '') : ''
  const paragraphs = [...body.matchAll(/<p class="se-text-paragraph[^"]*"[^>]*>([\s\S]*?)<\/p>/g)]
    .map((m) => htmlToText(m[1]).replace(/[​\s]+/g, ' ').trim())
    .filter(Boolean)
  // 옛 편집기 글은 문단 구조가 달라서 네이버가 만든 요약을 쓴다
  const description = (meta(head, 'og:description') || '').replace(/\s*\.\.\.$/, '…')
  const added = Number(attr(props, 'addDate'))
  const comments = Number(attr(props, 'commentCount'))
  const siteName = meta(head, 'og:site_name') || ''
  return {
    title,
    blogName: attr(props, 'blogName') || siteName.replace(/^네이버 블로그\s*\|\s*/, '') || null,
    nick: meta(head, 'naverblog:nickname'),
    postedAt: Number.isFinite(added) && added > 0 ? Math.floor(added / 1000) : null,
    comments: Number.isFinite(comments) && attr(props, 'commentCount') !== null ? comments : null,
    text: paragraphs.length ? paragraphs.join('\n') : description,
    image: firstPhoto(body) || meta(head, 'og:image'),
    places: places(body),
  }
}

/** Exported for tests. Fields → card. */
export function buildCard(post, { url, brand }) {
  const lines = post.text.split('\n').filter((line) => line.trim())
  const stats = [
    post.nick && escapeMarkdown(post.nick),
    post.comments != null && `댓글 ${fmt(post.comments)}`,
    post.postedAt && `<t:${post.postedAt}:R>`,
  ].filter(Boolean).join(' · ')
  // 장소가 하나면 이름·주소·지도 버튼, 여럿이면(여행 글) 첫 장소 외 몇 곳만: 첫 장소가 글의 주인공이 아닐 수 있다
  const [place, ...more] = post.places
  const placeLine = place && (more.length
    ? `📍 ${escapeMarkdown(place.name)} 외 ${more.length}곳`
    : `📍 **${escapeMarkdown(place.name)}**${place.address ? ` · ${escapeMarkdown(place.address)}` : ''}`)
  const component = fitPayload((level) => {
    const excerpt = truncate(lines.slice(0, [4, 3, 2, 0][level]).join('\n'), [200, 130, 70, 0][level])
    // 원문 보기 버튼은 두지 않는다(붙인 링크가 이미 연다). 지도 보기만: 다른 곳으로 가는 버튼
    const buttons = place?.id && !more.length ? [{ type: 2, style: 5, label: '지도 보기', url: `https://map.naver.com/p/entry/place/${place.id}` }] : []
    return {
      type: 17,
      accent_color: COLOR,
      components: [
        { type: 10, content: `-# 네이버 블로그${post.blogName ? ` · ${escapeMarkdown(post.blogName)}` : ''}` },
        { type: 10, content: `### ${escapeMarkdown(truncate(post.title, level < 2 ? 90 : 50))}` },
        excerpt && { type: 10, content: escapeMarkdown(excerpt) },
        placeLine && { type: 10, content: placeLine },
        level < 3 && post.image && { type: 12, items: [{ media: { url: post.image } }] },
        { type: 10, content: `-# ${stats}${brand ? `${stats ? ' · ' : ''}${escapeMarkdown(brand)}` : ''}` },
        buttons.length && { type: 1, components: buttons },
      ].filter(Boolean),
    }
  }, 4)
  return {
    component,
    og: {
      title: post.title,
      description: truncate(lines.join(' '), 150),
      siteName: `네이버 블로그${post.blogName ? ` · ${post.blogName}` : ''}`,
      image: post.image,
      url,
      color: COLOR,
    },
  }
}

export const naverblog = {
  name: 'naverblog',
  match,
  async card(m, { fetchPage, brand }) {
    // 지도(장소)가 있는 글은 장소를 다 세려고 끝까지 읽고, 아니면 앞부분에서 멈춘다
    let hasMap = null
    const stop = (piece, chars) => {
      if (hasMap === null) {
        const flag = piece.match(/hasNaverMap="(true|false)"/)
        if (flag) hasMap = flag[1] === 'true'
      }
      return !hasMap && chars > FIRST_PART
    }
    const page = await fetchPage(m.fetchUrl, (final) => final.hostname === 'm.blog.naver.com', { stop })
    if (!page) return null
    const post = parsePost(page.html)
    return post ? buildCard(post, { url: `https://blog.naver.com/${m.blog}/${m.post}`, brand }) : null
  },
}
