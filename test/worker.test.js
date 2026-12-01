import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clearPauses, handle, readText, targetOf } from '../src/worker.js'
import { cardPage } from '../src/core/page.js'
import { clearRobotsCache, isAllowed, parseRobots } from '../src/core/robots.js'

const FIXTURE = readFileSync(new URL('./fixtures/dc-post.html', import.meta.url), 'utf8')
const DISCORD = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)'
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
const POST = 'gall.dcinside.com/mgallery/board/view/?id=testgall&no=1'

/** Fake site: robots.txt + the post page, recording every request. */
function site({ robots = 'User-agent: *\nAllow: /\n', page = FIXTURE } = {}) {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(String(url))
    const body = String(url).endsWith('/robots.txt') ? robots : page
    const res = new Response(body, { status: 200, headers: { 'content-type': 'text/html' } })
    Object.defineProperty(res, 'url', { value: String(url) })
    return res
  }
  return { calls, fetchImpl }
}
const get = (path, ua, deps) => handle(new Request(`https://card.test/${path}`, { headers: { 'user-agent': ua } }), {}, { cache: null, ...deps })

beforeEach(() => { clearRobotsCache(); clearPauses() })

test('people go straight to the original page, without the site being read', async () => {
  const s = site()
  const res = await get(POST, BROWSER, { fetchImpl: s.fetchImpl })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), `https://${POST}`)
  assert.equal(s.calls.length, 0)
})

test('Discord gets the card page with the component embed and Open Graph tags', async () => {
  const s = site()
  const res = await get(POST, DISCORD, { fetchImpl: s.fetchImpl })
  assert.equal(res.status, 200)
  const page = await res.text()
  assert.match(page, /<script id="discord:component-embed" type="application\/json">\{"component":\{"type":17/)
  assert.match(page, /<meta property="og:title" content="\[일반\] 테스트 글 제목 &amp; 기호">/)
  assert.match(page, /<meta name="twitter:card" content="summary_large_image">/)
  assert.deepEqual(s.calls, ['https://gall.dcinside.com/robots.txt', `https://${POST}`])
})

test('pages robots.txt forbids are never read; Discord is sent to the original link for its own preview', async () => {
  const s = site({ robots: 'User-agent: *\nDisallow: /mgallery/board/view/?id=testgall\n' })
  const res = await get(POST, DISCORD, { fetchImpl: s.fetchImpl })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), `https://${POST}`)
  assert.deepEqual(s.calls, ['https://gall.dcinside.com/robots.txt'])
})

test('a redirect off the site is not followed into a card', async () => {
  const s = site()
  const fetchImpl = async (url) => {
    const res = await s.fetchImpl(url)
    if (!String(url).endsWith('robots.txt')) Object.defineProperty(res, 'url', { value: 'https://evil.example/x' })
    return res
  }
  const res = await get(POST, DISCORD, { fetchImpl })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), `https://${POST}`)
})

test('a site that answers 429/403 is not asked again for a while (no getting around it)', async () => {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(String(url))
    const robots = String(url).endsWith('/robots.txt')
    return new Response(robots ? 'User-agent: *\nAllow: /\n' : 'slow down', { status: robots ? 200 : 429, headers: { 'retry-after': '120' } })
  }
  assert.equal((await get(POST, DISCORD, { fetchImpl })).status, 302)
  assert.equal((await get(POST.replace('no=1', 'no=2'), DISCORD, { fetchImpl })).status, 302)
  assert.deepEqual(calls, ['https://gall.dcinside.com/robots.txt', `https://${POST}`])   // the second link never asked the site
})

test('the home page goes to GitHub; over the rate limit, Discord is sent to the original link without reading the site', async () => {
  const home = await handle(new Request('https://card.test/'), { GITHUB_URL: 'https://github.com/example/card' }, { cache: null })
  assert.equal(home.headers.get('location'), 'https://github.com/example/card')
  const s = site()
  const full = { limit: async () => ({ success: false }) }
  const res = await handle(new Request(`https://card.test/${POST}`, { headers: { 'user-agent': DISCORD } }), { SITE_LIMIT: full }, { cache: null, fetchImpl: s.fetchImpl })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), `https://${POST}`)
  assert.equal(s.calls.length, 0)
})

test('only supported links are accepted: no open redirect, no reading other hosts', async () => {
  const s = site()
  for (const path of ['evil.example/board/view/?id=a&no=1', 'localhost/x', '169.254.169.254/latest', 'javascript:alert(1)']) {
    const res = await get(path, BROWSER, { fetchImpl: s.fetchImpl })
    assert.ok(res.status === 404 || res.status === 200, path)
    assert.equal(res.headers.get('location'), null, path)
  }
  assert.equal(s.calls.length, 0)
})

test('the original link may be pasted with or without its scheme', () => {
  for (const path of [`/${POST}`, `/https://${POST}`, `/https:/${POST}`, `/http://${POST}`]) {
    const [pathname, search] = path.split('?')
    assert.equal(targetOf(new URL(`https://card.test${pathname}?${search}`)).href, `https://${POST}`, path)
  }
})

test('page reading stops at the marker or the size limit, even when chunks split a character or the marker', async () => {
  const bytes = new TextEncoder().encode('가나다 본문 btn_recom' + 'mend_box 댓글'.repeat(1000))
  let pulled = 0
  const chunked = (size) => new Response(new ReadableStream({
    pull(c) { if (pulled >= bytes.length) return c.close(); c.enqueue(bytes.slice(pulled, pulled + size)); pulled += size },
  }))
  const text = await readText(chunked(5), 1_000_000, 'btn_recommend_box')
  assert.ok(text.startsWith('가나다 본문 btn_recommend_box'))
  assert.ok(pulled < 60, `stopped early (pulled ${pulled} bytes)`)
  pulled = 0
  assert.equal(await readText(chunked(4), 9), '가나다')   // 9 bytes = three 3-byte characters
})

test('text can never close the script tag', () => {
  const page = cardPage({ component: { type: 17, components: [{ type: 10, content: '</script><script>alert(1)</script>' }] }, og: { title: 'x', url: 'https://a.example' } })
  assert.equal(page.match(/<\/script>/g).length, 1)
})

test('robots.txt rules: own group first, longest match wins, Allow wins ties, * and $ patterns', () => {
  const groups = parseRobots('User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /board/view/?id=cat\nDisallow: /*.pdf$\nAllow: /board/view/?id=cat&no=7\n')
  assert.equal(isAllowed(groups, 'linkcard', '/board/view/?id=cat&no=1'), false)
  assert.equal(isAllowed(groups, 'linkcard', '/board/view/?id=cat&no=7'), true)
  assert.equal(isAllowed(groups, 'linkcard', '/board/view/?id=dog&no=1'), true)
  assert.equal(isAllowed(groups, 'linkcard', '/files/a.pdf'), false)
  assert.equal(isAllowed(groups, 'linkcard', '/files/a.pdf?x'), true)
  assert.equal(isAllowed(groups, 'Mozilla/5.0 (compatible; GPTBot/1.0)', '/anything'), false)
})
