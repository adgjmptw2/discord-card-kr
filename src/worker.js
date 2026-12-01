/**
 * card: put this service's address in front of a link and Discord shows a proper card for it.
 *
 *   https://minebot.org/gall.dcinside.com/mgallery/board/view/?id=bser&no=12071487
 *
 * Link preview crawlers get the card page; people are sent straight to the original page.
 * Only links a site module recognises are read, and only on that site's own host (no open redirect, no SSRF).
 * When no card can be made, the crawler is sent to the original link too, so it is never worse than pasting it.
 */
import { SITES } from './sites/index.js'
import { cardPage } from './core/page.js'
import { robotsAllows } from './core/robots.js'

const PREVIEW_BOTS = /Discordbot|Slackbot|TelegramBot|kakaotalk-scrap|facebookexternalhit|Twitterbot|WhatsApp|LinkedInBot|Iframely|Embedly|SkypeUriPreview|redditbot|Bluesky Cardyb|Mastodon/i
const PAGE_TIMEOUT_MS = 5000
const PAGE_MAX_BYTES = 2_000_000
const CARD_TTL_S = 300
/** Part of the card cache key: bump when a card's layout changes so old cards are not served. */
const CARD_VERSION = 10

/** "/gall.dcinside.com/x?y" (also "/https://…", "/https:/…") → URL of the original page, or null. */
export function targetOf(url) {
  const rest = (url.pathname.slice(1) + url.search).replace(/^https?:\/{0,2}/i, '')
  if (!/^[a-z0-9.-]+\.[a-z]{2,}(\/|\?|$)/i.test(rest)) return null
  try { return new URL('https://' + rest) } catch { return null }
}

const html = (body, status = 200, extra = {}) => new Response(body, {
  status,
  headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', ...extra },
})

function settings(env = {}) {
  const brand = env.BRAND ?? 'card'
  const home = env.HOME_URL || ''
  // 사이트에 보이는 이름: robots.txt에서 이 이름으로 막을 수 있게 흔하지 않은 이름을 쓴다
  const agentName = env.AGENT_NAME || 'minebot-card'
  return { brand, agent: `Mozilla/5.0 (compatible; ${agentName}/0.1${home ? `; +${home}` : ''})` }
}

/** Workers rate limiting bindings (optional): true when this key has used up its budget. */
async function overLimit(binding, key) {
  if (!binding || typeof binding.limit !== 'function') return false
  try {
    return !(await binding.limit({ key })).success
  } catch {
    return false
  }
}

/** A site that answers "too many requests" or "forbidden" is left alone for a while (Retry-After when given). */
const PAUSE_MS = 10 * 60_000
const paused = new Map()   // host → time it may be asked again
export const clearPauses = () => paused.clear()

/**
 * Reads one page for a site: robots.txt first, then the page with a time and size limit.
 * `stop` ends the download early: a marker string, or a function (newText, totalChars) → true to stop.
 */
function pageReader({ agent, fetchImpl, now = Date.now, cache = null, origin = '' }) {
  // 쉬는 기록은 서버 인스턴스마다 따로라서 Cloudflare 캐시에도 남겨 같은 지역 인스턴스끼리 나눈다
  const pauseKey = (host) => cache && origin && new Request(`${origin}/__pause/${host}`)
  return async function fetchPage(pageUrl, sameSite, { stop = null, accept = 'text/html' } = {}) {
    const host = new URL(pageUrl).hostname
    if ((paused.get(host) || 0) > now()) return null
    if (pauseKey(host) && (await cache.match(pauseKey(host)))) {
      paused.set(host, now() + 60_000)
      return null
    }
    if (!(await robotsAllows(pageUrl, { agent, fetchImpl }))) {
      console.log(JSON.stringify({ skip: 'robots', host }))
      return null
    }
    const res = await fetchImpl(pageUrl, {
      headers: { 'user-agent': agent, accept, 'accept-language': 'ko-KR,ko;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    })
    if (res.status === 429 || res.status === 403) {
      // 막는 사이트는 우회하지 않고 잠시 묻지 않는다
      const retry = Number(res.headers.get('retry-after'))
      const ms = Number.isFinite(retry) && retry > 0 ? Math.min(retry * 1000, 60 * 60_000) : PAUSE_MS
      paused.set(host, now() + ms)
      if (pauseKey(host)) await cache.put(pauseKey(host), new Response('paused', { headers: { 'cache-control': `public, max-age=${Math.ceil(ms / 1000)}` } })).catch(() => {})
    }
    const final = new URL(res.url || pageUrl)
    // 넘겨받은 곳이 그 사이트가 아니거나, 넘겨받은 주소가 robots.txt에서 막혀 있으면 읽지 않는다
    if (!res.ok || !sameSite(final) || (final.href !== pageUrl && !(await robotsAllows(final.href, { agent, fetchImpl })))) {
      // 운영 기록: 어느 사이트가 왜 안 읽혔는지(주소·내용은 남기지 않음)
      console.log(JSON.stringify({ skip: res.ok ? 'redirect' : 'status', host: final.hostname, status: res.status }))
      await res.body?.cancel().catch(() => {})
      return null
    }
    return { url: final.href, html: await readText(res, PAGE_MAX_BYTES, stop) }
  }
}

/**
 * Reads a body as text, stopping the download after `max` bytes or when `stop` says so
 * (a site reads only the part of the page it needs; the rest is never downloaded or decoded).
 * A string `stop` is a marker; a function gets each new piece (with a little overlap, so a marker split
 * between chunks is still seen) and the characters read so far.
 */
export async function readText(res, max, stop = null) {
  const marker = typeof stop === 'string' ? stop : null
  const done = marker ? (piece) => piece.includes(marker) : stop
  const overlap = 64
  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  const parts = []
  let size = 0, chars = 0, tail = ''
  while (size < max) {
    const { done: end, value } = await reader.read()
    if (end) break
    const chunk = value.subarray(0, max - size)
    size += chunk.length
    const text = decoder.decode(chunk, { stream: true })
    parts.push(text)
    chars += text.length
    if (done && done(tail + text, chars)) break
    tail = (tail + text).slice(-overlap)
  }
  await reader.cancel().catch(() => {})
  return parts.join('') + decoder.decode()
}

export async function handle(request, env = {}, { fetchImpl = fetch, cache = globalThis.caches?.default, waitUntil = (p) => p } = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
  const url = new URL(request.url)
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /\n', { headers: { 'content-type': 'text/plain' } })
  // 첫 화면은 GitHub(README가 사용법)으로
  if (url.pathname === '/' || url.pathname === '') {
    return new Response(null, { status: 302, headers: { location: env.GITHUB_URL || 'https://github.com/adgjmptw2/discord-card-kr', 'cache-control': 'public, max-age=300' } })
  }
  const target = targetOf(url)
  const found = target && SITES.map((site) => ({ site, m: site.match(target) })).find((x) => x.m)
  if (!found) return html('<!doctype html><meta charset="utf-8"><p>지원하지 않는 주소입니다.</p>', 404)
  const { site, m } = found

  const toOriginal = () => new Response(null, { status: 302, headers: { location: m.original, 'cache-control': 'no-store' } })
  if (!PREVIEW_BOTS.test(request.headers.get('user-agent') || '')) return toOriginal()

  // 캐시 키는 이 서비스 주소 아래에 둔다(Workers 캐시는 자기 영역 주소로만 저장)
  const key = cache && new Request(`${url.origin}/__card/v${CARD_VERSION}/${site.name}/${encodeURIComponent(m.fetchUrl)}`)
  const hit = key && (await cache.match(key))
  if (hit) return hit

  // 요청 제한(새로 읽어야 할 때만): 한 곳에서 오는 요청, 한 사이트를 읽는 횟수. 넘치면 원래 링크로.
  // 누가 일부러 대량 요청을 보내도 디시·네이버 같은 사이트에 부담이 가지 않게
  if (await overLimit(env.CLIENT_LIMIT, request.headers.get('cf-connecting-ip') || 'unknown')
    || await overLimit(env.SITE_LIMIT, site.name)) {
    console.log(JSON.stringify({ skip: 'rate-limit', site: site.name }))
    return toOriginal()
  }

  const { brand, agent } = settings(env)
  let card = null
  try {
    card = await site.card(m, { fetchPage: pageReader({ agent, fetchImpl, cache, origin: url.origin }), brand })
  } catch {
    card = null
  }
  // 카드를 못 만들면(막힘·삭제·robots 금지 등) 크롤러를 원래 링크로 보낸다: 디스코드가 원래 미리보기를 만든다.
  // 그래서 이 주소를 거친 링크가 원래 링크보다 못하게 나오는 일은 없다.
  if (!card) return toOriginal()
  const response = html(cardPage(card), 200, { 'cache-control': `public, max-age=${card.ttl ?? CARD_TTL_S}` })
  if (key) await waitUntil(cache.put(key, response.clone()))
  return response
}

export default {
  fetch: (request, env, ctx) => handle(request, env, { waitUntil: (p) => ctx.waitUntil(p) }),
}
