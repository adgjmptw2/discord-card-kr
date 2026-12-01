/**
 * robots.txt check (RFC 9309) before reading a page. Rules are kept an hour per origin.
 * A missing robots.txt (4xx) allows everything; an unreachable one (5xx, network) allows nothing.
 */

const TTL_MS = 60 * 60_000
const cache = new Map()   // origin → { at, groups | null (allow all) | 'deny' }

/** Exported for tests. */
export function parseRobots(text) {
  const groups = []
  let current = null
  let lastWasAgent = false
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i)
    if (!m) continue
    const key = m[1].toLowerCase(), value = m[2].trim()
    if (key === 'user-agent') {
      if (!lastWasAgent) groups.push((current = { agents: [], rules: [] }))
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else {
      lastWasAgent = false
      if (current && (key === 'allow' || key === 'disallow') && value) current.rules.push({ allow: key === 'allow', path: value, re: compile(value) })
    }
  }
  return groups
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** "*" matches anything, a trailing "$" anchors the end; everything else is a literal prefix. */
function compile(path) {
  const anchored = path.endsWith('$')
  const body = (anchored ? path.slice(0, -1) : path).split('*').map(escapeRe).join('.*')
  return new RegExp('^' + body + (anchored ? '$' : ''))
}

/** Exported for tests: is `pathAndQuery` allowed for `agent` under these groups? Longest match wins; Allow wins ties. */
export function isAllowed(groups, agent, pathAndQuery) {
  const token = agent.toLowerCase()
  const own = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)))
  const rules = (own.length ? own : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules)
  let best = null
  for (const rule of rules) {
    if (!rule.re.test(pathAndQuery)) continue
    const length = rule.path.length
    if (!best || length > best.length || (length === best.length && rule.allow)) best = { length, allow: rule.allow }
  }
  return best ? best.allow : true
}

export async function robotsAllows(url, { agent, fetchImpl = fetch, now = Date.now }) {
  const target = new URL(url)
  let entry = cache.get(target.origin)
  if (!entry || now() - entry.at > TTL_MS) {
    let groups
    try {
      const res = await fetchImpl(`${target.origin}/robots.txt`, { headers: { 'user-agent': agent }, signal: AbortSignal.timeout(3000) })
      groups = res.ok ? parseRobots(await res.text()) : res.status >= 500 ? 'deny' : null
    } catch {
      groups = 'deny'
    }
    // 잠깐 못 읽었을 때는 마지막으로 읽은 규칙을 계속 쓴다
    if (groups === 'deny' && entry && entry.groups !== 'deny') groups = entry.groups
    entry = { at: now(), groups }
    cache.set(target.origin, entry)
  }
  if (entry.groups === 'deny') return false
  if (!entry.groups) return true
  return isAllowed(entry.groups, agent, target.pathname + target.search)
}

export const clearRobotsCache = () => cache.clear()
