import { test } from 'node:test'
import assert from 'node:assert/strict'
import { match, parsePost, buildCard } from '../src/sites/arca.js'

const u = (s) => new URL(s)
// Arca 글 페이지 모양을 본뜬 합성 픽스처(실제 글 내용 아님). 베스트 채널에서 연 경우.
const PAGE = `<html><head><title>테스트 - 베스트 라이브</title></head><body>
<div class="board-title"><div class="head"><a href="/b/live" class="title" data-channel-name="베스트 라이브"><span>베스트 라이브</span></a></div></div>
<div class="article-wrapper">
<div class="edit-menu"><a href="/b/testch" class="left" title="테스트 채널 채널로 가기">테스트 채널 채널로 가기</a></div>
<div class="article-head"><div class="title-row"><div class="title"> <span class="badge category-badge">정보</span> <span class="badge category-badge"></span> 제목 &amp; *기호* </div></div>
<div class="info-row"><div class="member-info"><span class="user-info "><a href="/u/@x" data-filter="글쓴이">글쓴이</a></span></div>
<div class="article-info article-info-section"> <span class="head">추천</span> <span class="body" style="color: #2356FF;">165</span> <span class="sep"></span> <span class="head">비추천</span> <span class="body">0</span> <span class="head">댓글</span> <span class="body comment-count">1,076</span> <span class="head">조회수</span> <span class="body">6566</span> <span class="date"><span class="head">작성일</span> <span class="body"><time datetime="2026-12-01T08:11:31.000Z">2026-12-01 08:11:31</time></span></span> </div></div></div>
<div class="article-body"><div class="fr-view article-content"><p><img src="//ac.arca.live/20261201sac/abc.png?expires=1796127109&amp;key=K"></p><p>첫 줄 @everyone</p><div><p>둘째 줄 &lt;t:0:R&gt;</p></div><script>x='</div>'</script></div>
<div class="vote-area"><button>추천! <small id="ratingUp">165</small></button></div></div>
<div class="article-menu mt-2"></div>
</div></body></html>`

test('recognises arca.live post links only', () => {
  assert.deepEqual(match(u('https://arca.live/b/live/190850212?p=1')), { channel: 'live', post: '190850212', original: 'https://arca.live/b/live/190850212', fetchUrl: 'https://arca.live/b/live/190850212' })
  for (const link of ['https://arca.live/b/live', 'https://arca.live/u/@x/1', 'https://arca.live/b/live/1/edit', 'https://arca.live/b/live/abc', 'https://arca.live.evil.com/b/live/1'])
    assert.equal(match(u(link)), null, link)
})

test('reads the post: original channel (not the best board), category, title, counts, time, body, first picture', () => {
  const post = parsePost(PAGE)
  assert.equal(post.channelName, '테스트 채널')
  assert.equal(post.category, '정보')
  assert.equal(post.title, '제목 & *기호*')
  assert.equal(post.nick, '글쓴이')
  assert.deepEqual([post.up, post.comments, post.views], [165, 1076, 6566])
  assert.equal(post.postedAt, Date.UTC(2026, 11, 1, 8, 11, 31) / 1000)
  assert.equal(post.image, 'https://ac.arca.live/20261201sac/abc.png?expires=1796127109&key=K')
  // 본문만: 아래 추천 버튼 글자·스크립트는 빠진다
  assert.deepEqual(post.text.split('\n').filter(Boolean), ['첫 줄 @everyone', '둘째 줄 <t:0:R>'])
  assert.equal(parsePost('<html>삭제된 게시물</html>'), null)
})

test('card: escaped text, picture, counts; no button (the pasted link opens the post)', () => {
  const { component } = buildCard(parsePost(PAGE), { url: 'https://arca.live/b/live/190850212', brand: 'linkcard' })
  const texts = component.components.filter((c) => c.type === 10).map((c) => c.content)
  assert.equal(texts[0], '-# 아카라이브 · 테스트 채널\n### \\[정보\\] 제목 & \\*기호\\*')
  assert.ok(texts[1].includes('\\@everyone') && texts[1].includes('\\<t\\:0\\:R\\>'))
  assert.equal(texts.at(-1), `-# 글쓴이 · 조회 6,566 · 추천 165 · 댓글 1,076 · <t:${Date.UTC(2026, 11, 1, 8, 11, 31) / 1000}:R> · linkcard`)
  assert.ok(component.components.some((c) => c.type === 12))
  assert.ok(!component.components.some((c) => c.type === 1))
})
