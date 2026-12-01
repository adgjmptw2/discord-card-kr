/**
 * DCInside gallery posts. Discord shows no preview at all for these links today.
 *
 * Accepted links (anything else is not ours):
 *   gall.dcinside.com/board/view/?id=<gallery>&no=<post>            (main gallery)
 *   gall.dcinside.com/mgallery/board/view/?id=…&no=…                 (minor gallery)
 *   gall.dcinside.com/mini/board/view/?id=…&no=…                     (mini gallery)
 *   gall.dcinside.com/<gallery>/<post>                               (share link)
 *   m.dcinside.com/board/<gallery>/<post>, m.dcinside.com/mini/<gallery>/<post>   (mobile)
 */
import { decodeEntities, elementAt, escapeMarkdown, fmt, htmlToText, truncate } from '../core/text.js'
import { fitPayload } from '../core/page.js'

const COLOR = 0x3b4890
const GALLERY = /^[A-Za-z0-9_]{1,40}$/
const POST = /^[1-9]\d{0,11}$/
const KINDS = { '': '', mgallery: 'mgallery/', mini: 'mini/' }

const valid = (id, no) => GALLERY.test(id || '') && POST.test(no || '')

/** @returns {{ id: string, no: string, kind: string|null, original: string, fetchUrl: string } | null} */
export function match(url) {
  const host = url.hostname.toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)
  let id, no, kind = null, original
  if (host === 'gall.dcinside.com') {
    const view = url.pathname.match(/^\/(?:(mgallery|mini)\/)?board\/view\/?$/)
    if (view) {
      id = url.searchParams.get('id'); no = url.searchParams.get('no'); kind = view[1] || ''
    } else if (parts.length === 2) {
      ;[id, no] = parts
      original = `https://gall.dcinside.com/${id}/${no}`
    }
  } else if (host === 'm.dcinside.com') {
    if (parts.length === 3 && (parts[0] === 'board' || parts[0] === 'mini')) {
      ;[, id, no] = parts
      if (parts[0] === 'mini') kind = 'mini'
      original = `https://m.dcinside.com/${parts[0]}/${id}/${no}`
    }
  }
  if (!valid(id, no)) return null
  // 갤러리 종류를 모르면 일반 갤러리 주소로 읽는다: 디시가 맞는 종류로 넘겨 준다
  const fetchUrl = `https://gall.dcinside.com/${KINDS[kind ?? '']}board/view/?id=${id}&no=${no}`
  return { id, no, kind, original: original ?? fetchUrl, fetchUrl }
}

const pick = (html, re) => { const m = html.match(re); return m ? decodeEntities(m[1]).trim() : null }
const count = (html, re) => { const v = pick(html, re); const n = v == null ? NaN : Number(v.replace(/[^\d]/g, '')); return Number.isFinite(n) ? n : null }

/** Exported for tests. Post page HTML → fields, or null when it is not a readable post (deleted, adult-gated…). */
export function parsePost(page) {
  page = String(page)
  // 페이지 전체(300KB대)를 훑지 않고 머리말과 글 부분만 읽는다: 무료 요금제 CPU 10ms 안에 들게
  const headEnd = page.indexOf('</head>')
  const head = headEnd > 0 ? page.slice(0, headEnd) : page.slice(0, 60_000)
  const postAt = page.indexOf('class="title_subject"')
  if (postAt < 0) return null
  const postEnd = page.indexOf('btn_recommend_box', postAt)
  // 본문 안 스크립트에 든 "</div>" 같은 글자가 본문 끝으로 읽히지 않게 스크립트·스타일을 먼저 지운다
  const html = page.slice(Math.max(0, postAt - 200), postEnd > 0 ? postEnd : postAt + 400_000)
    .replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, '')
  const title = pick(html, /<span class="title_subject">([\s\S]*?)<\/span>/)
  if (!title) return null
  const pageTitle = pick(head, /<title>([^<]*)<\/title>/) || ''
  const bodyAt = html.search(/<div class="write_div"/)
  const body = bodyAt >= 0 ? elementAt(html, bodyAt, 'div') : ''
  const hasImage = [...body.matchAll(/<img\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((tag) => !/dccon|written_dccon/i.test(tag))
    .some((tag) => /\bsrc="https:\/\/dcimg\d*\.dcinside\.co\.kr\//.test(tag))
  // 본문 그림 주소는 디시 페이지에서 온 요청만 받는다(403). 공유용 대표 그림(og:image)은 누구나 받는다.
  // 그림 없는 글의 대표 그림은 갤러리 기본 그림이라 본문에 그림이 있을 때만 쓴다.
  const shareImage = pick(head, /<meta property="og:image" content="(https:\/\/dcimg\d*\.dcinside\.co\.kr\/[^"]+)"/)
  const date = pick(html, /<span class="gall_date"[^>]*title="([^"]+)"/)
  const kst = date && date.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/)
  return {
    title: htmlToText(title),
    head: (pick(html, /<span class="title_headtext">([^<]*)<\/span>/) || '').replace(/^\[|\]$/g, '') || null,
    gallery: pageTitle.includes(' - ') ? pageTitle.slice(pageTitle.lastIndexOf(' - ') + 3).trim() : null,
    nick: pick(html, /<div class="gall_writer[^"]*"[^>]*data-nick="([^"]*)"/),
    postedAt: kst ? Date.UTC(+kst[1], +kst[2] - 1, +kst[3], +kst[4] - 9, +kst[5], +kst[6]) / 1000 : null,
    views: count(html, /<span class="gall_count">([^<]*)<\/span>/),
    up: count(html, /<span class="gall_reply_num">([^<]*)<\/span>/),
    comments: count(html, /<span class="gall_comment">(?:<a[^>]*>)?([^<]*)/),
    text: htmlToText(body),
    image: hasImage ? shareImage : null,
  }
}

/** Exported for tests. Fields → card (component embed + Open Graph). */
export function buildCard(post, { url, brand }) {
  const lines = post.text.split('\n').filter((line) => line.trim())
  const title = (post.head ? `[${post.head}] ` : '') + post.title
  const stats = [
    post.nick && escapeMarkdown(post.nick),
    post.views != null && `조회 ${fmt(post.views)}`,
    post.up != null && `추천 ${fmt(post.up)}`,
    post.comments != null && `댓글 ${fmt(post.comments)}`,
    post.postedAt && `<t:${post.postedAt}:R>`,
  ].filter(Boolean).join(' · ')
  const component = fitPayload((level) => {
    const excerpt = truncate(lines.slice(0, [5, 3, 2, 0][level]).join('\n'), [220, 140, 70, 0][level])
    // 디시 대표 그림 주소는 확장자가 없지만 디스코드가 받아 준다(12/01 디스코드에서 확인)
    const media = level < 3 && post.image
    return {
      type: 17,
      accent_color: COLOR,
      components: [
        { type: 10, content: `-# 디시인사이드${post.gallery ? ` · ${escapeMarkdown(post.gallery)}` : ''}` },
        // 제목은 링크로 만들지 않는다: 디스코드는 링크 글자 안의 \ 표시를 그대로 보여 준다("\[일반\]"). 이동은 버튼으로
        { type: 10, content: `### ${escapeMarkdown(truncate(title, level < 2 ? 90 : 50))}` },
        excerpt && { type: 10, content: escapeMarkdown(excerpt) },
        media && { type: 12, items: [{ media: { url: post.image } }] },
        { type: 10, content: `-# ${stats}${brand ? ` · ${escapeMarkdown(brand)}` : ''}` },
      ].filter(Boolean),
    }
  }, 4)
  return {
    component,
    og: {
      title,
      description: truncate(post.text.replace(/\n+/g, ' '), 150),
      siteName: `디시인사이드${post.gallery ? ` · ${post.gallery}` : ''}`,
      image: post.image,
      url,
      color: COLOR,
    },
  }
}

export const dcinside = {
  name: 'dcinside',
  match,
  /** @param {ReturnType<typeof match>} m */
  async card(m, { fetchPage, brand }) {
    // 글 본문 뒤(추천 버튼)부터는 댓글·광고라 받지 않는다
    const page = await fetchPage(m.fetchUrl, (final) => final.hostname === 'gall.dcinside.com', { stop: 'btn_recommend_box' })
    if (!page) return null
    const post = parsePost(page.html)
    return post ? buildCard(post, { url: page.url, brand }) : null
  },
}
