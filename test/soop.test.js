import { test } from 'node:test'
import assert from 'node:assert/strict'
import { match, parsePage, buildCard } from '../src/sites/soop.js'

const u = (s) => new URL(s)
const page = (head, script) => `<html><head>${head}</head><body><script>${script}</script></body></html>`
const LIVE = page(
  '<meta property="og:title" content="오늘 &amp; *랭크*" /><meta property="og:image" content="https://liveimg.sooplive.com/m/298996181?218" /><meta property="og:description" content="리그 오브 레전드 | 스트리머."/>',
  "window.szBjId   = 'tester';\n window.szBjNick   = '스트리머.';\n window.nBroadNo = 298996181;\n window.szBroadTitle = \"오늘\";",
)
const OFF = page(
  '<meta property="og:title" content="스트리머가 오프라인입니다." /><meta property="og:description" content="스트리머가 오프라인입니다."/>',
  "window.szBjId   = 'tester';\n window.szBjNick   = '쉬는중';\n window.nBroadNo = null;\n window.szBroadTitle = \"스트리머가 오프라인입니다.\";",
)

test('recognises SOOP and old AfreecaTV stream links', () => {
  for (const link of ['https://play.sooplive.co.kr/Tester', 'https://play.sooplive.com/tester/298996181', 'https://play.afreecatv.com/tester']) {
    assert.deepEqual(match(u(link)), { id: 'tester', original: 'https://play.sooplive.co.kr/tester', fetchUrl: 'https://play.sooplive.com/tester' }, link)
  }
  for (const link of ['https://play.sooplive.co.kr/', 'https://play.sooplive.co.kr/tester/abc', 'https://play.sooplive.co.kr/a/1/2', 'https://www.sooplive.co.kr/tester', 'https://play.sooplive.co.kr.evil.com/tester'])
    assert.equal(match(u(link)), null, link)
})

test('live: title, category, streamer, stream picture, streamer picture beside the title', () => {
  const parsed = parsePage(LIVE, 'tester')
  assert.deepEqual(parsed, {
    live: true, title: '오늘 & *랭크*', category: '리그 오브 레전드', nick: '스트리머.',
    image: 'https://liveimg.sooplive.com/m/298996181?218', avatar: 'https://stimg.sooplive.com/LOGO/te/tester/tester.jpg',
  })
  const { component, ttl } = buildCard(parsed, { url: 'https://play.sooplive.co.kr/tester', brand: 'linkcard' })
  assert.deepEqual(component.components.map((c) => c.type), [9, 12, 10])
  assert.deepEqual(component.components[0].components.map((c) => c.content), ['-# SOOP · 스트리머.\n### 오늘 & \\*랭크\\*', '🔴 **LIVE** · 리그 오브 레전드'])
  assert.equal(ttl, 60)
})

test('offline: the streamer name once, no stream picture', () => {
  const parsed = parsePage(OFF, 'tester')
  assert.equal(parsed.live, false)
  const { component } = buildCard(parsed, { url: 'https://play.sooplive.co.kr/tester', brand: 'linkcard' })
  assert.deepEqual(component.components.map((c) => c.type), [9, 10])
  assert.deepEqual(component.components[0].components.map((c) => c.content), ['-# SOOP\n### 쉬는중', '⚫ 오프라인'])
  assert.equal(parsePage('<html>점검 중</html>', 'tester'), null)
})
