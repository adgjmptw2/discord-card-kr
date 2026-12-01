import { test } from 'node:test'
import assert from 'node:assert/strict'
import { match, buildCard, kst, clock } from '../src/sites/chzzk.js'

const CH = '42597020c1a79fb151bd9b9beaa9779b'
const u = (s) => new URL(s)
const ctx = { url: 'https://chzzk.naver.com/live/' + CH, brand: 'linkcard', channelUrl: 'https://chzzk.naver.com/' + CH }
const channel = { channelId: CH, channelName: '스트리머', channelImageUrl: 'https://nng-phinf.pstatic.net/avatar.png' }
const texts = (component) => component.components.flatMap((c) => (c.type === 9 ? c.components : [c])).filter((c) => c.type === 10).map((c) => c.content)

test('recognises live, channel, replay and clip links and reads the matching API', () => {
  assert.deepEqual(match(u(`https://chzzk.naver.com/live/${CH}`)), { kind: 'live', id: CH, original: `https://chzzk.naver.com/live/${CH}`, fetchUrl: `https://api.chzzk.naver.com/service/v2/channels/${CH}/live-detail` })
  assert.equal(match(u(`https://chzzk.naver.com/${CH}`)).kind, 'channel')
  assert.equal(match(u(`https://chzzk.naver.com/${CH}/videos`)).kind, 'channel')
  assert.equal(match(u('https://m.chzzk.naver.com/video/16440936')).fetchUrl, 'https://api.chzzk.naver.com/service/v3/videos/16440936')
  assert.equal(match(u('https://chzzk.naver.com/clips/loMdgEQZyK')).fetchUrl, 'https://api.chzzk.naver.com/service/v1/clips/loMdgEQZyK/detail?optionalProperties=OWNER_CHANNEL')
  for (const link of ['https://chzzk.naver.com/', 'https://chzzk.naver.com/live/xyz', 'https://chzzk.naver.com/video/0', 'https://chzzk.naver.com/clips/a/b', 'https://chzzk.naver.com/search', 'https://chzzk.naver.com.evil.com/live/' + CH])
    assert.equal(match(u(link)), null, link)
})

test('Korea time and lengths', () => {
  assert.equal(kst('2026-12-01 15:04:37'), Date.UTC(2026, 11, 1, 6, 4, 37) / 1000)
  assert.equal(kst('nope'), null)
  assert.equal(clock(26513), '7:21:53')
  assert.equal(clock(70), '1:10')
})

test('live card: viewers, game, start time, small stream picture; kept one minute', () => {
  const card = buildCard('live', {
    status: 'OPEN', liveTitle: '  오늘은 *랭크* <t:0:R>  ', concurrentUserCount: 29039, liveCategoryValue: '리그 오브 레전드',
    openDate: '2026-12-01 15:04:37', liveImageUrl: 'https://livecloud-thumb.akamaized.net/x/image_{type}.jpg', adult: false, channel,
  }, ctx)
  const t = texts(card.component)
  assert.equal(t[0], '-# 치지직 · 스트리머\n### 오늘은 \\*랭크\\* \\<t\\:0\\:R\\>')
  assert.equal(t[1], '🔴 **LIVE** · 29,039명 시청 · 리그 오브 레전드')
  // 중간 크기: 채널 그림은 제목 옆에 작게, 방송 화면은 크게, 버튼 없음(붙인 링크가 이미 열어 준다)
  assert.deepEqual(card.component.components.map((c) => c.type), [9, 12, 10])
  assert.deepEqual(card.component.components[0].accessory, { type: 11, media: { url: 'https://nng-phinf.pstatic.net/avatar.png' } })
  assert.equal(card.component.components[1].items[0].media.url, 'https://livecloud-thumb.akamaized.net/x/image_270.jpg')
  assert.equal(card.ttl, 60)
  assert.equal(card.og.description, '🔴 LIVE · 29,039명 시청 · 리그 오브 레전드')
})

test('age-restricted streams never show the stream picture (the channel picture instead)', () => {
  const card = buildCard('live', { status: 'OPEN', liveTitle: 'x', liveImageUrl: 'https://livecloud-thumb.akamaized.net/x/image_{type}.jpg', adult: true, channel }, ctx)
  assert.ok(!card.component.components.some((c) => c.type === 12))
  assert.ok(texts(card.component).some((t) => t.includes('🔞 연령 제한')))
  assert.equal(card.og.image, null)
})

test('offline channel: last title, when it ended, channel picture beside the title', () => {
  const card = buildCard('live', { status: 'CLOSE', liveTitle: '어제 방송', closeDate: '2026-12-01 18:47:20', channel }, ctx)
  const section = card.component.components[0]
  assert.equal(section.type, 9)
  assert.deepEqual(section.accessory, { type: 11, media: { url: 'https://nng-phinf.pstatic.net/avatar.png' } })
  assert.ok(texts(card.component).includes(`⚫ 방송 종료 · <t:${kst('2026-12-01 18:47:20')}:R>`))
})

test('replay and clip cards show the length; pictures only from Naver image hosts', () => {
  const video = buildCard('video', { videoType: 'REPLAY', videoTitle: '다시보기', duration: 26513, readCount: 2615, videoCategoryValue: '게임', publishDateAt: 1796045459217, thumbnailImageUrl: 'https://video-phinf.pstatic.net/t.jpg', channel }, ctx)
  assert.equal(video.component.components.find((c) => c.type === 12).items[0].media.url, 'https://video-phinf.pstatic.net/t.jpg?type=w480')
  assert.ok(texts(video.component).includes('▶ 7:21:53 · 조회 2,615 · 게임'))
  assert.ok(texts(video.component).includes('-# <t:1796045459:R> · linkcard'))
  const clip = buildCard('clip', { clipTitle: '클립', duration: 70, createdDate: '2026-12-01 17:50:39', thumbnailImageUrl: 'https://evil.example/t.jpg', optionalProperty: { ownerChannel: channel } }, ctx)
  assert.equal(texts(clip.component)[0], '-# 치지직 클립 · 스트리머\n### 클립')
  assert.ok(texts(clip.component).includes('▶ 1:10'))
  // 모르는 곳의 그림은 버린다(채널 그림만 남음)
  assert.ok(!clip.component.components.some((c) => c.type === 12))
  assert.equal(clip.component.components[0].accessory.media.url, 'https://nng-phinf.pstatic.net/avatar.png')
})
