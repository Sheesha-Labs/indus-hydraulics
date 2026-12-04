/**
 * S36-T05 pool pressure drill: open N connections to the LOCAL database, each sleeping S seconds, print the
 * connection count by role every 5 s, then close them. Usage: tsx hold-connections.ts --count 14 --seconds 300.
 */
import { PrismaClient } from '@indus/ops-db'
import { assertLocalDatabase, assertNonProduction } from './assert-non-production'
import { finishDrill, startDrill } from './record-drill'

assertNonProduction()
assertLocalDatabase()
const arg = (name: string, d: number) =>
  Number(process.argv[process.argv.indexOf(name) + 1] ?? d) || d
const count = arg('--count', 14)
const seconds = arg('--seconds', 300)
const url = `${process.env.DATABASE_URL!}${process.env.DATABASE_URL!.includes('?') ? '&' : '?'}connection_limit=1`
const run = await startDrill('pool_saturation')
const held = Array.from({ length: count }, () => new PrismaClient({ datasourceUrl: url }))
const sleeps = held.map((db) =>
  db.$queryRawUnsafe(`SELECT pg_sleep(${Math.round(seconds)})`).catch(() => undefined)
)
const watch = new PrismaClient({ datasourceUrl: url })
const timer = setInterval(async () => {
  const rows = await watch.$queryRaw<Array<{ usename: string; n: number }>>`
    SELECT usename, count(*)::int AS n FROM pg_stat_activity WHERE usename IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`
  console.log(rows.map((r) => `${r.usename}:${r.n}`).join('  '))
}, 5000)
await Promise.all(sleeps)
clearInterval(timer)
await Promise.all([...held, watch].map((db) => db.$disconnect()))
await finishDrill(run, {
  outcome: 'partial',
  observations: [],
  timeToDetectSec: null,
  timeToRecoverSec: null,
})
