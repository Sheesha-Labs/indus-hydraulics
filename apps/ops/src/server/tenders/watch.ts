import 'server-only'
import { PLAN_STEP_LABEL, transitionTender, type PlanStepKey } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor } from '../assistant/write-tracked'
import { raiseNotification } from '../notify/raise'
import { recomputePlan } from './plan'

/**
 * What `ops.tender.plan.watch` does for one tender (S32-T01): recompute the plan; a step late for the first
 * time raises one Needs-you notification for the enquiry's owner; a closing time that passed while the tender
 * was still being prepared marks it missed. Never emails anyone.
 */
export interface WatchOutcome {
  tenderId: string
  changed: boolean
  newlyLate: PlanStepKey[]
  missed: boolean
}

export async function watchTender(
  tenderId: string,
  now = new Date()
): Promise<WatchOutcome | null> {
  const r = await recomputePlan(tenderId, 'Hourly plan check', now)
  if (!r) return null
  const e = await opsDb.enquiry.findUnique({
    where: { id: r.enquiryId },
    select: { ref: true, ownerId: true },
  })
  const audience = e?.ownerId ? [e.ownerId] : 'owners'
  for (const key of r.newlyLate) {
    if (key === 'bid_closing') continue
    await raiseNotification({
      event: 'tender_deadline',
      severity: 'warning',
      title: `${r.tenderRef}: ${PLAN_STEP_LABEL[key]} is late`,
      body: 'The working-back plan has a late step; the closing time does not move.',
      dedupeKey: `tender-step-late:${tenderId}:${key}`,
      actionUrl: `/enquiries/${e?.ref ?? ''}/tender/timeline`,
      subjectType: 'enquiry',
      subjectId: r.enquiryId,
      enquiryId: r.enquiryId,
      audience,
      urgent: true,
    })
  }
  const missed =
    r.status === 'preparing' && now.getTime() > r.closingAt.getTime()
      ? await markMissed(tenderId, now)
      : false
  if (missed)
    await raiseNotification({
      event: 'tender_deadline',
      severity: 'critical',
      title: `${r.tenderRef} closed without a submission`,
      body: 'The tender is marked missed. Record a submission if it went in by hand.',
      dedupeKey: `tender-missed:${tenderId}`,
      actionUrl: `/enquiries/${e?.ref ?? ''}/tender/bid`,
      subjectType: 'enquiry',
      subjectId: r.enquiryId,
      enquiryId: r.enquiryId,
      audience,
    })
  return { tenderId, changed: r.changed, newlyLate: r.newlyLate, missed }
}

/** preparing → missed once the closing time has passed with nothing submitted. */
export async function markMissed(tenderId: string, now: Date): Promise<boolean> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    const t = await tx.tender.findUnique({
      where: { id: tenderId },
      select: {
        status: true,
        submittedAt: true,
        closingAt: true,
        enquiryId: true,
        tenderRef: true,
      },
    })
    if (!t || t.status !== 'preparing' || t.submittedAt) return false
    const draft = transitionTender('preparing', 'missed', {
      closingPassed: now.getTime() > t.closingAt.getTime(),
    })
    const { count } = await tx.tender.updateMany({
      where: { id: tenderId, status: 'preparing' },
      data: { status: 'missed', missedAt: now, version: { increment: 1 } },
    })
    if (count === 0) return false
    await tx.activityEvent.create({
      data: {
        actorKind: 'system',
        subjectType: 'enquiry',
        subjectId: t.enquiryId,
        enquiryId: t.enquiryId,
        kind: 'status',
        field: 'tender.status',
        before: draft.before,
        after: draft.after,
        note: `Tender ${t.tenderRef} closed without a submission`,
      },
    })
    return true
  }, TX_OPTIONS)
}

/** Tenders the hourly run looks at: being prepared, or closed within the last two days (to mark missed). */
export async function tendersToWatch(now = new Date()): Promise<string[]> {
  const rows = await opsDb.tender.findMany({
    where: { status: 'preparing', closingAt: { gte: new Date(now.getTime() - 2 * 86_400_000) } },
    orderBy: { closingAt: 'asc' },
    take: 200,
    select: { id: true },
  })
  return rows.map((r) => r.id)
}
