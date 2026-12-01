import { test } from 'node:test'
import assert from 'node:assert/strict'
import { match, parsePost, buildCard } from '../src/sites/instiz.js'

const u = (s) => new URL(s)
// 인스티즈 글 페이지를 본뜬 합성 픽스처(실제 글 아님). 제목에 큰따옴표가 있어 원래 미리보기 제목이 잘리는 경우.
const PAGE = `<html><head><title>제목 &quot;따옴표&quot; - 이슈 | 인스티즈(instiz)</title>
<meta property="og:title" content="제목 "따옴표""></head><body>
<td class="tb_top"><div class="tb_titinfo"><h1 class="view_title"><a href="#"><span id="nowsubject"><i class="fa-regular"></i> 제목 "따옴표" &amp; *별*<span class="cmt" title="유효 댓글 수 135">135</span></span></a></h1>
<div class="tb_left minitext"><a href="javascript:ialert('2026/12/01 5:13:12');">15시간 전</a><span class="tb_spr">l</span>조회 <span id="hit">75014</span></div></div></td>
<div id="memo_content_1" class="memo_content"><img src="https://cdn.instiz.net/data/images/ico/ico.png"><span>2</span>
<img alt="x" src="https://cdn.instiz.net/data/cached_img/upload/2026/12/01/11/abc.jpg" width="800">
<p>첫 줄 @everyone</p><div><p>둘째 줄</p></div><script>x='</div>'</script></div>
<table id="ajax_table"><tr><td>댓글</td></tr></table></body></html>`

test('recognises Instiz post links only', () => {
  assert.deepEqual(match(u('https://instiz.net/pt/7931366?page=1')), { board: 'pt', post: '7931366', original: 'https://www.instiz.net/pt/7931366', fetchUrl: 'https://www.instiz.net/pt/7931366' })
  for (const link of ['https://www.instiz.net/pt', 'https://www.instiz.net/bbs/123', 'https://www.instiz.net/pt/abc', 'https://www.instiz.net.evil.com/pt/1'])
    assert.equal(match(u(link)), null, link)
})

test('reads the whole title (even with quotes), board, views, comments, time, body and the first post picture', () => {
  const post = parsePost(PAGE)
  assert.equal(post.title, '제목 "따옴표" & *별*')
  assert.equal(post.board, '이슈')
  assert.deepEqual([post.views, post.comments], [75014, 135])
  assert.equal(post.postedAt, Date.UTC(2026, 11, 1, 5 - 9, 13, 12) / 1000)
  assert.equal(post.image, 'https://cdn.instiz.net/data/cached_img/upload/2026/12/01/11/abc.jpg')   // icons skipped
  assert.equal(parsePost('<html>삭제</html>'), null)
})

test('card: number-only lines dropped, text escaped, no button', () => {
  const { component } = buildCard(parsePost(PAGE), { url: 'https://www.instiz.net/pt/1', brand: 'linkcard' })
  const texts = component.components.filter((c) => c.type === 10).map((c) => c.content)
  assert.equal(texts[0], '-# 인스티즈 · 이슈\n### 제목 "따옴표" & \\*별\\*')
  assert.equal(texts[1], '첫 줄 \\@everyone\n둘째 줄')
  assert.ok(!component.components.some((c) => c.type === 1))
})
