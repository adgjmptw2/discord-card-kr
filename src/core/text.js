/** Text helpers shared by every site: HTML → plain text, Discord markdown escaping, byte counting. */

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'",
  deg: '°', middot: '·', hellip: '…', bull: '•', copy: '©', reg: '®', trade: '™', times: '×', divide: '÷',
  plusmn: '±', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  sbquo: '‚', bdquo: '„', prime: '′', Prime: '″', larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔',
  hearts: '♥', spades: '♠', clubs: '♣', diams: '♦', star: '☆', sect: '§', para: '¶', micro: 'µ', cent: '¢',
  pound: '£', yen: '¥', euro: '€', won: '₩', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³',
  iexcl: '¡', iquest: '¿', shy: '', zwj: '‍', zwnj: '‌', ensp: ' ', emsp: ' ', thinsp: ' ',
}

export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (all, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    }
    return NAMED[name] ?? NAMED[name.toLowerCase()] ?? all
  })
}

/** Block-level HTML → plain text lines; scripts, styles and tags removed, blank lines squeezed. */
export function htmlToText(html) {
  const text = String(html)
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/[\s​]+/g, ' ').trim())
    .filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''))
    .join('\n')
    .trim()
}

/**
 * Escapes Discord markdown so text from a page renders as written: no headings, lists, links, mentions,
 * timestamps (<t:…>) or auto-linked URLs (":" is escaped) can be injected by a post's author.
 */
export function escapeMarkdown(s) {
  return String(s)
    .replace(/[\\*_~`|[\]()<>#@:]/g, '\\$&')
    .replace(/^(\s*)([-+])/gm, '$1\\$2')        // list markers at a line start
    .replace(/^(\s*)(\d+)\./gm, '$1$2\\.')
}

/** Cuts to at most `max` characters (code points), adding "…" when cut. */
export function truncate(s, max) {
  const chars = [...String(s)]
  if (chars.length <= max) return chars.join('')
  return chars.slice(0, Math.max(0, max - 1)).join('').trimEnd() + '…'
}

export const utf8Bytes = (s) => new TextEncoder().encode(s).length

export const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** "1234567" → "1,234,567" */
export const fmt = (n) => Math.round(Number(n)).toLocaleString('en-US')

/** The matching closing tag for the element that opens at `start` (nested same-name elements counted). */
export function elementAt(html, start, tag) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi')
  re.lastIndex = start
  let depth = 0, m
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1
    if (depth === 0) return html.slice(start, m.index + m[0].length)
  }
  return html.slice(start)
}
