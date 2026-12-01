/**
 * Arca.live posts. Discord shows a small picture today (the page has no large-image tag). The card shows the
 * channel, category, the post's first lines, its first picture, and author · views · votes · comments · time.
 *
 * Accepted links: arca.live/b/<channel>/<post>
 */
import { decodeEntities, elementAt, escapeMarkdown, fmt, htmlToText, truncate } from '../core/text.js'
import { fitPayload } from '../core/page.js'

const COLOR = 0x4f5464
const CHANNEL = /^[A-Za-z0-9_]{1,40}$/
const POST = /^[1-9]\d{0,12}$/

/** @returns {{ channel: string, post: string, original: string, fetchUrl: string } | null} */
export function match(url) {
  if (url.hostname.toLowerCase() !== 'arca.live') return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length !== 3 || parts[0] !== 'b' || !CHANNEL.test(parts[1]) || !POST.test(parts[2])) return null
  const link = `https://arca.live/b/${parts[1]}/${parts[2]}`
  return { channel: parts[1], post: parts[2], original: link, fetchUrl: link }
}

const pick = (html, re) => { const m = html.match(re); return m ? decodeEntities(m[1]).trim() : null }
/** The number after a label in the article info row ("추천", "댓글", "조회수"…). */
const stat = (info, label) => {
  const m = info.match(new RegExp(`<span class="head">${label}</span>\\s*<span class="body[^"]*"[^>]*>([\\d,]+)</span>`))
  return m ? Number(m[1].replace(/,/g, '')) : null
}
/** Arca writes image addresses without the scheme ("//ac.arca.live/…"). */
const absolute = (src) => (src && src.startsWith('//') ? `https:${src}` : src)

/** Exported for tests. Post page → fields, or null (deleted, login-only…). */
export function parsePost(page) {
  page = String(page)
  const headAt = page.indexOf('class="article-head"')
  if (headAt < 0) return null
  const html = page.slice(headAt).replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
  const titleBlock = (html.match(/<div class="title">([\s\S]*?)<\/div>/) || [])[1]
  if (!titleBlock) return null
  const badges = [...titleBlock.matchAll(/<span class="badge category-badge">([^<]*)<\/span>/g)].map((m) => decodeEntities(m[1]).trim()).filter(Boolean)
  const title = htmlToText(titleBlock.replace(/<span class="badge[^"]*">[^<]*<\/span>/g, '')).replace(/\s+/g, ' ').trim()
  if (!title) return null
  const info = (html.match(/<div class="article-info[^"]*">([\s\S]*?)<\/div>/) || [])[1] || ''
  const posted = Date.parse(pick(info, /<time datetime="([^"]+)"/) || '')
  // 본문 블록만(바로 아래 추천 버튼 글자는 빼고)
  const bodyAt = html.indexOf('<div class="fr-view article-content"')
  const body = bodyAt >= 0 ? elementAt(html, bodyAt, 'div') : ''
  const image = absolute((body.match(/<img\b[^>]*\bsrc="(\/\/ac[^"]*\.arca\.live\/[^"]+)"/) || [])[1])
  // 다른 채널 글을 베스트 등에서 열면 "○○ 채널로 가기"에 원래 채널이 있다
  const channelName = pick(page, /<a href="\/b\/[^"]+" class="left" title="([^"]+?) 채널로 가기"/)
    || pick(page, /<a href="\/b\/[^"]+" class="title" data-channel-name="([^"]+)"/)
  return {
    title,
    category: badges[0] || null,
    channelName,
    nick: pick(html, /<span class="user-info[^"]*">\s*<a [^>]*data-filter="([^"]*)"/),
    up: stat(info, '추천'),
    comments: stat(info, '댓글'),
    views: stat(info, '조회수'),
    postedAt: Number.isFinite(posted) ? Math.floor(posted / 1000) : null,
    text: htmlToText(body),
    image: image ? decodeEntities(image) : null,
  }
}

/** Exported for tests. */
export function buildCard(post, { url, brand }) {
  const lines = post.text.split('\n').filter((line) => line.trim())
  const title = (post.category ? `[${post.category}] ` : '') + post.title
  const stats = [
    post.nick && escapeMarkdown(post.nick),
    post.views != null && `조회 ${fmt(post.views)}`,
    post.up != null && `추천 ${fmt(post.up)}`,
    post.comments != null && `댓글 ${fmt(post.comments)}`,
    post.postedAt && `<t:${post.postedAt}:R>`,
    brand && escapeMarkdown(brand),
  ].filter(Boolean).join(' · ')
  const component = fitPayload((level) => {
    const excerpt = truncate(lines.slice(0, [4, 3, 2, 0][level]).join('\n'), [200, 130, 70, 0][level])
    return {
      type: 17,
      accent_color: COLOR,
      components: [
        { type: 10, content: `-# 아카라이브${post.channelName ? ` · ${escapeMarkdown(post.channelName)}` : ''}\n### ${escapeMarkdown(truncate(title, level < 2 ? 90 : 50))}` },
        excerpt && { type: 10, content: escapeMarkdown(excerpt) },
        level < 3 && post.image && { type: 12, items: [{ media: { url: post.image } }] },
        { type: 10, content: `-# ${stats}` },
      ].filter(Boolean),
    }
  }, 4)
  return {
    component,
    og: {
      title,
      description: truncate(lines.join(' '), 150),
      siteName: `아카라이브${post.channelName ? ` · ${post.channelName}` : ''}`,
      image: post.image,
      url,
      color: COLOR,
    },
  }
}

export const arca = {
  name: 'arca',
  match,
  async card(m, { fetchPage, brand }) {
    // 본문 아래 메뉴부터는 댓글이라 받지 않는다
    const page = await fetchPage(m.fetchUrl, (final) => final.hostname === 'arca.live', { stop: 'class="article-menu' })
    if (!page) return null
    const post = parsePost(page.html)
    return post ? buildCard(post, { url: m.original, brand }) : null
  },
}
