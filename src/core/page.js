/**
 * The HTML a link preview crawler receives: a Discord component embed plus Open Graph tags.
 * Discord reads the component embed; every other app (KakaoTalk, Slack, Telegram…) and Discord's own
 * fallback read the Open Graph tags.
 */
import { escapeAttr, utf8Bytes } from './text.js'

/** Discord's limit is 3,000 bytes; keep a margin. */
export const PAYLOAD_LIMIT = 2900

/** Serialised exactly as it appears in the page ("<" → < so text can never close the script tag). */
export const payloadJson = (component) => JSON.stringify({ component }).replace(/</g, '\\u003c')

/**
 * Tries build(0), build(1), … until the payload fits. Each level should drop or shorten something.
 * Returns null when even the last level is too big.
 */
export function fitPayload(build, levels) {
  for (let level = 0; level < levels; level++) {
    const component = build(level)
    if (component && utf8Bytes(payloadJson(component)) <= PAYLOAD_LIMIT) return component
  }
  return null
}

/**
 * @param {{ component?: object|null, og: { title: string, description?: string, siteName?: string, image?: string|null, url: string, color?: number } }} card
 */
export function cardPage({ component, og }) {
  const meta = [
    ['og:type', 'website'],
    ['og:title', og.title],
    ['og:description', og.description],
    ['og:site_name', og.siteName],
    ['og:url', og.url],
    ['og:image', og.image],
    ['twitter:card', og.image ? 'summary_large_image' : 'summary'],
    ['theme-color', og.color == null ? null : `#${og.color.toString(16).padStart(6, '0')}`],
  ].filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `<meta ${k.startsWith('og:') ? 'property' : 'name'}="${k}" content="${escapeAttr(v)}">`)
  const embed = component ? `\n<script id="discord:component-embed" type="application/json">${payloadJson(component)}</script>` : ''
  return `<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<title>${escapeAttr(og.title)}</title>
${meta.join('\n')}${embed}
</head><body>
<p><a href="${escapeAttr(og.url)}">${escapeAttr(og.title)}</a></p>
</body></html>`
}
