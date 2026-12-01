import 'server-only'
import { localTimeLabel, tzForCountry } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { emitEventOrThrow } from '../../inngest/emit'
import { registerClock } from './registry'

/**
 * The reply-by clock (S14-T01; one of ops.clocks.tick's clocks, never a second cron): a recipient whose next
 * chaser time has come asks ops.chase.schedule to re-plan its RFQ now rather than at the next 09:00 run, so a
 * supplier in another zone is chased in their own morning. describeUpcoming feeds the Assistant panel's "Doing
 * now" ("Mon 09:00 Osaka = 04:00 Dubai · Chaser 2 to …"); nextExpected the empty Review's "Next expected".
 */
registerClock<{ id: string; rfqId: string; nextChaseAt: Date | null }>({
  key: 'rfq.reply_by',
  due: (now, limit) =>
    opsDb.supplierRfqRecipient.findMany({
      where: {
        removedAt: null,
        escalatedAt: null,
        nextChaseAt: { lte: now },
        status: { in: ['sent', 'opened', 'auto_reply', 'no_reply', 'partial_quote'] },
        rfq: { status: 'sent' },
      },
      orderBy: { nextChaseAt: 'asc' },
      take: limit,
      select: { id: true, rfqId: true, nextChaseAt: true },
    }),
  async fire(r) {
    // Clear the time first: the re-plan sets the next one, and a failed request is not repeated every 15 minutes.
    const moved = await opsDb.supplierRfqRecipient.updateMany({
      where: { id: r.id, nextChaseAt: r.nextChaseAt },
      data: { nextChaseAt: null },
    })
    if (!moved.count) return 'moved'
    await emitEventOrThrow({
      name: 'ops/rfq.recipient.changed',
      id: `reply-by:${r.rfqId}:${r.nextChaseAt?.getTime() ?? 0}`,
      data: { rfqId: r.rfqId },
    })
    return 're-plan requested'
  },
  async describeUpcoming(record) {
    if (record.subjectType !== 'enquiry' && record.subjectType !== 'supplier_rfq') return []
    const rows = await opsDb.supplierRfqRecipient.findMany({
      where: {
        nextChaseAt: { not: null },
        escalatedAt: null,
        rfq:
          record.subjectType === 'enquiry'
            ? { enquiryId: record.subjectId }
            : { id: record.subjectId },
      },
      orderBy: { nextChaseAt: 'asc' },
      take: 3,
      select: {
        id: true,
        nextChaseAt: true,
        chasersSent: true,
        supplierTimezone: true,
        supplier: { select: { name: true, country: true } },
      },
    })
    return rows.map((r) => ({
      key: `chaser:${r.id}`,
      at: r.nextChaseAt!,
      text: `${localTimeLabel(r.nextChaseAt!, r.supplierTimezone ?? tzForCountry(r.supplier.country))} · Chaser ${r.chasersSent + 1} to ${r.supplier.name}`,
    }))
  },
  async nextExpected(now) {
    const r = await opsDb.supplierRfqRecipient.findFirst({
      where: { nextChaseAt: { gt: now }, escalatedAt: null },
      orderBy: { nextChaseAt: 'asc' },
      select: { id: true, nextChaseAt: true, supplier: { select: { name: true } } },
    })
    return r?.nextChaseAt
      ? { key: `chaser:${r.id}`, at: r.nextChaseAt, text: `Chaser to ${r.supplier.name}` }
      : null
  },
})
