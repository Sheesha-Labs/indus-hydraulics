import 'server-only'
import {
  intakeSwitchBlockers,
  intakeTestChecks,
  type IntakeSwitchFacts,
  type IntakeTestCheck,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { env } from '../../lib/env'
import { SafeError } from '../../lib/safe-message'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { changeEnquiryStage } from '../enquiry/transition'
import { raiseNotification } from '../notify/raise'
import { cutoverSubjectId, replayQueuedSubmissions } from '../settings/cutover'
import { readIntakeRoute } from './inbox'

/**
 * Switching website intake to Operations (S21-T04, ADR-23, C25; board 237 step 4, board 235).
 *
 *   intakeSwitchFacts   what the preconditions read: the route, outbox rows waiting over two minutes, the last 24
 *                       hours of intake health, sign-offs still awaited (visitor templates, intake settings) and
 *                       the Resend sender.
 *   switchIntake        to 'ops' only when nothing blocks it (the list is returned as the error); to 'both' (back
 *                       on the dark run) with a reason. Rolling back to 'admin' is rollbackIntake (settings/cutover). Through ops.set_intake_route, one activity row, the checklist step
 *                       (In progress on the switch; Done once the live test passes) and a notice to both users.
 *                       Switching back to 'ops' after a rollback replays every queued row once.
 *   verifyLiveTest      the website's own contact form, submitted with the subject TEST INTAKE (Operations may
 *                       not write a synthetic submission into the website's tables): one enquiry or lead, one
 *                       acknowledgement through Resend, the sales@ alert linked to it and not a second enquiry,
 *                       nothing for the sweep. A pass marks step 4 Done with the checks as evidence and closes
 *                       the test enquiry (closed · other · "Cutover test").
 */
export const TEST_MARKER = 'TEST INTAKE'
const SWEEP_AGE_MS = 2 * 60_000
const VISITOR_TEMPLATES = [
  'visitor_rfq_received',
  'visitor_callback_confirmed',
  'visitor_callback_missed',
] as const
const INTAKE_SETTINGS = [
  'intake',
  'intake.callback',
  'intake.alerts',
  'intake.visitor',
  'visitor.sender',
] as const

type Actor = { id: string; role: string; name?: string | null }

export async function intakeSwitchFacts(now = new Date()): Promise<IntakeSwitchFacts> {
  const [route, stale, alerts, monitor, templates, settings] = await Promise.all([
    readIntakeRoute(),
    opsDb.$queryRaw<Array<{ n: bigint }>>`
      SELECT count(*) AS n FROM ops.intake_event_inbox
       WHERE "consumedAt" IS NULL AND "createdAt" < ${new Date(now.getTime() - SWEEP_AGE_MS)}`,
    opsDb.notification.count({
      where: {
        event: 'intake_not_reaching',
        createdAt: { gte: new Date(now.getTime() - 24 * 3_600_000) },
      },
    }),
    opsDb.intakeMonitor.findUnique({ where: { id: 1 }, select: { health: true } }),
    opsDb.emailTemplate.findMany({
      where: { key: { in: [...VISITOR_TEMPLATES] }, signoffStatus: 'awaiting' },
      select: { key: true, label: true },
    }),
    opsDb.settingsEntry.findMany({
      where: { key: { in: [...INTAKE_SETTINGS] }, signoffStatus: 'awaiting' },
      select: { key: true },
    }),
  ])
  return {
    route,
    staleUnconsumed: Number(stale[0]?.n ?? 0),
    healthyFor24h: alerts === 0 && monitor?.health !== 'not_reaching',
    awaitingSignoff: [
      ...templates.map((t) => t.label || t.key),
      ...settings.map((s) => `setting ${s.key}`),
    ],
    senderReady: !!env().RESEND_OPS_API_KEY,
  }
}

export async function switchIntake(
  actor: Actor,
  input: { to: 'ops' | 'both'; reason?: string | null },
  now = new Date()
): Promise<{ previous: string; replayed: number }> {
  const reason = input.reason?.trim() ?? ''
  if (input.to === 'ops') {
    const blockers = intakeSwitchBlockers(await intakeSwitchFacts(now))
    if (blockers.length) throw new SafeError(`Not yet: ${blockers.join(' ')}`)
  } else if (reason.length < 5) {
    throw new SafeError('Give the reason for the change (5 characters or more).')
  }
  const why =
    input.to === 'ops' ? reason || 'Cutover: website intake switched to Operations' : reason
  const previous = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const step = await tx.checklistItem.findUnique({
      where: { checklist_key: { checklist: 'cutover', key: 'intake_switch' } },
    })
    let prev = 'admin'
    try {
      const r = await tx.$queryRaw<
        Array<{ prev: string }>
      >`SELECT ops.set_intake_route(${input.to}, ${why}) AS prev`
      prev = r[0]?.prev ?? 'admin'
    } catch (e) {
      console.error('[intake] set_intake_route failed', e)
      throw new SafeError(
        'The website route could not be changed. Nothing was switched; try again.'
      )
    }
    if (prev === input.to) throw new SafeError(`Website intake already goes to ${input.to}.`)
    const stepData: Prisma.ChecklistItemUpdateInput | null =
      step && input.to === 'ops' && step.status !== 'done'
        ? { status: 'in_progress', startedAt: step.startedAt ?? now }
        : null
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: actor.id },
        subjectType: 'settings',
        subjectId: cutoverSubjectId('intake_switch'),
        changes: [
          { field: 'intake.route', before: prev, after: input.to, kind: 'settings' },
          ...(stepData && step
            ? [
                {
                  field: 'cutover.intake_switch.status',
                  before: step.status,
                  after: stepData.status,
                  kind: 'status' as const,
                },
              ]
            : []),
        ],
        note: `Intake route changed ${prev} → ${input.to} · ${why.slice(0, 300)}`,
      },
      async (t) => {
        if (stepData && step)
          await t.checklistItem.update({ where: { id: step.id }, data: stepData })
      }
    )
    return prev
  })
  // Back to Operations after a rollback: every row queued meanwhile is consumed once (the claim de-duplicates).
  const replayed = input.to === 'ops' && previous === 'admin' ? await replayQueuedSubmissions() : 0
  await raiseNotification({
    event: 'other',
    severity: 'info',
    title:
      input.to === 'ops'
        ? 'Website intake now goes to Operations'
        : 'Website intake is back on the dark run',
    body: `${actor.name ?? 'Someone'} changed the route ${previous} → ${input.to}: ${why.slice(0, 200)}.`,
    dedupeKey: `intake:route:${input.to}:${now.toISOString().slice(0, 16)}`,
    actionUrl: '/settings/intake/cutover',
    audience: 'all',
  })
  return { previous, replayed }
}

export type LiveTestResult =
  | { state: 'waiting'; since: string }
  | { state: 'checked'; passed: boolean; checks: IntakeTestCheck[]; enquiryId: string | null }

/** Look for the TEST INTAKE submission since `since` and judge it; Done on step 4 when every check passes. */
export async function verifyLiveTest(
  actor: Actor,
  input: { since: string },
  now = new Date()
): Promise<LiveTestResult> {
  const since = new Date(input.since)
  if (Number.isNaN(since.getTime())) throw new SafeError('That test time is not valid.')
  const subs = await opsDb.$queryRaw<
    Array<{
      id: string
      enquiryId: string | null
      leadId: string | null
      callbackRequestId: string | null
    }>
  >`
    SELECT id::text AS id, "enquiryId"::text AS "enquiryId", "leadId"::text AS "leadId",
           "callbackRequestId"::text AS "callbackRequestId"
      FROM ops.website_submission
     WHERE "receivedAt" >= ${since} AND NOT "isTest" AND payload::text ILIKE ${`%${TEST_MARKER}%`}
     ORDER BY "receivedAt" ASC`
  if (!subs.length) return { state: 'waiting', since: since.toISOString() }
  const records = new Set(
    subs.map((s) => s.enquiryId ?? s.leadId ?? s.callbackRequestId).filter(Boolean)
  )
  const enquiryIds = [...new Set(subs.map((s) => s.enquiryId).filter((x): x is string => !!x))]
  const subjectIds = [...records] as string[]
  const [acks, links, dupes, waiting] = await Promise.all([
    opsDb.outboundEmail.findMany({
      where: {
        channel: 'system',
        kind: { in: ['visitor_acknowledgement', 'visitor_callback_confirmation'] },
        createdAt: { gte: since },
        OR: [{ enquiryId: { in: enquiryIds } }, { subjectId: { in: subjectIds } }],
        status: { notIn: ['cancelled'] },
      },
      select: { providerMessageId: true, status: true },
    }),
    enquiryIds.length
      ? opsDb.mailLink.count({
          where: {
            enquiryId: { in: enquiryIds },
            linkedBy: 'rule',
            createdAt: { gte: since },
            removedAt: null,
          },
        })
      : Promise.resolve(0),
    opsDb.enquiry.count({
      where: {
        createdAt: { gte: since },
        id: { notIn: enquiryIds },
        title: { contains: TEST_MARKER, mode: 'insensitive' },
      },
    }),
    opsDb.$queryRaw<Array<{ n: bigint }>>`
      SELECT count(*) AS n FROM ops.intake_event_inbox WHERE "consumedAt" IS NULL`,
  ])
  const checks = intakeTestChecks({
    enquiriesOrLeads: records.size,
    acknowledgements: acks.length,
    acknowledgementHasProviderId: acks.every((a) => !!a.providerMessageId),
    alertLinked: links > 0 ? true : null,
    alertDuplicated: dupes > 0,
    sweepEmpty: Number(waiting[0]?.n ?? 0) === 0,
  })
  const passed = checks.every((c) => c.ok)
  const enquiryId = enquiryIds[0] ?? null
  if (passed) {
    await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'user', id: actor.id })
      const step = await tx.checklistItem.findUnique({
        where: { checklist_key: { checklist: 'cutover', key: 'intake_switch' } },
      })
      if (step && step.status !== 'done')
        await writeTracked(
          tx,
          {
            actor: { kind: 'user', id: actor.id },
            subjectType: 'settings',
            subjectId: cutoverSubjectId('intake_switch'),
            changes: [
              {
                field: 'cutover.intake_switch.status',
                before: step.status,
                after: 'done',
                kind: 'status',
              },
            ],
            note: 'Cutover step 4 done: the test submission round-tripped',
          },
          (t) =>
            t.checklistItem.update({
              where: { id: step.id },
              data: {
                status: 'done',
                startedAt: step.startedAt ?? now,
                doneById: actor.id,
                doneAt: now,
                evidence: {
                  note: `Test received ${now.toISOString()}: ${checks.map((c) => c.label).join('; ')}.`,
                  ...(enquiryId
                    ? { links: [{ label: 'Test enquiry', href: `/enquiries/${enquiryId}` }] }
                    : {}),
                } as Prisma.InputJsonValue,
              },
            })
        )
      for (const id of enquiryIds) {
        const e = await tx.enquiry.findUniqueOrThrow({ where: { id }, select: { stage: true } })
        if (e.stage === 'closed') continue
        try {
          await changeEnquiryStage(tx, {
            enquiryId: id,
            to: 'closed',
            actor: { kind: 'user', id: actor.id },
            note: 'Cutover test',
            data: { closedReason: 'other', closedAt: now },
          })
        } catch (err) {
          // A test enquiry the state machine will not close stays open; the step is still done.
          console.warn('[intake] cutover test enquiry not closed', err)
        }
      }
    })
  }
  return { state: 'checked', passed, checks, enquiryId }
}
