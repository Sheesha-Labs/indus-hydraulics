/**
 * robots.txt (S13-T01): Ops honours it on every page it fetches from a supplier's site. The group for our user
 * agent's product token wins over `*`; within a group the longest matching Allow/Disallow wins, Allow on a tie.
 * `*` and `$` wildcards are supported. No robots.txt, or one that cannot be read, allows everything (RFC 9309 §2.3.1.3
 * treats an unreachable file as "allow" for 4xx; a 5xx is treated by the caller as "do not fetch").
 */
interface Rule {
  allow: boolean
  pattern: string
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$')
  const body = anchored ? pattern.slice(0, -1) : pattern
  const re = new RegExp(
    `^${body
      .split('*')
      .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}${anchored ? '$' : ''}`
  )
  return re.test(path)
}

export type RobotsPolicy = (pathAndQuery: string) => boolean

export const ALLOW_ALL: RobotsPolicy = () => true

/** `userAgent` like "IndusOperations/1.0": its product token ("indusoperations") selects a group. */
export function parseRobots(text: string, userAgent: string): RobotsPolicy {
  const token = userAgent.split('/')[0]!.trim().toLowerCase()
  const groups: { agents: string[]; rules: Rule[] }[] = []
  let current: { agents: string[]; rules: Rule[] } | null = null
  let lastWasAgent = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    if (!line) continue
    const i = line.indexOf(':')
    if (i < 0) continue
    const key = line.slice(0, i).trim().toLowerCase()
    const value = line.slice(i + 1).trim()
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else if ((key === 'allow' || key === 'disallow') && current) {
      lastWasAgent = false
      if (value) current.rules.push({ allow: key === 'allow', pattern: value })
    } else {
      lastWasAgent = false
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)))
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'))
  const rules = chosen.flatMap((g) => g.rules)
  if (!rules.length) return ALLOW_ALL
  return (path) => {
    let best: Rule | null = null
    for (const r of rules) {
      if (!matches(r.pattern, path)) continue
      if (
        !best ||
        r.pattern.length > best.pattern.length ||
        (r.pattern.length === best.pattern.length && r.allow)
      )
        best = r
    }
    return best ? best.allow : true
  }
}
