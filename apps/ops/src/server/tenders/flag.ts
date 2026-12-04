import 'server-only'
import { instantAt, localDateKey, wallTime } from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { z } from 'zod'
import type { AuditEntry } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'
import { recomputePlanIn, type RecomputeResult } from './plan'

/**
 * Flag an enquiry as a tender and change its dates (S32-T01, board 172). A tender is the enquiry's 1:1 `tender`
 * row; flagging sets `enquiry.isTender`, so the header switches to the tender kind and the tender sections come
 * first (C9). The plan is computed in the same transaction. Unflagging is the Owner's, only while the tender
 * is still being prepared and nothing was submitted.
 */
type Tx = Prisma.TransactionClient
type Actor = { id: string; role: 'owner' | 'helper' }

/**
 * The form sends wall times in the buyer's zone ("2025-11-20T12:00", or a date alone); they become instants
 * here, with the zone the form names, so a Riyadh closing is stored as Riyadh's noon whatever the server's zone.
 */
const WALL = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/
const wall = z.string().trim().regex(WALL, 'Give a date (and time)')
const optionalWall = z
  .union([z.literal(''), wall])
  .nullish()
  .transform((v) => v || null)

export function wallToInstant(v: string, tz: string, defaultHour = 0): Date {
  const m = WALL.exec(v)
  if (!m) throw new SafeError('Give a date (and time)')
  const [, y, mo, d, h, mi] = m
  return instantAt(
    { year: Number(y), month: Number(mo), day: Number(d) },
    h ? Number(h) : defaultHour,
    mi ? Number(mi) : 0,
    tz
  )
}

/** An instant as the form shows it in the buyer's zone. */
export function instantToWall(d: Date | null, tz: string, withTime = true): string {
  if (!d) return ''
  const w = wallTime(d, tz)
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = `${w.year}-${pad(w.month)}-${pad(w.day)}`
  return withTime ? `${day}T${pad(w.hour)}:${pad(w.minute)}` : day
}

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export const tenderFields = z
  .strictObject({
    tenderRef: z.string().trim().min(2, 'Give the tender reference').max(80),
    buyerCompanyId: z.uuid().nullish(),
    submissionMethod: z.enum(['portal', 'email', 'hand_delivery']),
    portalUrl: z
      .union([z.literal(''), z.url('Give the portal address as a link')])
      .nullish()
      .transform((v) => v || null),
    issuedAt: optionalWall,
    tqDeadline: optionalWall,
    siteVisitAt: optionalWall,
    clarificationsCloseAt: optionalWall,
    closingAt: wall,
    buyerTimezone: z
      .string()
      .trim()
      .min(3)
      .max(64)
      .default('Asia/Dubai')
      .refine(validZone, 'That time zone is not one we know'),
    bidValidityDays: z.coerce.number().int().min(1).max(730).nullish(),
    bidBondRequired: z.boolean().default(false),
    awardExpectedAt: optionalWall,
    portalRegistrationRequired: z.boolean().default(false),
  })
  .transform((f) => {
    const at = (v: string | null, hour = 0) => (v ? wallToInstant(v, f.buyerTimezone, hour) : null)
    return {
      ...f,
      issuedAt: at(f.issuedAt, 9),
      tqDeadline: at(f.tqDeadline, 12),
      siteVisitAt: at(f.siteVisitAt, 9),
      clarificationsCloseAt: at(f.clarificationsCloseAt, 12),
      closingAt: wallToInstant(f.closingAt, f.buyerTimezone, 12),
      awardExpectedAt: at(f.awardExpectedAt, 12),
    }
  })
export type TenderFields = z.infer<typeof tenderFields>

function fieldsData(f: TenderFields) {
  return {
    tenderRef: f.tenderRef,
    submissionMethod: f.submissionMethod as $Enums.SubmissionMethod,
    portalUrl: f.portalUrl ?? null,
    issuedAt: f.issuedAt,
    tqDeadline: f.tqDeadline,
    siteVisitAt: f.siteVisitAt,
    clarificationsCloseAt: f.clarificationsCloseAt,
    closingAt: f.closingAt,
    closingTimezone: f.buyerTimezone,
    buyerTimezone: f.buyerTimezone,
    bidValidityDays: f.bidValidityDays ?? null,
    bidValidUntil: f.bidValidityDays
      ? new Date(
          `${localDateKey(new Date(f.closingAt.getTime() + f.bidValidityDays * 86_400_000), f.buyerTimezone)}T00:00:00Z`
        )
      : null,
    bidBondRequired: f.bidBondRequired,
    awardExpectedAt: f.awardExpectedAt
      ? new Date(`${localDateKey(f.awardExpectedAt, f.buyerTimezone)}T00:00:00Z`)
      : null,
    portalRegistrationRequired: f.portalRegistrationRequired,
  }
}

export interface FlagResult {
  tenderId: string
  plan: RecomputeResult
  audit: AuditEntry[]
}

export async function flagTender(
  tx: Tx,
  enquiryId: string,
  f: TenderFields,
  actor: Actor,
  opts: { now: Date; paused: boolean }
): Promise<FlagResult> {
  const e = await tx.enquiry.findUnique({
    where: { id: enquiryId },
    select: {
      id: true,
      ref: true,
      isTender: true,
      clientId: true,
      stage: true,
      tender: { select: { id: true } },
    },
  })
  if (!e) throw new SafeError('That enquiry is not here.')
  if (e.isTender || e.tender) throw new SafeError('This enquiry is a tender already.')
  if (['won', 'lost', 'regretted', 'closed'].includes(e.stage))
    throw new SafeError('An ended enquiry cannot become a tender.')
  const buyerId = f.buyerCompanyId ?? e.clientId
  const buyer = buyerId
    ? await tx.company.findUnique({ where: { id: buyerId }, select: { id: true, name: true } })
    : null
  if (f.buyerCompanyId && !buyer) throw new SafeError('That buyer is not in the directory.')
  const t = await tx.tender.create({
    data: {
      enquiryId,
      buyerCompanyId: buyer?.id ?? null,
      buyerName: buyer?.name ?? null,
      ...fieldsData(f),
    },
    select: { id: true },
  })
  await tx.enquiry.update({ where: { id: enquiryId }, data: { isTender: true } })
  const plan = await recomputePlanIn(tx, t.id, 'The enquiry was marked as a tender.', opts)
  if (!plan) throw new Error('tender vanished inside its own transaction')
  return {
    tenderId: t.id,
    plan,
    audit: [
      {
        subjectType: 'enquiry',
        subjectId: enquiryId,
        enquiryId,
        kind: 'status',
        field: 'isTender',
        before: false,
        after: true,
        note: `Marked as tender ${f.tenderRef} by ${actor.role === 'owner' ? 'the Owner' : 'the Helper'}`,
      },
    ],
  }
}

export async function unflagTender(tx: Tx, enquiryId: string, actor: Actor): Promise<AuditEntry[]> {
  if (actor.role !== 'owner')
    throw new SafeError('Only the Owner turns a tender back into an enquiry.')
  const t = await tx.tender.findUnique({
    where: { enquiryId },
    select: { id: true, tenderRef: true, status: true, submittedAt: true },
  })
  if (!t) throw new SafeError('This enquiry is not a tender.')
  if (t.status !== 'preparing' || t.submittedAt)
    throw new SafeError('A tender that was submitted stays a tender.')
  await tx.tender.delete({ where: { id: t.id } })
  await tx.enquiry.update({ where: { id: enquiryId }, data: { isTender: false } })
  return [
    {
      subjectType: 'enquiry',
      subjectId: enquiryId,
      enquiryId,
      kind: 'status',
      field: 'isTender',
      before: true,
      after: false,
      note: `Tender ${t.tenderRef} turned back into an enquiry`,
    },
  ]
}

export interface DatesResult {
  plan: RecomputeResult
  audit: AuditEntry[]
  /** One reply-by change per sent RFQ whose waiting suppliers have another reply-by (Draft and ask). */
  replyByChanges: Array<{ rfqId: string; changeId: string }>
}

const DATE_FIELDS = [
  'issuedAt',
  'tqDeadline',
  'siteVisitAt',
  'clarificationsCloseAt',
  'closingAt',
  'awardExpectedAt',
] as const

/** Edit the tender form with an optimistic version; recompute; propose reply-by changes when reply-by moved. */
export async function updateTenderDates(
  tx: Tx,
  tenderId: string,
  f: TenderFields,
  version: number,
  opts: { now: Date; paused: boolean; reason?: string }
): Promise<DatesResult> {
  const before = await tx.tender.findUnique({
    where: { id: tenderId },
    select: {
      id: true,
      enquiryId: true,
      version: true,
      status: true,
      issuedAt: true,
      tqDeadline: true,
      siteVisitAt: true,
      clarificationsCloseAt: true,
      closingAt: true,
      awardExpectedAt: true,
      planSteps: { where: { key: 'supplier_reply_by' }, select: { plannedAt: true } },
    },
  })
  if (!before) throw new SafeError('That tender is not here.')
  if (before.version !== version)
    throw new SafeError('Someone changed this tender since you opened it. Reload and try again.')
  if (before.status !== 'preparing')
    throw new SafeError('The dates of a submitted tender stay as they were.')
  const data = fieldsData(f)
  if (f.buyerCompanyId !== undefined) {
    const buyer = f.buyerCompanyId
      ? await tx.company.findUnique({ where: { id: f.buyerCompanyId }, select: { name: true } })
      : null
    Object.assign(data, {
      buyerCompanyId: f.buyerCompanyId ?? null,
      buyerName: buyer?.name ?? null,
    })
  }
  await tx.tender.update({ where: { id: tenderId }, data: { ...data, version: { increment: 1 } } })
  const plan = await recomputePlanIn(tx, tenderId, opts.reason ?? 'The tender dates changed.', opts)
  if (!plan) throw new Error('tender vanished inside its own transaction')
  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null
  const after: Record<(typeof DATE_FIELDS)[number], Date | null> = {
    issuedAt: data.issuedAt,
    tqDeadline: data.tqDeadline,
    siteVisitAt: data.siteVisitAt,
    clarificationsCloseAt: data.clarificationsCloseAt,
    closingAt: data.closingAt,
    awardExpectedAt: data.awardExpectedAt,
  }
  const audit: AuditEntry[] = DATE_FIELDS.filter((k) => iso(before[k]) !== iso(after[k])).map(
    (k): AuditEntry => ({
      subjectType: 'enquiry',
      subjectId: before.enquiryId,
      enquiryId: before.enquiryId,
      kind: 'terms',
      field: `tender.${k}`,
      ...(iso(before[k]) ? { before: iso(before[k])! } : {}),
      ...(iso(after[k]) ? { after: iso(after[k])! } : {}),
    })
  )
  const oldReply = before.planSteps[0]?.plannedAt ?? null
  const newReply = plan.steps.find((s) => s.key === 'supplier_reply_by')!.plannedAt
  const replyByChanges =
    oldReply && localDateKey(oldReply, f.buyerTimezone) !== localDateKey(newReply, f.buyerTimezone)
      ? await proposeReplyBy(
          tx,
          before.enquiryId,
          tenderId,
          localDateKey(newReply, f.buyerTimezone)
        )
      : []
  return { plan, audit, replyByChanges }
}

/**
 * One `deadline_change` per sent RFQ whose waiting suppliers have another reply-by; the job drafts the emails
 * (purchase@, in each supplier's thread) and asks rfq_change_followup (Draft and ask). Nothing is sent here.
 */
async function proposeReplyBy(
  tx: Tx,
  enquiryId: string,
  tenderId: string,
  afterKey: string
): Promise<Array<{ rfqId: string; changeId: string }>> {
  const rfqs = await tx.supplierRfq.findMany({
    where: { enquiryId, status: 'sent' },
    select: {
      id: true,
      replyBy: true,
      recipients: {
        where: {
          removedAt: null,
          status: { in: ['sent', 'opened', 'auto_reply', 'replied_question', 'no_reply'] },
        },
        select: { id: true, replyBy: true },
      },
    },
  })
  const out: Array<{ rfqId: string; changeId: string }> = []
  for (const r of rfqs) {
    const moving = r.recipients.filter(
      (x) => (x.replyBy ?? r.replyBy)?.toISOString().slice(0, 10) !== afterKey
    )
    if (moving.length === 0) continue
    const row = await tx.rfqChange.create({
      data: {
        rfqId: r.id,
        kind: 'deadline_change',
        details: {
          changes: [],
          affected: moving.map((x) => ({ recipientId: x.id, reason: 'Reply-by moves' })),
          deferred: [],
          untouched: [],
          replyBy: { before: r.replyBy?.toISOString().slice(0, 10) ?? null, after: afterKey },
        } as unknown as Prisma.InputJsonValue,
        causeType: 'tender',
        causeId: tenderId,
        recipientIds: moving.map((x) => x.id),
        status: 'draft',
      },
      select: { id: true },
    })
    out.push({ rfqId: r.id, changeId: row.id })
  }
  return out
}

/** What the "Mark as tender" / "Edit tender dates" dialog opens with: wall times in the buyer's zone. */
export interface TenderForm {
  mode: 'flag' | 'edit'
  version: number
  buyerName: string | null
  fields: {
    tenderRef: string
    submissionMethod: 'portal' | 'email' | 'hand_delivery'
    portalUrl: string
    issuedAt: string
    tqDeadline: string
    siteVisitAt: string
    clarificationsCloseAt: string
    closingAt: string
    buyerTimezone: string
    bidValidityDays: string
    bidBondRequired: boolean
    awardExpectedAt: string
    portalRegistrationRequired: boolean
  }
}

export async function tenderForm(ref: string): Promise<TenderForm | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      clientId: true,
      tender: {
        select: {
          version: true,
          tenderRef: true,
          buyerName: true,
          submissionMethod: true,
          portalUrl: true,
          issuedAt: true,
          tqDeadline: true,
          siteVisitAt: true,
          clarificationsCloseAt: true,
          closingAt: true,
          buyerTimezone: true,
          bidValidityDays: true,
          bidBondRequired: true,
          awardExpectedAt: true,
          portalRegistrationRequired: true,
        },
      },
    },
  })
  if (!e) return null
  const t = e.tender
  if (!t) {
    const client = e.clientId
      ? await opsDb.company.findUnique({ where: { id: e.clientId }, select: { name: true } })
      : null
    return {
      mode: 'flag',
      version: 0,
      buyerName: client?.name ?? null,
      fields: {
        tenderRef: '',
        submissionMethod: 'portal',
        portalUrl: '',
        issuedAt: '',
        tqDeadline: '',
        siteVisitAt: '',
        clarificationsCloseAt: '',
        closingAt: '',
        buyerTimezone: 'Asia/Dubai',
        bidValidityDays: '',
        bidBondRequired: false,
        awardExpectedAt: '',
        portalRegistrationRequired: false,
      },
    }
  }
  const tz = t.buyerTimezone
  return {
    mode: 'edit',
    version: t.version,
    buyerName: t.buyerName,
    fields: {
      tenderRef: t.tenderRef,
      submissionMethod: t.submissionMethod,
      portalUrl: t.portalUrl ?? '',
      issuedAt: instantToWall(t.issuedAt, tz, false),
      tqDeadline: instantToWall(t.tqDeadline, tz),
      siteVisitAt: instantToWall(t.siteVisitAt, tz),
      clarificationsCloseAt: instantToWall(t.clarificationsCloseAt, tz),
      closingAt: instantToWall(t.closingAt, tz),
      buyerTimezone: tz,
      bidValidityDays: t.bidValidityDays ? String(t.bidValidityDays) : '',
      bidBondRequired: t.bidBondRequired,
      awardExpectedAt: t.awardExpectedAt ? t.awardExpectedAt.toISOString().slice(0, 10) : '',
      portalRegistrationRequired: t.portalRegistrationRequired,
    },
  }
}
