import 'server-only'
import {
  cadenceStepsSchema,
  dueTouches,
  localDateKey,
  planTouches,
  resolveCadence,
  type CadenceRef,
  type CalendarDate,
  type PlannedTouch,
  type WeekendTable,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { holidaysFor } from '../mail-send/slot'
import { getSetting } from '../settings/get'

/**
 * Follow-up scheduling (S22-T01, assistant-actions rows 21–22). Which sent quotations are kept warm, on which
 * cadence, and what is due today. Only Operations' own quotations (origin ops) that are sent, viewed or
 * evaluating, whose enquiry is still open (not won, lost, regretted or closed) and that are not paused; imported
 * and legacy quotations never get touches. The tick turns each due touch into an action request with the
 * sourceVersion `<anchor>:<step>`, so a second run the same day returns the same action.
 */
export const FOLLOW_UP_STATUSES = ['sent', 'viewed', 'evaluating'] as const
const ENDED_STAGES = ['won', 'lost', 'regretted', 'closed']
const TZ = 'Asia/Dubai'

export const FOLLOW_UP_ACTION: Record<'reminder_to_user' | 'email_to_client', string> = {
  reminder_to_user: 'follow_up_reminders',
  email_to_client: 'follow_up_emails',
}

const toDay = (key: string): CalendarDate => {
  const [year, month, day] = key.split('-').map(Number) as [number, number, number]
  return { year, month, day }
}
const dayOf = (d: Date | null | undefined): CalendarDate | null =>
  d ? toDay(localDateKey(d, TZ)) : null
/** A @db.Date column: its UTC date is the calendar day. */
const dateCol = (d: Date | null | undefined): CalendarDate | null =>
  d ? toDay(d.toISOString().slice(0, 10)) : null

export async function loadCadences(
  db: Pick<Prisma.TransactionClient, 'followUpCadence'> = opsDb
): Promise<CadenceRef[]> {
  const rows = await db.followUpCadence.findMany({ select: { name: true, steps: true } })
  const out: CadenceRef[] = []
  for (const r of rows) {
    const parsed = cadenceStepsSchema.safeParse(r.steps)
    if (parsed.success) out.push({ name: r.name, steps: parsed.data })
  }
  return out
}

export type QuotationPlan = {
  quotationId: string
  enquiryId: string
  cadence: string | null
  touches: PlannedTouch[]
}

/** The plan for every quotation that may be followed up (or the given ones). Three reads. */
export async function followUpPlans(
  now = new Date(),
  only?: readonly string[]
): Promise<QuotationPlan[]> {
  const [quotations, cadences, weekends, noChasing] = await Promise.all([
    opsDb.quotation.findMany({
      where: {
        status: { in: [...FOLLOW_UP_STATUSES] },
        origin: 'ops',
        sentAt: { not: null },
        supersededBy: null,
        enquiry: { stage: { notIn: ENDED_STAGES as never } },
        ...(only ? { id: { in: [...only] } } : {}),
      },
      select: {
        id: true,
        sentAt: true,
        remindersPausedUntil: true,
        enquiryId: true,
        clientId: true,
        enquiry: { select: { isTender: true, tender: { select: { awardExpectedAt: true } } } },
        client: {
          select: {
            clientProfile: { select: { followUpCadence: { select: { name: true, steps: true } } } },
          },
        },
        followUps: { orderBy: { at: 'desc' }, take: 1, select: { at: true } },
      },
      take: 500,
    }),
    loadCadences(),
    getSetting('calendar.country_weekends') as Promise<WeekendTable>,
    // S32-T07 (P16): a tender's follow-ups wait for the award date unless the Owner turned that off.
    getSetting('tenders')
      .then((t) => t.noChasingBeforeAward)
      .catch(() => true),
  ])
  if (!quotations.length) return []
  const clientIds = [...new Set(quotations.map((q) => q.clientId).filter((x): x is string => !!x))]
  const [holidays, won] = await Promise.all([
    holidaysFor(['AE'], now),
    clientIds.length
      ? opsDb.order.groupBy({
          by: ['clientId'],
          where: { clientId: { in: clientIds } },
          _count: { _all: true },
        })
      : Promise.resolve([] as Array<{ clientId: string; _count: { _all: number } }>),
  ])
  const wonBy = new Map(won.map((w) => [w.clientId, w._count._all]))
  const calendar = { country: 'AE', holidays, weekends }
  return quotations.map((q) => {
    const own = q.client?.clientProfile?.followUpCadence
    const ownParsed = own ? cadenceStepsSchema.safeParse(own.steps) : null
    const cadence = resolveCadence({
      isTender: q.enquiry.isTender && noChasing,
      clientCadence: own && ownParsed?.success ? { name: own.name, steps: ownParsed.data } : null,
      wonOrders: q.clientId ? (wonBy.get(q.clientId) ?? 0) : 0,
      cadences,
    })
    const touches = cadence
      ? planTouches({
          cadence,
          sentOn: dayOf(q.sentAt)!,
          lastTouchOn: dayOf(q.followUps[0]?.at),
          awardOn: dateCol(q.enquiry.tender?.awardExpectedAt),
          pausedUntil: dateCol(q.remindersPausedUntil),
          ended: false,
          calendar,
        })
      : []
    return { quotationId: q.id, enquiryId: q.enquiryId, cadence: cadence?.name ?? null, touches }
  })
}

/** What is due today across all plans: one entry per (quotation, anchor, step). */
export function dueToday(plans: readonly QuotationPlan[], now = new Date()) {
  const today = localDateKey(now, TZ)
  return plans.flatMap((p) => dueTouches(p.touches, today).map((t) => ({ ...p, touch: t })))
}

/** The step's facts an action reads back from its sourceVersion "<anchor>:<step>". */
export function parseTouchVersion(v: string | number): { anchor: string; step: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2}):([a-z]\d*|u)$/.exec(String(v))
  return m ? { anchor: m[1]!, step: m[2]! } : null
}
