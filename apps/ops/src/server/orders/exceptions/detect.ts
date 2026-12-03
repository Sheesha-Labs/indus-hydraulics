import 'server-only'
import { addWorkingDays, dateKey } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { requestAction } from '../../assistant/request'
import { holidaysFor } from '../../mail-send/slot'
import { getSettings } from '../../settings/get'
import { openSupplierIssue } from './supplier-issue'

/**
 * ops.exceptions.detect (S28): what opens order exceptions without a person.
 *   claims      a delivery accepted with remarks: each damage or shortage remark not claimed yet asks claim_draft
 *               (Draft and ask), sourceVersion `<orderLineId>:<kind>` (the request is idempotent on it)
 *   silent      a supplier PO past its ready date by exceptions.supplierSilentWorkingDays, with three chases unanswered
 *               since the last reply, and no live supplier issue: opens one (trigger silent)
 * Holds on inspection and invoice mismatches open their exceptions where they happen (boards 42 and 200).
 */
type Remark = { orderLineId: string; kind: 'damage' | 'shortage' | 'other' }

export async function detectExceptions(
  now = new Date()
): Promise<{ claims: number; silent: number }> {
  let claims = 0
  const since = new Date(now.getTime() - 30 * 86_400_000)
  const shipments = await opsDb.shipment.findMany({
    where: { deliveryCondition: 'accepted_with_remarks', deliveredAt: { gte: since } },
    take: 200,
    select: {
      id: true,
      deliveryRemarks: true,
      order: { select: { enquiryId: true } },
      claims: { select: { orderLineId: true } },
    },
  })
  for (const s of shipments)
    for (const r of (s.deliveryRemarks ?? []) as unknown as Remark[]) {
      if (r.kind === 'other' || s.claims.some((c) => c.orderLineId === r.orderLineId)) continue
      await requestAction({
        actionKey: 'claim_draft',
        subjectType: 'shipment',
        subjectId: s.id,
        enquiryId: s.order.enquiryId,
        trigger: 'system',
        origin: 'live',
        sourceVersion: `${r.orderLineId}:${r.kind}`,
      })
      claims += 1
    }

  let silent = 0
  const [[exceptions, weekends], holidays] = await Promise.all([
    getSettings(['exceptions', 'calendar.country_weekends'] as const),
    holidaysFor(['AE'], since),
  ])
  const pos = await opsDb.supplierPo.findMany({
    where: {
      status: { in: ['acknowledged', 'in_production'] },
      readyDateCurrent: { lt: now },
    },
    take: 200,
    select: {
      id: true,
      readyDateCurrent: true,
      lines: { where: { cancelledAt: null }, select: { orderLineId: true } },
      chaseEvents: { orderBy: { at: 'desc' }, take: 20, select: { kind: true } },
    },
  })
  const today = dateKey({
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  })
  for (const p of pos) {
    const ready = p.readyDateCurrent!
    const due = addWorkingDays(
      { year: ready.getUTCFullYear(), month: ready.getUTCMonth() + 1, day: ready.getUTCDate() },
      exceptions.supplierSilentWorkingDays,
      'AE',
      holidays,
      weekends
    )
    if (dateKey(due) > today) continue
    let unanswered = 0
    for (const e of p.chaseEvents) {
      if (e.kind === 'status_reply' || e.kind === 'new_ready_date') break
      if (e.kind === 'chase_sent') unanswered += 1
    }
    if (unanswered < 3 || !p.lines.length) continue
    const live = await opsDb.orderException.count({
      where: { kind: 'supplier_issue', subjectId: p.id, status: { in: ['open', 'decided'] } },
    })
    if (live) continue
    await openSupplierIssue(
      { kind: 'system' },
      {
        supplierPoId: p.id,
        orderLineIds: p.lines.map((l) => l.orderLineId),
        trigger: 'silent',
        quote: `No reply since the ready date (${ready.toISOString().slice(0, 10)}), ${unanswered} chasers.`,
      }
    )
    silent += 1
  }
  return { claims, silent }
}
