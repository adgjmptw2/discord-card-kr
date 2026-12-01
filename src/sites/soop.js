/**
 * SOOP (formerly AfreecaTV) live streams. Discord shows a small picture with the title and "category | streamer"
 * today, live or not. The card says whether the stream is on, with the stream picture at the size picked for
 * CHZZK. (SOOP publishes no viewer count where a link preview may read it, so there is none.)
 *
 * Accepted links: play.sooplive.co.kr/<id>[/<broadcast>], play.sooplive.com/…, play.afreecatv.com/… (old links)
 */
import { decodeEntities, escapeMarkdown, truncate } from '../core/text.js'
import { fitPayload } from '../core/page.js'

const COLOR = 0x0545b1
const STREAMER = /^[a-z0-9_]{3,24}$/i
const HOSTS = new Set(['play.sooplive.co.kr', 'play.sooplive.com', 'play.afreecatv.com'])

/** @returns {{ id: string, original: string, fetchUrl: string } | null} */
export function match(url) {
  if (!HOSTS.has(url.hostname.toLowerCase())) return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length < 1 || parts.length > 2 || !STREAMER.test(parts[0])) return null
  if (parts[1] !== undefined && !/^\d{1,12}$/.test(parts[1])) return null
  const id = parts[0].toLowerCase()
  return { id, original: `https://play.sooplive.co.kr/${id}`, fetchUrl: `https://play.sooplive.com/${id}` }
}

const meta = (html, name) => {
  const m = html.match(new RegExp(`<meta property="${name}" content="([^"]*)"`))
  return m ? decodeEntities(m[1]).trim() : null
}

/** Exported for tests. Live page → { live, title, category, nick, image, avatar } or null. */
export function parsePage(html, id) {
  const broadcast = html.match(/window\.nBroadNo\s*=\s*(\d+|null)\s*;/)
  if (!broadcast) return null
  const live = broadcast[1] !== 'null'
  const description = meta(html, 'og:description') || ''
  const split = description.indexOf(' | ')
  const avatar = `https://stimg.sooplive.com/LOGO/${id.slice(0, 2)}/${id}/${id}.jpg`
  if (!live) {
    const nick = (html.match(/window\.szBjNick\s*=\s*'([^'\\]*)'/) || [])[1] || id
    return { live, title: nick, category: null, nick, image: null, avatar }
  }
  const image = meta(html, 'og:image')
  return {
    live,
    title: meta(html, 'og:title') || '라이브',
    category: split > 0 ? description.slice(0, split).trim() : null,
    nick: split > 0 ? description.slice(split + 3).trim() : id,
    image: image && /^https:\/\/liveimg\.sooplive\.com\/m\/\d+/.test(image) ? image : null,
    avatar,
  }
}

/** Exported for tests. */
export function buildCard(page, { url, brand }) {
  // 꺼져 있으면 제목 자리에 스트리머 이름이 들어가니 머리말에는 다시 쓰지 않는다
  const header = page.live ? `-# SOOP · ${escapeMarkdown(page.nick)}` : '-# SOOP'
  const status = page.live
    ? ['🔴 **LIVE**', page.category && escapeMarkdown(page.category)].filter(Boolean).join(' · ')
    : '⚫ 오프라인'
  const component = fitPayload((level) => ({
    type: 17,
    accent_color: COLOR,
    components: [
      {
        type: 9,
        components: [
          { type: 10, content: `${header}\n### ${escapeMarkdown(truncate(page.title, level < 2 ? 90 : 50))}` },
          { type: 10, content: status },
        ],
        accessory: { type: 11, media: { url: page.avatar } },
      },
      page.image && level < 3 && { type: 12, items: [{ media: { url: page.image } }] },
      brand && { type: 10, content: `-# ${escapeMarkdown(brand)}` },
    ].filter(Boolean),
  }), 4)
  return {
    component,
    ttl: 60,
    og: {
      title: page.live ? `${page.title} - ${page.nick}` : page.nick,
      description: page.live ? ['LIVE', page.category].filter(Boolean).join(' · ') : '오프라인',
      siteName: 'SOOP',
      image: page.image || page.avatar,
      url,
      color: COLOR,
    },
  }
}

export const soop = {
  name: 'soop',
  match,
  async card(m, { fetchPage, brand }) {
    // 방송 정보(스크립트 변수)가 나오면 그 뒤는 받지 않는다
    const page = await fetchPage(m.fetchUrl, (final) => final.hostname === 'play.sooplive.com', { stop: 'szBroadTitle' })
    if (!page) return null
    const parsed = parsePage(page.html, m.id)
    return parsed ? buildCard(parsed, { url: m.original, brand }) : null
  },
}
