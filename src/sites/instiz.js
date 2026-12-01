/**
 * Instiz posts. Today's Discord preview cuts the title at the first double quote (the page's own title tag is
 * not escaped) and shows a small picture. The card shows the whole title, board, first lines, first picture,
 * and views · comments · time.
 *
 * Accepted links: www.instiz.net/<board>/<post>, instiz.net/<board>/<post>
 */
import { decodeEntities, elementAt, escapeMarkdown, fmt, htmlToText, truncate } from '../core/text.js'
import { fitPayload } from '../core/page.js'

const COLOR = 0x4fae3d
const BOARD = /^[a-z][a-z0-9_]{0,24}$/
const POST = /^[1-9]\d{0,12}$/
const NOT_BOARDS = new Set(['bbs', 'data', 'module', 'member', 'popup', 'app', 'plugin'])

/** @returns {{ board: string, post: string, original: string, fetchUrl: string } | null} */
export function match(url) {
  const host = url.hostname.toLowerCase()
  if (host !== 'www.instiz.net' && host !== 'instiz.net') return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length !== 2 || !BOARD.test(parts[0]) || NOT_BOARDS.has(parts[0]) || !POST.test(parts[1])) return null
  const link = `https://www.instiz.net/${parts[0]}/${parts[1]}`
  return { board: parts[0], post: parts[1], original: link, fetchUrl: link }
}

/** Exported for tests. Post page → fields, or null. */
export function parsePost(page) {
  page = String(page)
  const titleAt = page.indexOf('<span id="nowsubject">')
  if (titleAt < 0) return null
  // 제목 뒤에 붙는 댓글 수 표시(span.cmt)는 떼어 낸다
  const titleHtml = page.slice(titleAt, page.indexOf('</h1>', titleAt) > 0 ? page.indexOf('</h1>', titleAt) : titleAt + 2000)
  const title = htmlToText(titleHtml.replace(/<span class="cmt"[\s\S]*$/, '')).replace(/\s+/g, ' ').trim()
  if (!title) return null
  const pageTitle = decodeEntities((page.match(/<title>([^<]*)<\/title>/) || [])[1] || '')
  const board = (pageTitle.match(/ - ([^-|]+?) \| 인스티즈/) || [])[1] || null
  const when = page.match(/ialert\('(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2}):(\d{2})'\)/)
  const bodyAt = page.indexOf('<div id="memo_content_1"')
  const body = bodyAt >= 0 ? elementAt(page.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, (m) => ' '.repeat(m.length)), bodyAt, 'div') : ''
  // 글 그림은 cdn.instiz.net/file… 또는 /data/cached_img/… (아이콘·이모티콘은 /data/images/…라 제외)
  const image = (body.match(/<img\b[^>]*\bsrc="(https:\/\/cdn\.instiz\.net\/(?:file|data\/cached_img\/)[^"]+)"/) || [])[1] || null
  const number = (re) => { const m = page.match(re); return m ? Number(m[1]) : null }
  return {
    title,
    board: board && board.trim(),
    views: number(/<span id="hit">(\d+)<\/span>/),
    comments: number(/title="유효 댓글 수 (\d+)"/),
    postedAt: when ? Date.UTC(+when[1], +when[2] - 1, +when[3], +when[4] - 9, +when[5], +when[6]) / 1000 : null,
    text: htmlToText(body),
    image: image && decodeEntities(image),
  }
}

/** Exported for tests. */
export function buildCard(post, { url, brand }) {
  // 그림 묶음 번호 같은 숫자만 있는 줄("2")은 뺀다
  const lines = post.text.split('\n').filter((line) => line.trim() && !/^\d{1,3}$/.test(line.trim()))
  const stats = [
    post.views != null && `조회 ${fmt(post.views)}`,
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
        { type: 10, content: `-# 인스티즈${post.board ? ` · ${escapeMarkdown(post.board)}` : ''}\n### ${escapeMarkdown(truncate(post.title, level < 2 ? 90 : 50))}` },
        excerpt && { type: 10, content: escapeMarkdown(excerpt) },
        level < 3 && post.image && { type: 12, items: [{ media: { url: post.image } }] },
        { type: 10, content: `-# ${stats}` },
      ].filter(Boolean),
    }
  }, 4)
  return {
    component,
    og: {
      title: post.title,
      description: truncate(lines.join(' '), 150),
      siteName: `인스티즈${post.board ? ` · ${post.board}` : ''}`,
      image: post.image,
      url,
      color: COLOR,
    },
  }
}

export const instiz = {
  name: 'instiz',
  match,
  async card(m, { fetchPage, brand }) {
    // 댓글 목록(ajax_table)부터는 받지 않는다
    const page = await fetchPage(m.fetchUrl, (final) => final.hostname === 'www.instiz.net', { stop: 'id="ajax_table"' })
    if (!page) return null
    const post = parsePost(page.html)
    return post ? buildCard(post, { url: m.original, brand }) : null
  },
}
