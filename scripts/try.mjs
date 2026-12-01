// Runs the worker locally against the real site: node scripts/try.mjs "<original link>" [more links…]
// Prints how long it took, the component embed size, and the card; saves the page to out/.
import { mkdirSync, writeFileSync } from 'node:fs'
import { handle } from '../src/worker.js'
import { utf8Bytes } from '../src/core/text.js'

const DISCORD = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)'
mkdirSync(new URL('../out/', import.meta.url), { recursive: true })

for (const [i, link] of process.argv.slice(2).entries()) {
  const started = performance.now()
  const res = await handle(new Request(`https://card.local/${link}`, { headers: { 'user-agent': DISCORD } }), { BRAND: 'linkcard'})
  const page = await res.text()
  const ms = Math.round(performance.now() - started)
  const json = (page.match(/<script id="discord:component-embed" type="application\/json">([\s\S]*?)<\/script>/) || [])[1]
  console.log(`\n== ${link}\n   ${res.status} · ${ms}ms · payload ${json ? `${utf8Bytes(json)} bytes` : '없음(기본 미리보기)'}`)
  const show = (c) => {
    if (c.type === 10) console.log('   ' + c.content.replace(/\n/g, '\n   '))
    if (c.type === 9) { c.components.forEach(show); console.log('   [옆 그림] ' + c.accessory.media.url.slice(0, 80)) }
    if (c.type === 12) console.log('   [그림] ' + c.items[0].media.url.slice(0, 80))
    if (c.type === 1) console.log('   [버튼] ' + c.components.map((b) => b.label).join(' | '))
  }
  if (json) JSON.parse(json).component.components.forEach(show)
  writeFileSync(new URL(`../out/card-${i + 1}.html`, import.meta.url), page)
}
