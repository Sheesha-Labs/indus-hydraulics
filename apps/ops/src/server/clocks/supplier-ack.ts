import 'server-only'
import { addWorkingDays } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { ackCalendarFor } from '../orders/supplier-po-flow'
import { registerClock } from './registry'

/**
 * The supplier-acknowledgement clock (S24-T04; one of ops.clocks.tick's clocks): a PO just sent gets its
 * acknowledgement date (N working days on the supplier's calendar); a PO still not acknowledged by then raises one
 * follow-up task for a person (the production chaser itself is S25's #29).
 */
const day = (d: Date) => ({
  year: d.getUTCFullYear(),
  month: d.getUTCMonth() + 1,
  day: d.getUTCDate(),
})

registerClock<{
  id: string
  number: string | null
  sentAt: Date | null
  ackRequestedBy: Date | null
  orderId: string
}>({
  key: 'supplier_po.ack',
  due: (now, limit) =>
    opsDb.supplierPo.findMany({
      where: {
        status: 'sent',
        acknowledgedAt: null,
        OR: [
          { ackRequestedBy: null },
          { ackRequestedBy: { lt: new Date(now.toISOString().slice(0, 10)) } },
        ],
      },
      orderBy: { sentAt: 'asc' },
      take: limit,
      select: { id: true, number: true, sentAt: true, ackRequestedBy: true, orderId: true },
    }),
  async fire(po) {
    if (!po.ackRequestedBy) {
      if (!po.sentAt) return 'not sent'
      const c = await ackCalendarFor(po.id)
      const due = addWorkingDays(day(po.sentAt), c.workingDays, c.country, c.holidays, c.weekends)
      await opsDb.supplierPo.updateMany({
        where: { id: po.id, ackRequestedBy: null },
        data: { ackRequestedBy: new Date(Date.UTC(due.year, due.month - 1, due.day)) },
      })
      return 'dated'
    }
    const title = `Chase the acknowledgement of ${po.number ?? 'the PO'}`
    const exists = await opsDb.task.count({
      where: { subjectType: 'supplier_po', subjectId: po.id, title, status: 'open' },
    })
    if (exists) return 'already raised'
    const o = await opsDb.order.findUniqueOrThrow({
      where: { id: po.orderId },
      select: { enquiryId: true },
    })
    await opsDb.task.create({
      data: {
        title,
        kind: 'general',
        source: 'assistant',
        dueAt: new Date(),
        enquiryId: o.enquiryId,
        subjectType: 'supplier_po',
        subjectId: po.id,
        notes: `No acknowledgement by ${po.ackRequestedBy.toISOString().slice(0, 10)}.`,
      },
    })
    return 'task raised'
  },
})
