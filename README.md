# card — 한국 사이트 링크를 디스코드에서 제대로 보이게

디시인사이드 링크는 디스코드에 붙여도 미리보기가 아예 안 뜨고, 네이버 블로그는 블로그 이름만 뜹니다.
링크 앞에 `minebot.org/` 만 붙이면 제목·본문 첫 줄·그림·조회수가 담긴 카드로 보입니다.

```
https://gall.dcinside.com/mgallery/board/view/?id=bser&no=12071526
→ https://minebot.org/gall.dcinside.com/mgallery/board/view/?id=bser&no=12071526
```

<!-- 캡처: docs/images/dc.png (왼쪽 원래 링크, 오른쪽 minebot.org) -->
![디시 링크 전/후](docs/images/dc.png)

링크를 누른 사람은 바로 원래 페이지로 갑니다. 카드는 디스코드 미리보기에만 쓰입니다.

## 되는 사이트

| 사이트 | 지금 디스코드 | card |
|---|---|---|
| 디시인사이드 (일반·마이너·미니, 모바일, 짧은 주소) | 미리보기 없음 | 갤러리 · 제목 · 본문 첫 줄 · 그림 · 글쓴이 · 조회 · 추천 · 댓글 · 몇 분 전 |
| 네이버 블로그 | 블로그 이름만 | 제목 · 본문 첫 줄 · 첫 사진 · 댓글 · 몇 분 전, 맛집 글이면 📍 가게 이름 · 주소 · 지도 보기 |
| 치지직 (생방송 · 다시보기 · 클립 · 채널) | 제목 + 작은 그림 + 모든 방송 같은 문구 | 🔴 LIVE · 시청자 수 · 게임 · 시작 시각, 다시보기·클립 길이 |
| SOOP (아프리카TV 옛 주소 포함) | 작은 그림 | 🔴 LIVE · 카테고리 · 방송 화면, 꺼져 있으면 ⚫ 오프라인 |
| 인스티즈 | 제목이 큰따옴표에서 잘림, 작은 그림 | 제목 전체 · 게시판 · 본문 첫 줄 · 그림 · 조회 · 댓글 |

<!-- 캡처: docs/images/blog.png, docs/images/chzzk.png -->
![네이버 블로그](docs/images/blog.png)
![치지직](docs/images/chzzk.png)

카드를 못 만들 때(삭제된 글, 사이트가 막을 때 등)는 디스코드를 원래 링크로 보내서 원래 미리보기가 나옵니다.
`minebot.org/` 를 붙여서 원래보다 못하게 나오는 일은 없습니다.

## 안 되는 사이트와 이유

사이트가 robots.txt로 금지했거나 봇을 막는 곳은 읽지 않고, 우회하지 않습니다.

| 사이트 | 이유 |
|---|---|
| 아카라이브 | Cloudflare 서버 요청을 429로 거절 → 원래 미리보기로 |
| 네이버 지도·플레이스, 카카오맵 | robots.txt가 첫 화면 말고 전부 금지 |
| 나무위키, 더쿠 | 봇 확인 화면만 줌 |
| 네이버 웹툰 회차, 치지직 클립 재생 | robots.txt 금지 (회차 페이지, 네이버 영상 재생 API) |

## 사용 팁

- `https://` 는 있어도 없어도 됩니다. `minebot.org/https://blog.naver.com/...` 도 됩니다.
- 디스코드는 같은 링크의 카드를 30분쯤 기억합니다. 새로 보고 싶으면 끝에 `?v=2` 처럼 아무 글자나 붙이세요.

## 지키는 것

- **robots.txt를 지킵니다.** 사이트가 금지한 경로는 읽지 않습니다(디시의 일부 갤러리 등).
- **우회하지 않습니다.** 429·403을 받으면 그 사이트에 10분(Retry-After가 있으면 그만큼) 묻지 않습니다.
- **필요한 만큼만 읽습니다.** 본문 앞부분까지만 받고 나머지(댓글·광고)는 받지 않습니다. 같은 글은 5분 동안 저장해 두고 다시 읽지 않습니다.
- **요청 제한.** 한 곳에서 1분에 60장, 한 사이트를 1분에 120번까지만 새로 읽습니다. 넘치면 원래 링크로 보냅니다.
- **정해진 사이트만.** 지원하는 사이트의 정해진 주소 모양만 받고, 그 사이트 주소만 읽습니다(열린 리다이렉트·SSRF 없음).
- **글이 카드를 조작할 수 없습니다.** 본문에 `@everyone`, 시간 태그, 링크, 제목 기호를 넣어도 글자 그대로 보입니다.
- **남기지 않습니다.** 기록에는 "어느 사이트가 왜 안 읽혔는지(사이트 이름·상태 코드)"만 남고, 주소나 글 내용은 남기지 않습니다.
- 사이트에는 `minebot-card` 라는 이름으로 접속합니다. robots.txt에서 이 이름으로 막을 수 있습니다.

## 어떻게 동작하나

```
디스코드 ──▶ minebot.org/<원래 링크> ──▶ (사이트 모듈이 주소 확인)
                │                         │
     사람이면 302 ──▶ 원래 페이지          └─▶ robots.txt 확인 → 페이지 앞부분만 읽기 → 카드
                                                       │ 실패하면
                                                       └─▶ 302 원래 링크(디스코드 기본 미리보기)
```

카드는 디스코드의 [컴포넌트 임베드](https://docs.discord.com/developers/link-previews/component-embeds)(2026년 10월 공개)로 만들고, 같은 페이지에 Open Graph 태그도 넣어서 카카오톡·슬랙·텔레그램에서도 제목·그림이 나옵니다.

- Cloudflare Worker 하나, 의존성 없음
- `src/sites/*.js` 사이트마다 파일 하나: `match(주소)` 와 `card(…)` 만 있으면 됩니다
- 카드 데이터는 디스코드 제한(3,000바이트) 안에 들어갈 때까지 본문을 줄입니다

## 직접 띄우기

```sh
npm test                       # 시험 (Node 20+)
node scripts/try.mjs "gall.dcinside.com/bser/12071526"   # 실제 사이트로 카드 만들어 보기
npx wrangler deploy            # wrangler.jsonc의 도메인을 내 도메인으로 바꾼 뒤
```

## 사이트 추가하기

1. `src/sites/<사이트>.js` 에 `match(url)` 과 `card(m, { fetchPage, brand })` 를 만듭니다.
2. 그 사이트의 robots.txt가 허락하는지 먼저 확인합니다.
3. `test/` 에 실제 글이 아닌 **꾸며 낸** HTML 조각으로 시험을 씁니다(남의 글을 저장소에 넣지 않기).
4. `src/sites/index.js` 에 추가합니다.

## 라이선스

MIT

---

## English

**card** fixes Discord link previews for Korean sites. Put `minebot.org/` in front of a link and Discord shows a proper
card (title, first lines, picture, counts) instead of nothing (DCInside) or just the blog name (Naver Blog).
People who click are sent straight to the original page. Supported: DCInside, Naver Blog, CHZZK, SOOP, Instiz.

Built as one dependency-free Cloudflare Worker on Discord's Component Embeds. It follows robots.txt, never gets around
blocks (sites answering 429/403 are left alone for a while), reads only the top of each page, caches cards for five
minutes, rate-limits, and falls back to the original link whenever a card can't be made, so it is never worse than
pasting the link itself.
