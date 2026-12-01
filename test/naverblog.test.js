import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { match, parsePost, buildCard } from '../src/sites/naverblog.js'

const FIXTURE = readFileSync(new URL('./fixtures/naverblog-post.html', import.meta.url), 'utf8')
const u = (s) => new URL(s)
const URL_ = 'https://blog.naver.com/tester/224497788931'

test('recognises Naver blog post links and always reads the mobile page', () => {
  const cases = [
    ['https://blog.naver.com/tester/224497788931', 'https://blog.naver.com/tester/224497788931'],
    ['https://m.blog.naver.com/tester/224497788931', 'https://m.blog.naver.com/tester/224497788931'],
    ['https://blog.naver.com/PostView.naver?blogId=tester&logNo=224497788931&from=search', 'https://blog.naver.com/tester/224497788931'],
    ['https://m.blog.naver.com/PostView.nhn?blogId=tester&logNo=224497788931', 'https://m.blog.naver.com/tester/224497788931'],
    ['https://blog.naver.com/tester?Redirect=Log&logNo=224497788931', 'https://blog.naver.com/tester/224497788931'],
  ]
  for (const [link, original] of cases) {
    const m = match(u(link))
    assert.ok(m, link)
    assert.equal(m.fetchUrl, 'https://m.blog.naver.com/tester/224497788931', link)
    assert.equal(m.original, original, link)
  }
  for (const link of [
    'https://blog.naver.com/tester',
    'https://blog.naver.com/PostList.naver?blogId=tester',
    'https://blog.naver.com/tester/abc',
    'https://blog.naver.com/te.ster/1',
    'https://cafe.naver.com/tester/1',
    'https://blog.naver.com.evil.com/tester/1',
  ]) assert.equal(match(u(link)), null, link)
})

test('reads the post: title, blog, author, time, comments, paragraphs, first photo and places', () => {
  const post = parsePost(FIXTURE)
  assert.equal(post.title, '테스트 카페 후기 & 빵')
  assert.equal(post.blogName, '테스트 블로그 ✧°')
  assert.equal(post.nick, '글쓴이')
  assert.equal(post.postedAt, 1795997888)
  assert.equal(post.comments, 4)
  // 제목 문단·빈 문단·스크립트 속 글자는 빼고 본문 문단만
  assert.deepEqual(post.text.split('\n'), ['첫 문단 굵게', '둘째 문단 @everyone <t:0:R>'])
  // 광고 배너·스티커는 건너뛰고 첫 사진을 480px로
  assert.equal(post.image, 'https://mblogthumb-phinf.pstatic.net/a/b.jpg?type=w480')
  assert.deepEqual(post.places, [{ name: '테스트 카페', address: '서울특별시 성동구 테스트길 1', id: '1935471901' }])
  assert.equal(parsePost('<html><head></head><body>비공개 글</body></html>'), null)
})

test('old-editor posts without paragraphs fall back to Naver\'s summary and representative image', () => {
  const old = FIXTURE.replace(/<div class="se-main-container">[\s\S]*<\/div>\s*<\/body>/, '</body>')
  const post = parsePost(old)
  assert.equal(post.text, '요약 문장입니다…')
  assert.equal(post.image, 'https://blogthumb.pstatic.net/rep.gif?type=w2')
  assert.deepEqual(post.places, [])
})

test('one place gets its address and a map button; many places (a trip) only "first + n more"', () => {
  const one = buildCard(parsePost(FIXTURE), { url: URL_, brand: 'linkcard' }).component
  const texts = one.components.filter((c) => c.type === 10).map((c) => c.content)
  assert.ok(texts.includes('📍 **테스트 카페** · 서울특별시 성동구 테스트길 1'))
  assert.ok(texts.some((t) => t.includes('\\@everyone') && t.includes('\\<t\\:0\\:R\\>')))
  // 버튼은 지도 보기 하나(원문 보기는 붙인 링크가 대신한다)
  assert.deepEqual(one.components.at(-1).components.map((b) => [b.label, b.url]), [
    ['지도 보기', 'https://map.naver.com/p/entry/place/1935471901'],
  ])
  const trip = { ...parsePost(FIXTURE), places: [{ name: '공항', address: 'a', id: '1' }, { name: '바다', address: 'b', id: '2' }, { name: '시장', address: 'c', id: '3' }] }
  const card = buildCard(trip, { url: URL_, brand: 'linkcard' }).component
  assert.ok(card.components.some((c) => c.content === '📍 공항 외 2곳'))
  assert.ok(!card.components.some((c) => c.type === 1), 'no buttons for a trip')
})
