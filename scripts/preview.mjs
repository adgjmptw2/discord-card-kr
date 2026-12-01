// Rough Discord look for cards, without deploying: node scripts/preview.mjs out/card-1.html [more…] > out/preview.html
// Only for eyeballing layout; Discord's real rendering is the judge.
import { readFileSync } from 'node:fs'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const ago = (unix) => {
  const s = Math.max(0, Date.now() / 1000 - unix)
  if (s < 60) return '방금'
  if (s < 3600) return `${Math.floor(s / 60)}분 전`
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}일 전`
  if (s < 86400 * 365) return `${Math.floor(s / 86400 / 30)}달 전`
  return `${Math.floor(s / 86400 / 365)}년 전`
}

/** The small part of Discord markdown the cards use. */
function markdown(text) {
  const keep = []
  const hold = (html) => `\u0000${keep.push(html) - 1}\u0000`
  let s = text.replace(/\\([^A-Za-z0-9\s])/g, (_, c) => hold(esc(c)))
  s = s.replace(/<t:(\d+):R>/g, (_, t) => hold(`<span class="ts">${ago(+t)}</span>`))
  s = esc(s).replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a>$1</a>')
  const lines = s.split('\n').map((line) => {
    if (line.startsWith('-# ')) return `<div class="sub">${line.slice(3)}</div>`
    const h = line.match(/^(#{1,3}) (.*)$/)
    if (h) return `<div class="h${h[1].length}">${h[2]}</div>`
    return `<div>${line || '&nbsp;'}</div>`
  })
  return lines.join('').replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i])
}

function component(c) {
  if (c.type === 10) return `<div class="text">${markdown(c.content)}</div>`
  if (c.type === 12) return `<div class="gallery">${c.items.map((it) => `<img src="${esc(it.media.url)}">`).join('')}</div>`
  if (c.type === 14) return '<hr>'
  if (c.type === 1) return `<div class="row">${c.components.map((b) => `<span class="btn">${esc(b.label || '')} <b>↗</b></span>`).join('')}</div>`
  if (c.type === 9) return `<div class="section"><div>${c.components.map(component).join('')}</div>${c.accessory?.media ? `<img class="thumb" src="${esc(c.accessory.media.url)}">` : ''}</div>`
  return ''
}

const cards = process.argv.slice(2).map((file) => {
  const page = readFileSync(file, 'utf8')
  const json = (page.match(/<script id="discord:component-embed"[^>]*>([\s\S]*?)<\/script>/) || [])[1]
  const og = (k) => ((page.match(new RegExp(`property="og:${k}" content="([^"]*)"`)) || [])[1] || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  if (!json) return `<div class="msg"><div class="link">${esc(og('url'))}</div><div class="none">(카드 없음: 기본 미리보기)</div></div>`
  const { component: root } = JSON.parse(json)
  const color = `#${(root.accent_color ?? 0x4e5058).toString(16).padStart(6, '0')}`
  return `<div class="msg"><div class="link">https://minebot.org/${esc(og('url').replace(/^https:\/\//, ''))}</div>
  <div class="card" style="border-left-color:${color}">${root.components.map(component).join('')}</div></div>`
})

process.stdout.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
body { margin: 0; padding: 24px; background: #313338; color: #dbdee1; font: 15px/1.375 "Malgun Gothic", "gg sans", sans-serif; width: 560px; }
.msg { display: grid; gap: 4px; margin-bottom: 22px; }
.link { color: #00a8fc; font-size: 15px; word-break: break-all; }
.card { background: #2b2d31; border: 1px solid #3f4147; border-left: 4px solid; border-radius: 8px; padding: 14px 16px; display: grid; gap: 8px; max-width: 520px; }
.text a { color: #00a8fc; } .h3 { font-size: 16px; font-weight: 700; color: #f2f3f5; } .h2 { font-size: 20px; font-weight: 700; } .h1 { font-size: 24px; font-weight: 700; }
.sub { font-size: 12.5px; color: #949ba4; } .ts { background: #3f4147; border-radius: 3px; padding: 0 2px; }
.gallery img { width: 100%; max-height: 300px; object-fit: cover; border-radius: 8px; display: block; }
.row { display: flex; gap: 8px; } .btn { background: #4e5058; color: #fff; border-radius: 8px; padding: 6px 14px; font-size: 14px; font-weight: 600; } .btn b { font-weight: 400; opacity: .8; }
.none { color: #949ba4; font-size: 13px; } hr { border: 0; border-top: 1px solid #3f4147; width: 100%; margin: 2px 0; }
.section { display: flex; gap: 12px; justify-content: space-between; } .thumb { width: 85px; height: 85px; object-fit: cover; border-radius: 8px; }
</style></head><body>${cards.join('\n')}</body></html>`)
