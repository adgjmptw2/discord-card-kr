import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { match, parsePost, buildCard } from '../src/sites/dcinside.js'
import { payloadJson } from '../src/core/page.js'
import { utf8Bytes } from '../src/core/text.js'

const FIXTURE = readFileSync(new URL('./fixtures/dc-post.html', import.meta.url), 'utf8')
const u = (s) => new URL(s)

test('recognises every DCInside post link form and builds the address to read', () => {
  const cases = [
    ['https://gall.dcinside.com/board/view/?id=game&no=12', 'https://gall.dcinside.com/board/view/?id=game&no=12', 'https://gall.dcinside.com/board/view/?id=game&no=12'],
    ['https://gall.dcinside.com/mgallery/board/view/?id=bser&no=12071487&page=1', 'https://gall.dcinside.com/mgallery/board/view/?id=bser&no=12071487', 'https://gall.dcinside.com/mgallery/board/view/?id=bser&no=12071487'],
    ['https://gall.dcinside.com/mini/board/view/?id=tiny&no=3', 'https://gall.dcinside.com/mini/board/view/?id=tiny&no=3', 'https://gall.dcinside.com/mini/board/view/?id=tiny&no=3'],
    ['https://gall.dcinside.com/bser/3367722', 'https://gall.dcinside.com/board/view/?id=bser&no=3367722', 'https://gall.dcinside.com/bser/3367722'],
    ['https://m.dcinside.com/board/bser/12071525', 'https://gall.dcinside.com/board/view/?id=bser&no=12071525', 'https://m.dcinside.com/board/bser/12071525'],
    ['https://m.dcinside.com/mini/tiny/9', 'https://gall.dcinside.com/mini/board/view/?id=tiny&no=9', 'https://m.dcinside.com/mini/tiny/9'],
  ]
  for (const [link, fetchUrl, original] of cases) {
    const m = match(u(link))
    assert.ok(m, link)
    assert.equal(m.fetchUrl, fetchUrl, link)
    assert.equal(m.original, original, link)
  }
})

test('refuses other hosts, odd ids and non-post pages', () => {
  for (const link of [
    'https://gall.dcinside.com/mgallery/board/lists/?id=bser',
    'https://gall.dcinside.com/mgallery/board/view/?id=bser&no=0',
    'https://gall.dcinside.com/mgallery/board/view/?id=bs%2Fer&no=1',
    'https://gall.dcinside.com/mgallery/board/view/?id=bser&no=1x',
    'https://gall.dcinside.com/a/b/c',
    'https://evil.com/board/view/?id=bser&no=1',
    'https://dcinside.com.evil.com/bser/1',
    'https://gall.dcinside.com/mgallery/board/view/?id=bser',
  ]) assert.equal(match(u(link)), null, link)
})

test('reads title, gallery, author, counts, time, body text and the first real image', () => {
  const post = parsePost(FIXTURE)
  assert.equal(post.title, '테스트 글 제목 & 기호')
  assert.equal(post.head, '일반')
  assert.equal(post.gallery, '테스트 마이너 갤러리')
  assert.equal(post.nick, '글쓴이')
  assert.equal(post.views, 1234)
  assert.equal(post.up, 5)
  assert.equal(post.comments, 7)
  assert.equal(post.postedAt, Date.UTC(2026, 11, 1, 9, 4, 54) / 1000)   // 18:04:54 KST
  // 본문 그림(다른 사이트에서 못 받음) 대신 공유용 대표 그림
  assert.equal(post.image, 'https://dcimg2.dcinside.co.kr/viewimage.php?id=abc&no=share123')
  // 그림 없는 글(디시콘만 있어도)의 대표 그림은 갤러리 기본 그림이라 쓰지 않는다
  const textOnly = FIXTURE.replace(/<p><img src="https:\/\/dcimg6[^>]*><\/p>/, '')
  assert.equal(parsePost(textOnly).image, null)
  assert.deepEqual(post.text.split('\n').filter(Boolean), ['첫 줄 굵게', '둘째 줄 <t:0:R> @everyone [링크](https://evil.example)', '# 제목처럼', '- 목록처럼'])
  assert.ok(!post.text.includes('본문 밖') && !post.text.includes('window.x'), 'stops at the end of the post body, scripts ignored')
  assert.equal(parsePost('<html><title>삭제된 글</title></html>'), null)
})

test('the card cannot be steered by the post: no mentions, timestamps, links or headings from the text', () => {
  const card = buildCard(parsePost(FIXTURE), { url: 'https://gall.dcinside.com/mgallery/board/view/?id=testgall&no=1', brand: 'linkcard' })
  const texts = card.component.components.filter((c) => c.type === 10).map((c) => c.content)
  const body = texts[2]
  assert.ok(body.includes('\\<t\\:0\\:R\\>'), body)
  assert.ok(body.includes('\\@everyone'))
  assert.ok(body.includes('\\[링크\\]\\(https\\://evil.example\\)'))
  assert.ok(body.includes('\\# 제목처럼') && body.includes('\\- 목록처럼'))
  assert.equal(texts[1], '### \\[일반\\] 테스트 글 제목 & 기호')
  assert.match(texts[3], /^-# 글쓴이 · 조회 1,234 · 추천 5 · 댓글 7 · <t:1796115894:R> · linkcard$/)
  // 원문 보기 버튼 없음: 붙인 링크가 이미 원문을 연다
  assert.ok(!card.component.components.some((c) => c.type === 1))
  assert.deepEqual(card.component.components.find((c) => c.type === 12), { type: 12, items: [{ media: { url: 'https://dcimg2.dcinside.co.kr/viewimage.php?id=abc&no=share123' } }] })
  assert.equal(card.og.image, 'https://dcimg2.dcinside.co.kr/viewimage.php?id=abc&no=share123')
})

test('very long posts are shortened until the payload fits under 3,000 bytes', () => {
  const post = { ...parsePost(FIXTURE), title: '가'.repeat(400), text: Array.from({ length: 60 }, () => '나'.repeat(300)).join('\n') }
  const card = buildCard(post, { url: 'https://gall.dcinside.com/board/view/?id=a&no=1', brand: 'linkcard' })
  assert.ok(card.component)
  assert.ok(utf8Bytes(payloadJson(card.component)) <= 2900)
})
