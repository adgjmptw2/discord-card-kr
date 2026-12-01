/**
 * CHZZK (Naver live streaming). Discord shows the title, a small picture and the same fixed line for every
 * stream today. The site's own public API has what a viewer wants to know before clicking: live or not,
 * how many are watching, the game, when it started; for replays and clips the length.
 *
 * Accepted links (chzzk.naver.com or m.chzzk.naver.com):
 *   /live/<channel>      live stream (or the last stream, when offline)
 *   /<channel>           channel home (shown as the live card while live)
 *   /video/<number>      replay / upload
 *   /clips/<id>          clip
 */
import { escapeMarkdown, fmt, truncate } from '../core/text.js'
import { fitPayload } from '../core/page.js'

const COLOR = 0x00ffa3
const API = 'https://api.chzzk.naver.com'
const CHANNEL = /^[0-9a-f]{32}$/
const VIDEO = /^[1-9]\d{0,11}$/
const CLIP = /^[A-Za-z0-9]{6,20}$/
const LIVE_TTL_S = 60   // 시청자 수가 바뀌니 생방송 카드는 1분만 저장

/** @returns {{ kind: 'live'|'channel'|'video'|'clip', id: string, original: string, fetchUrl: string } | null} */
export function match(url) {
  const host = url.hostname.toLowerCase()
  if (host !== 'chzzk.naver.com' && host !== 'm.chzzk.naver.com') return null
  const parts = url.pathname.split('/').filter(Boolean)
  let kind = null, id = null
  if (parts[0] === 'live' && parts.length === 2 && CHANNEL.test(parts[1])) [kind, id] = ['live', parts[1]]
  else if (parts[0] === 'video' && parts.length === 2 && VIDEO.test(parts[1])) [kind, id] = ['video', parts[1]]
  else if (parts[0] === 'clips' && parts.length === 2 && CLIP.test(parts[1])) [kind, id] = ['clip', parts[1]]
  else if (parts.length >= 1 && parts.length <= 2 && CHANNEL.test(parts[0])) [kind, id] = ['channel', parts[0]]
  if (!kind) return null
  const path = { live: `live/${id}`, video: `video/${id}`, clip: `clips/${id}`, channel: id }[kind]
  const fetchUrl = {
    live: `${API}/service/v2/channels/${id}/live-detail`,
    channel: `${API}/service/v1/channels/${id}`,
    video: `${API}/service/v3/videos/${id}`,
    clip: `${API}/service/v1/clips/${id}/detail?optionalProperties=OWNER_CHANNEL`,
  }[kind]
  return { kind, id, original: `https://chzzk.naver.com/${path}`, fetchUrl }
}

/** "2026-12-01 15:04:37" (Korea time) → unix seconds */
export function kst(text) {
  const m = typeof text === 'string' && text.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/)
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +m[6]) / 1000 : null
}

/** 26513 → "7:21:53", 70 → "1:10" */
export function clock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

/** Replay thumbnails (video-phinf) can be asked for at 480px wide, the size picked for live pictures. */
const sized = (url) => (typeof url === 'string' && /^https:\/\/video-phinf\.pstatic\.net\/[^?]+$/.test(url) ? `${url}?type=w480` : url)
const safeImage = (url) => (typeof url === 'string' && /^https:\/\/[a-z0-9.-]+\.(pstatic\.net|akamaized\.net)\//.test(url) ? url : null)
const name = (channel) => (channel && typeof channel.channelName === 'string' ? channel.channelName : null)

/**
 * Builds one card, between "big" and "compact" (12/01 user feedback on both):
 *   [channel · title · live/length line]  (channel picture small on the right, like the notification bots)
 *   [stream / video picture, full width]   (left out when age-restricted or missing)
 *   [-# time · brand]
 * No button: the pasted link right above already opens the page. `lines` are already-escaped markdown.
 */
function card({ label, channel, title: rawTitle, lines, image, avatar, footer, url, brand, adult, ttl }) {
  const title = String(rawTitle).trim()
  const header = `-# ${label}${name(channel) ? ` · ${escapeMarkdown(name(channel))}` : ''}`
  const picture = !adult && image
  const component = fitPayload((level) => {
    const top = [
      `${header}\n### ${escapeMarkdown(truncate(title, level < 2 ? 90 : 50))}`,
      lines.length ? lines.join('\n') : null,
    ].filter(Boolean).map((content) => ({ type: 10, content }))
    const foot = { type: 10, content: `-# ${[footer, brand && escapeMarkdown(brand)].filter(Boolean).join(' · ')}` }
    return {
      type: 17,
      accent_color: COLOR,
      components: [
        ...(avatar ? [{ type: 9, components: top, accessory: { type: 11, media: { url: avatar } } }] : top),
        picture && level < 3 && { type: 12, items: [{ media: { url: picture } }] },
        foot,
      ].filter(Boolean),
    }
  }, 4)
  return {
    component,
    ttl,
    og: {
      title: name(channel) ? `${title} - ${name(channel)}` : title,
      description: lines.join(' · ').replace(/<t:\d+:R>/g, '').replace(/\\(.)/g, '$1').replace(/\*\*/g, '').replace(/ · $/, ''),
      siteName: '치지직',
      image: adult ? null : image || avatar,
      url,
      color: COLOR,
    },
  }
}

/** Exported for tests. API content → card, per kind. */
export function buildCard(kind, c, { url, brand, channelUrl }) {
  const adultLine = '🔞 연령 제한'
  if (kind === 'live' && c.status === 'OPEN') {
    const opened = kst(c.openDate)
    return card({
      label: '치지직', channel: c.channel, title: c.liveTitle || '라이브',
      lines: [
        [`🔴 **LIVE**`, Number.isFinite(c.concurrentUserCount) && `${fmt(c.concurrentUserCount)}명 시청`, c.liveCategoryValue && escapeMarkdown(c.liveCategoryValue)].filter(Boolean).join(' · '),
        c.adult && adultLine,
      ].filter(Boolean),
      image: safeImage(c.liveImageUrl?.replace('{type}', '270')),   // 480×270: 디스코드는 작은 그림을 원래 크기로 보여 준다(12/01 사용자가 고름)
      avatar: safeImage(c.channel?.channelImageUrl),
      footer: opened && `<t:${opened}:R> 시작`,
      url, brand, adult: c.adult, ttl: LIVE_TTL_S,
    })
  }
  if (kind === 'live') {
    const closed = kst(c.closeDate)
    return card({
      label: '치지직', channel: c.channel, title: c.liveTitle || name(c.channel) || '치지직',
      lines: [['⚫ 방송 종료', closed && `<t:${closed}:R>`].filter(Boolean).join(' · ')],
      avatar: safeImage(c.channel?.channelImageUrl),
      url: channelUrl, brand, ttl: LIVE_TTL_S,
    })
  }
  if (kind === 'channel') {
    return card({
      label: '치지직 채널', channel: null, title: c.channelName || '치지직',
      lines: [
        Number.isFinite(c.followerCount) && `팔로워 ${fmt(c.followerCount)}명`,
        c.channelDescription && escapeMarkdown(truncate(String(c.channelDescription).split('\n')[0], 80)),
      ].filter(Boolean),
      avatar: safeImage(c.channelImageUrl),
      url, brand,
    })
  }
  if (kind === 'video') {
    const published = Number.isFinite(c.publishDateAt) ? Math.floor(c.publishDateAt / 1000) : kst(c.publishDate)
    return card({
      label: c.videoType === 'REPLAY' ? '치지직 다시보기' : '치지직 동영상', channel: c.channel, title: c.videoTitle || '동영상',
      lines: [
        [`▶ ${clock(c.duration)}`, Number.isFinite(c.readCount) && `조회 ${fmt(c.readCount)}`, c.videoCategoryValue && escapeMarkdown(c.videoCategoryValue)].filter(Boolean).join(' · '),
        c.adult && adultLine,
      ].filter(Boolean),
      image: safeImage(sized(c.thumbnailImageUrl)),
      avatar: safeImage(c.channel?.channelImageUrl),
      footer: published && `<t:${published}:R>`,
      url, brand, adult: c.adult,
    })
  }
  const owner = c.optionalProperty?.ownerChannel
  const created = kst(c.createdDate)
  return card({
    label: '치지직 클립', channel: owner, title: c.clipTitle || '클립',
    lines: [`▶ ${clock(c.duration)}`, c.adult && adultLine].filter(Boolean),
    image: safeImage(c.thumbnailImageUrl),
    avatar: safeImage(owner?.channelImageUrl),
    footer: created && `<t:${created}:R>`,
    url, brand, adult: c.adult,
  })
}

export const chzzk = {
  name: 'chzzk',
  match,
  async card(m, { fetchPage, brand }) {
    const read = async (apiUrl) => {
      const page = await fetchPage(apiUrl, (final) => final.hostname === 'api.chzzk.naver.com', { accept: 'application/json' })
      if (!page) return null
      try {
        const body = JSON.parse(page.html)
        return body && body.code === 200 && body.content && typeof body.content === 'object' ? body.content : null
      } catch {
        return null
      }
    }
    let { kind } = m
    let content = await read(m.fetchUrl)
    if (!content) return null
    const channelId = kind === 'channel' ? m.id : (content.channel?.channelId ?? content.optionalProperty?.ownerChannel?.channelId)
    const channelUrl = CHANNEL.test(channelId || '') ? `https://chzzk.naver.com/${channelId}` : m.original
    // 채널 주소인데 방송 중이면 생방송 카드로
    if (kind === 'channel' && content.openLive) {
      const live = await read(`${API}/service/v2/channels/${m.id}/live-detail`)
      if (live && live.status === 'OPEN') {
        kind = 'live'
        content = live
      }
    }
    if (kind === 'channel' && !content.channelName) return null
    const url = kind === 'live' && m.kind === 'channel' ? `https://chzzk.naver.com/live/${m.id}` : m.original
    return buildCard(kind, content, { url, brand, channelUrl })
  },
}
