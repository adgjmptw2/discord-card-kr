// CPU time to turn one saved page into a card: node scripts/cpu.mjs <saved post page.html>
// Cloudflare's free plan allows 10 ms of CPU per request; reading the page over the network does not count.
import { readFileSync } from 'node:fs'
import { parsePost, buildCard } from '../src/sites/dcinside.js'
import { cardPage } from '../src/core/page.js'

const html = readFileSync(process.argv[2], 'utf8')
const once = () => cardPage(buildCard(parsePost(html), { url: 'https://example.com', brand: 'linkcard' }))
let t = performance.now()
once()
const first = performance.now() - t
for (let i = 0; i < 20; i++) once()
const runs = 100
t = performance.now()
for (let i = 0; i < runs; i++) once()
console.log(`page ${Math.round(html.length / 1024)}K chars · first ${first.toFixed(1)}ms · warm ${((performance.now() - t) / runs).toFixed(2)}ms per card`)
