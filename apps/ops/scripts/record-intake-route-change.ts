/**
 * Change the website intake route and put it on the record (S19-T06; the runbook in apps/ops/CLAUDE.md).
 *
 *   OPS_MIGRATION_URL=<postgres role URL> bun scripts/record-intake-route-change.ts --to both --reason "Start the dark run"
 *   … --to admin --reason "Roll back: forms not reaching Operations"
 *   … --to both --record-only --reason "Flipped by SQL at 09:10"      (writes the activity row only)
 *
 * In ONE transaction: reads public.store_settings."intakeRoute", sets it (unless --record-only), and writes one
 * ops.activity_event "Intake route changed <from> → <to> · <reason>" (actor system; the person is in the
 * reason). Refuses without --reason, an unknown route, a no-op, and admin → ops (the dark run comes first).
 * OPS_MIGRATION_URL must be the postgres role: ops_app has no right on public. Before touching a non-local
 * database it checks that no Vercel build is running. Prints the plan and the result, never a secret.
 */
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { PrismaClient } from '@indus/ops-db'
import { planRouteChange } from '../src/server/intake/route-change'
import { settingSubjectId } from '../src/server/settings/subject-id'
import { isLocalHost, migrationUrlRefusal } from '../src/server/setup/copy-profile'

function stop(message: string, code = 1): never {
  console.error(message)
  process.exit(code)
}

const { values } = parseArgs({
  options: {
    to: { type: 'string' },
    reason: { type: 'string' },
    'record-only': { type: 'boolean', default: false },
  },
})

const url = process.env.OPS_MIGRATION_URL
const urlRefusal = migrationUrlRefusal(url)
if (urlRefusal || !url) stop(urlRefusal ?? 'OPS_MIGRATION_URL is not set.', 2)

if (!isLocalHost(url)) {
  const out = execFileSync('vercel', ['api', '/v6/deployments?state=BUILDING&limit=5'], {
    encoding: 'utf8',
  })
  const building =
    (JSON.parse(out.slice(out.indexOf('{'))) as { deployments?: unknown[] }).deployments ?? []
  if (building.length) stop('A Vercel build is running. Wait for it to finish, then run again.')
}

const db = new PrismaClient({ datasources: { db: { url } } })
try {
  const result = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ route: string }>>`
      SELECT "intakeRoute" AS route FROM public.store_settings ORDER BY id LIMIT 1 FOR UPDATE`
    const plan = planRouteChange({
      from: rows[0]?.route ?? null,
      to: values.to,
      reason: values.reason,
      recordOnly: values['record-only'] ?? false,
    })
    if (!plan.ok) return plan
    if (plan.flip) await tx.$executeRaw`UPDATE public.store_settings SET "intakeRoute" = ${plan.to}`
    await tx.activityEvent.create({
      data: {
        actorKind: 'system',
        subjectType: 'settings',
        subjectId: settingSubjectId('intake.route'),
        kind: 'settings',
        field: 'intake.route',
        before: plan.from,
        after: plan.to,
        note: plan.note,
      },
    })
    return plan
  })
  if (!result.ok) stop(result.reason)
  console.log(result.note)
} finally {
  await db.$disconnect()
}
