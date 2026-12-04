/**
 * S37-T02 · reads a Postgres log written with auto_explain (JSON format, ANALYZE, BUFFERS) while
 * apps/ops/src/data/capacity.volume.test.ts ran, and prints one markdown row per screen: statements, total time,
 * the slowest statement's worst plan node, and every sequential scan that read more than 10,000 rows.
 *
 *   docker logs ops-pg > pg.log 2>&1; bun scripts/ops-load/explain-report.ts pg.log
 *
 * Uses the last run in the log (from the last `capacity:start:` marker of the first screen).
 */
import { readFileSync } from 'node:fs'

type Node = {
  'Node Type': string
  'Relation Name'?: string
  'Index Name'?: string
  'Actual Total Time'?: number
  'Actual Rows'?: number
  'Actual Loops'?: number
  'Rows Removed by Filter'?: number
  Plans?: Node[]
}
type Entry = { ms: number; text: string; plan: Node }

const file = process.argv[2]
if (!file) {
  console.error('usage: explain-report.ts <postgres log>')
  process.exit(2)
}
const lines = readFileSync(file, 'utf8').split('\n')
const entries: Entry[] = []
for (let i = 0; i < lines.length; i++) {
  const m = /LOG:\s+duration: ([\d.]+) ms\s+plan:\s*$/.exec(lines[i]!)
  if (!m) continue
  const buf: string[] = []
  let j = i + 1
  while (j < lines.length && !/^\d{4}-\d{2}-\d{2} /.test(lines[j]!)) buf.push(lines[j++]!)
  try {
    const j0 = JSON.parse(buf.join('\n')) as { 'Query Text': string; Plan: Node }
    entries.push({ ms: Number(m[1]), text: j0['Query Text'], plan: j0.Plan })
  } catch {
    // not a JSON plan
  }
  i = j - 1
}

function walk(n: Node, f: (n: Node) => void) {
  f(n)
  for (const c of n.Plans ?? []) walk(c, f)
}
const self = (n: Node) =>
  (n['Actual Total Time'] ?? 0) -
  (n.Plans ?? []).reduce((s, c) => s + (c['Actual Total Time'] ?? 0), 0)
const read = (n: Node) =>
  ((n['Actual Rows'] ?? 0) + (n['Rows Removed by Filter'] ?? 0)) * (n['Actual Loops'] ?? 1)

const firstStart = entries
  .map((e) => e.text)
  .lastIndexOf(entries.find((e) => e.text.includes('capacity:start:'))?.text ?? '')
let screen: string | null = null
const by = new Map<string, Entry[]>()
const startIdx = entries.findLastIndex((e) => /capacity:start:enquiries\.table/.test(e.text))
for (const e of entries.slice(Math.max(startIdx, firstStart, 0))) {
  const s = /capacity:start:([\w.]+)/.exec(e.text)
  if (s) {
    screen = s[1]!
    by.set(screen, [])
    continue
  }
  if (/capacity:end:/.test(e.text)) {
    screen = null
    continue
  }
  if (screen && !/^\s*(BEGIN|COMMIT|SET|DEALLOCATE)/i.test(e.text)) by.get(screen)!.push(e)
}

console.log(
  '| Screen | Statements | Time (ms) | Slowest statement (ms) | Worst node | Seq scans > 10k rows |'
)
console.log('|---|---|---|---|---|---|')
for (const [name, es] of by) {
  const total = es.reduce((s, e) => s + e.ms, 0)
  const slow = [...es].sort((a, b) => b.ms - a.ms)[0]
  let worst: Node | null = null
  if (slow) walk(slow.plan, (n) => (!worst || self(n) > self(worst) ? (worst = n) : null))
  const seq: string[] = []
  for (const e of es)
    walk(e.plan, (n) => {
      if (n['Node Type'] === 'Seq Scan' && read(n) > 10_000)
        seq.push(`${n['Relation Name']} (${read(n)})`)
    })
  const w = worst as Node | null
  const wtxt = w
    ? `${w['Node Type']}${w['Relation Name'] ? ` on ${w['Relation Name']}` : ''}${w['Index Name'] ? ` using ${w['Index Name']}` : ''} · ${self(w).toFixed(1)} ms · ${w['Actual Rows'] ?? 0} rows`
    : '—'
  console.log(
    `| ${name} | ${es.length} | ${total.toFixed(1)} | ${slow ? slow.ms.toFixed(1) : '—'} | ${wtxt} | ${[...new Set(seq)].join(', ') || '—'} |`
  )
}
