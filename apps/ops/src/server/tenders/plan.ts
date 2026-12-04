import 'server-only'
import { createHash } from 'node:crypto'
import {
  DEFAULT_COUNTRY_WEEKENDS,
  delaySummary,
  instantAt,
  planBackwards,
  planDatesKey,
  type DelaySummary,
  type PlanInput,
  type PlanRecipient,
  type PlanStep,
  type PlanStepKey,
  type WeekendTable,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { allocateActionRef } from '../assistant/action-number'
import { isAssistantPaused } from '../assistant/state'
import { setActor } from '../assistant/write-tracked'
import { holidaysFor } from '../mail-send/slot'
import { getSettingIn } from '../settings/get'

/**
 * The tender's working-back plan on the database (S32-T01, board 172). `recomputePlan` loads the tender, its
 * enquiry's RFQ recipients, the tender settings and the calendar, runs ops-core `planBackwards` and writes the
 * seven (or six, without a TQ deadline) plan rows. The plan is recomputed on read paths and on every date
 * change, so it works while the Assistant is paused; only the `tender_plan` log row waits for the Assistant
 * (it is written when the planned dates change and the Assistant is running).
 */
type Tx = Prisma.TransactionClient

export const TENDER_FLAGGED = 'ops/tender.flagged' as const
export const TENDER_DATES_CHANGED = 'ops/tender.dates.changed' as const
/** S32-T04: requirements were read from a tender document (it may carry an approved-make list). */
export const TENDER_REQUIREMENTS_EXTRACTED = 'ops/tender.requirements.extracted' as const

/** Recipient statuses that count as sent and waited on, answered, or no longer waited on. */
const WAITING: readonly $Enums.RecipientStatus[] = [
  'sent',
  'opened',
  'auto_reply',
  'replied_question',
  'no_reply',
]
const ANSWERED: readonly $Enums.RecipientStatus[] = ['quoted', 'partial_quote', 'regretted']
const UNSENT: readonly $Enums.RecipientStatus[] = ['draft', 'awaiting_approval', 'scheduled']

interface RecipientRow {
  id: string
  rfqId: string
  supplierId: string
  supplierName: string
  contactName: string | null
  phone: string | null
  groupLabel: string | null
  status: $Enums.RecipientStatus
  replyBy: Date | null
  repliedAt: Date | null
  updatedAt: Date
  sentAt: Date | null
  removed: boolean
}

export interface TenderPlanSettings {
  submissionLeadWorkingDays: number
  planOffsets: PlanInput['offsets']
  noChasingBeforeAward: boolean
  chaserOffsetsWorkingDays: number[]
  incompletePackRule: 'warn' | 'block'
  closingDayAlertHours: number
}

export async function tenderSettingsIn(tx: Tx): Promise<TenderPlanSettings> {
  return getSettingIn(tx, 'tenders')
}

/** A date-only reply-by counts until the end of that day in Dubai. */
const endOfDay = (d: Date) =>
  instantAt(
    { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() },
    23,
    59,
    'Asia/Dubai'
  )

export async function tenderRecipients(tx: Tx, enquiryId: string): Promise<RecipientRow[]> {
  return tx.$queryRaw<RecipientRow[]>(Prisma.sql`
    SELECT rr.id, rr."rfqId", rr."supplierId", co.name AS "supplierName", ct.name AS "contactName",
           ct.phone, g.name AS "groupLabel", rr.status,
           coalesce(rr."replyBy", r."replyBy") AS "replyBy", rr."repliedAt", rr."updatedAt", rr."sentAt",
           (rr."removedAt" IS NOT NULL) AS removed
      FROM ops.supplier_rfq_recipient rr
      JOIN ops.supplier_rfq r ON r.id = rr."rfqId"
      JOIN ops.company co ON co.id = rr."supplierId"
      LEFT JOIN ops.contact ct ON ct.id = rr."contactId"
      LEFT JOIN ops.trade_group g ON g.id = r."tradeGroupId"
     WHERE r."enquiryId" = ${enquiryId}::uuid AND r.status NOT IN ('released', 'withdrawn')
     ORDER BY co.name, rr.id`)
}

export function planRecipients(rows: readonly RecipientRow[]): PlanRecipient[] {
  return rows
    .filter((r) => !UNSENT.includes(r.status))
    .map((r) => ({
      id: r.id,
      supplierId: r.supplierId,
      supplierName: r.supplierName,
      contactName: r.contactName,
      phone: r.phone,
      groupLabel: r.groupLabel,
      replyBy: r.replyBy ? endOfDay(r.replyBy) : null,
      answeredAt: ANSWERED.includes(r.status) ? (r.repliedAt ?? r.updatedAt) : null,
      closed: r.removed || !(WAITING.includes(r.status) || ANSWERED.includes(r.status)),
    }))
}

export interface LoadedPlan {
  tender: {
    id: string
    enquiryId: string
    tenderRef: string
    status: $Enums.TenderStatus
    closingAt: Date
    buyerTimezone: string
    tqDeadline: Date | null
    submittedAt: Date | null
    planBasisHash: string | null
  }
  input: PlanInput
  steps: PlanStep[]
  delay: DelaySummary
  settings: TenderPlanSettings
  /** sha256 of the planned dates and the calendar rows they used. */
  basisHash: string
  stored: Array<{ key: string; status: $Enums.PlanStepStatus; actualAt: Date | null }>
}

/** Everything the plan needs, read through the caller's transaction (or the root client). */
export async function loadPlan(db: Tx, tenderId: string, now: Date): Promise<LoadedPlan | null> {
  const t = await db.tender.findUnique({
    where: { id: tenderId },
    select: {
      id: true,
      enquiryId: true,
      tenderRef: true,
      status: true,
      closingAt: true,
      buyerTimezone: true,
      tqDeadline: true,
      submittedAt: true,
      planBasisHash: true,
      planSteps: { select: { key: true, status: true, actualAt: true } },
      queries: { select: { status: true, postedAt: true } },
    },
  })
  if (!t) return null
  const [settings, weekendsRow, rows] = await Promise.all([
    tenderSettingsIn(db),
    db.settingsEntry.findUnique({
      where: { key: 'calendar.country_weekends' },
      select: { value: true },
    }),
    tenderRecipients(db, t.enquiryId),
  ])
  const from = new Date(Math.min(now.getTime(), t.closingAt.getTime() - 90 * 86_400_000))
  const holidays = await holidaysFor(
    ['AE'],
    from,
    Math.ceil((t.closingAt.getTime() - from.getTime()) / 86_400_000) + 30,
    db
  )
  const weekends = (weekendsRow?.value as WeekendTable | undefined) ?? DEFAULT_COUNTRY_WEEKENDS
  const recipients = planRecipients(rows)
  const stored = new Map(t.planSteps.map((s) => [s.key, s]))
  const sent = rows.filter((r) => r.sentAt && !UNSENT.includes(r.status))
  const unsent = rows.some((r) => UNSENT.includes(r.status) && !r.removed)
  const posted = t.queries.filter((q) => q.postedAt)
  const actuals: Partial<Record<PlanStepKey, Date | null>> = {
    supplier_rfqs_out:
      sent.length && !unsent ? new Date(Math.max(...sent.map((r) => r.sentAt!.getTime()))) : null,
    tqs_raised:
      posted.length && !t.queries.some((q) => q.status === 'draft')
        ? new Date(Math.max(...posted.map((q) => q.postedAt!.getTime())))
        : null,
    // A person marks these two done on the plan (markPlanStepDone).
    compare_and_price: stored.get('compare_and_price')?.actualAt ?? null,
    internal_review: stored.get('internal_review')?.actualAt ?? null,
    submission: t.submittedAt,
  }
  const input: PlanInput = {
    closingAt: t.closingAt,
    buyerTimezone: t.buyerTimezone,
    tqDeadline: t.tqDeadline,
    submissionLeadWorkingDays: settings.submissionLeadWorkingDays,
    offsets: settings.planOffsets,
    calendar: { country: 'AE', holidays, weekends },
    actuals,
    recipients,
    now,
  }
  const steps = planBackwards(input)
  const basisHash = createHash('sha256')
    .update(planDatesKey(steps))
    .update(JSON.stringify(holidays.map((h) => `${h.date}:${h.kind}`)))
    .update(JSON.stringify(weekends.byCountry['AE'] ?? weekends.default))
    .digest('hex')
  return {
    tender: {
      id: t.id,
      enquiryId: t.enquiryId,
      tenderRef: t.tenderRef,
      status: t.status,
      closingAt: t.closingAt,
      buyerTimezone: t.buyerTimezone,
      tqDeadline: t.tqDeadline,
      submittedAt: t.submittedAt,
      planBasisHash: t.planBasisHash,
    },
    input,
    steps,
    delay: delaySummary(steps, input),
    settings,
    basisHash,
    stored: t.planSteps,
  }
}

export interface RecomputeResult {
  steps: PlanStep[]
  /** The planned dates (or the calendar under them) changed since the last computation. */
  changed: boolean
  /** Steps that turned late with this computation. */
  newlyLate: PlanStepKey[]
  tenderId: string
  enquiryId: string
  tenderRef: string
  status: $Enums.TenderStatus
  closingAt: Date
}

/**
 * Upsert the plan rows inside `tx`. A tender that is no longer preparing keeps its plan frozen (its rows are
 * left as they were); `paused` (read before the transaction) holds back the tender_plan log row.
 */
export async function recomputePlanIn(
  tx: Tx,
  tenderId: string,
  reason: string,
  opts: { now: Date; paused: boolean }
): Promise<RecomputeResult | null> {
  const p = await loadPlan(tx, tenderId, opts.now)
  if (!p) return null
  const base = {
    tenderId,
    enquiryId: p.tender.enquiryId,
    tenderRef: p.tender.tenderRef,
    status: p.tender.status,
    closingAt: p.tender.closingAt,
  }
  if (p.tender.status !== 'preparing' && p.stored.length > 0)
    return { ...base, steps: p.steps, changed: false, newlyLate: [] }
  const before = new Map(p.stored.map((s) => [s.key, s.status]))
  const newlyLate = p.steps
    .filter((s) => s.status === 'late' && before.get(s.key) !== 'late')
    .map((s) => s.key)
  for (const s of p.steps) {
    const data = {
      label: s.label,
      plannedAt: s.plannedAt,
      actualAt: s.actualAt,
      status: s.status,
      position: s.position,
      lateCount: s.lateCount,
      lateWorkingDays: s.lateWorkingDays,
      slackWorkingDays: s.slackWorkingDays === null ? null : new Prisma.Decimal(s.slackWorkingDays),
    }
    await tx.tenderPlanStep.upsert({
      where: { tenderId_key: { tenderId, key: s.key } },
      create: { tenderId, key: s.key, ...data },
      update: data,
    })
  }
  // A TQ deadline cleared: its step goes.
  await tx.tenderPlanStep.deleteMany({
    where: { tenderId, key: { notIn: p.steps.map((s) => s.key) } },
  })
  const changed = p.tender.planBasisHash !== p.basisHash
  await tx.tender.update({
    where: { id: tenderId },
    data: { planComputedAt: opts.now, planBasisHash: p.basisHash },
  })
  if (changed && !opts.paused) await logPlanAction(tx, p, reason, opts.now)
  return { ...base, steps: p.steps, changed, newlyLate }
}

/** The tender_plan log row (Do quietly): what was planned and why, explainable in the log. */
async function logPlanAction(tx: Tx, p: LoadedPlan, reason: string, now: Date): Promise<void> {
  const ref = await allocateActionRef(tx, now)
  const submission = p.steps.find((s) => s.key === 'submission')!
  await tx.assistantAction.create({
    data: {
      ref,
      actionKey: 'tender_plan',
      levelAtTime: 'do_quietly',
      guardrails: [],
      enquiryId: p.tender.enquiryId,
      subjectType: 'enquiry',
      subjectId: p.tender.enquiryId,
      headline: `Tender plan worked back from closing for ${p.tender.tenderRef}`,
      reasons: [
        { text: reason },
        {
          text: `Submission planned ${p.settings.submissionLeadWorkingDays} working day${p.settings.submissionLeadWorkingDays === 1 ? '' : 's'} before closing.`,
        },
      ] as unknown as Prisma.InputJsonValue,
      checks: [
        { label: 'Dates from the working-day calendar', status: 'pass' },
      ] as unknown as Prisma.InputJsonValue,
      confidence: 'sure',
      inputs: {
        closingAt: p.tender.closingAt.toISOString(),
        submissionAt: submission.plannedAt.toISOString(),
        steps: p.steps.map((s) => ({ key: s.key, plannedAt: s.plannedAt.toISOString() })),
      } as unknown as Prisma.InputJsonValue,
      state: 'done',
      doneAt: now,
      origin: 'live',
      surface: 'hint',
      levelReasons: ['Plan maths: Do quietly'] as unknown as Prisma.InputJsonValue,
      idempotencyKey: `tender_plan:enquiry:${p.tender.enquiryId}:${p.basisHash.slice(0, 16)}`,
    },
  })
}

/** Recompute in its own transaction (the job and the read paths). */
export async function recomputePlan(
  tenderId: string,
  reason: string,
  now = new Date()
): Promise<RecomputeResult | null> {
  const paused = await isAssistantPaused()
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'assistant' })
    return recomputePlanIn(tx, tenderId, reason, { now, paused })
  }, TX_OPTIONS)
}

/** Mark compare and price or internal review done (or not) on the plan; the rest are read from the records. */
export async function markPlanStepDone(
  tx: Tx,
  tenderId: string,
  key: 'compare_and_price' | 'internal_review',
  done: boolean,
  now: Date
): Promise<void> {
  const step = await tx.tenderPlanStep.findUnique({
    where: { tenderId_key: { tenderId, key } },
    select: { id: true },
  })
  if (!step) throw new SafeError('That plan step is not here.')
  await tx.tenderPlanStep.update({
    where: { id: step.id },
    data: { actualAt: done ? now : null },
  })
}
