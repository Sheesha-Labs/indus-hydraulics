/**
 * S37-T02 · reads the sampler CSVs and prints the numbers capacity.md records: peak and p95 ops_app connections
 * (and all clients), and for the storefront probe the error count and p95 time before, during and after the load
 * window (--window <start ISO>,<end ISO>; without it the whole file is "during").
 *
 *   bun scripts/ops-load/report.ts conn.csv [store.csv] [--window 2026-12-05T10:00:00Z,2026-12-05T10:30:00Z]
 */
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const wi = args.indexOf('--window')
const window = wi >= 0 ? args[wi + 1]!.split(',').map((s) => Date.parse(s)) : null
const files = args.filter((a, i) => !a.startsWith('--') && (wi < 0 || i !== wi + 1))

function rows(file: string): Array<Record<string, string>> {
  const [head, ...lines] = readFileSync(file, 'utf8').trim().split('\n')
  const cols = head!.split(',')
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [cols[i]!, v])))
}
const p95 = (xs: number[]) => {
  if (!xs.length) return NaN
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))]!
}
const phase = (at: string) => {
  if (!window) return 'during'
  const t = Date.parse(at)
  return t < window[0]! ? 'before' : t > window[1]! ? 'after' : 'during'
}

const conn = rows(files[0]!).filter((r) => r.ops_app !== '')
const ops = conn.map((r) => Number(r.ops_app))
const all = conn.map((r) => Number(r.all_clients))
console.log(
  `connection samples: ${conn.length} (${conn.filter((r) => r.ops_app === '').length} failed)`
)
console.log(`ops_app   peak ${Math.max(...ops)}  p95 ${p95(ops)}  (budget 15)`)
console.log(
  `all       peak ${Math.max(...all)}  p95 ${p95(all)}  of max_connections ${conn[0]?.max_connections ?? '?'}`
)
console.log(`idle in transaction peak ${Math.max(...conn.map((r) => Number(r.ops_app_idle_tx)))}`)

if (files[1]) {
  const store = rows(files[1])
  for (const ph of ['before', 'during', 'after']) {
    const xs = store.filter((r) => phase(r.at!) === ph)
    if (!xs.length) continue
    const errors = xs.filter((r) => !/^[23]/.test(r.status ?? '')).length
    console.log(
      `storefront ${ph.padEnd(6)} requests ${xs.length}  errors ${errors}  p95 ${p95(xs.map((r) => Number(r.time_total))).toFixed(3)} s`
    )
  }
}
