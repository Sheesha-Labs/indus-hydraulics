import 'server-only'
import { opsDb } from '@indus/ops-db'
import { registerClock } from './registry'

/**
 * The freight-reply clock (S25-T03; one of ops.clocks.tick's clocks): a forwarder asked to quote who has not answered
 * by the reply-by date (freight.requestReplyWorkingDays after the request) is marked no reply, and the Helper gets
 * one Today task to ask another forwarder or call. Once: the status leaves `sent`.
 */
registerClock<{ id: string; orderId: string; forwarderId: string; replyBy: Date | null }>({
  key: 'freight.request_reply',
  async due(now, limit) {
    return opsDb.freightRequest.findMany({
      where: {
        status: 'sent',
        replyBy: { lt: new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`) },
      },
      orderBy: { replyBy: 'asc' },
      take: limit,
      select: { id: true, orderId: true, forwarderId: true, replyBy: true },
    })
  },
  async fire(r) {
    const [o, f, helper] = await Promise.all([
      opsDb.order.findUnique({ where: { id: r.orderId }, select: { ref: true, enquiryId: true } }),
      opsDb.company.findUnique({ where: { id: r.forwarderId }, select: { name: true } }),
      opsDb.user.findMany({
        where: { status: 'active', role: { in: ['helper', 'owner'] } },
        orderBy: { createdAt: 'asc' },
        select: { id: true, role: true },
      }),
    ])
    if (!o) return 'gone'
    await opsDb.$transaction(async (tx) => {
      const { count } = await tx.freightRequest.updateMany({
        where: { id: r.id, status: 'sent' },
        data: { status: 'no_reply' },
      })
      if (!count) return
      await tx.task.create({
        data: {
          title: `No freight quote from ${(f?.name ?? 'the forwarder').split(/\s+/)[0]} for ${o.ref}`,
          kind: 'general',
          source: 'assistant',
          dueAt: new Date(),
          assigneeId: (helper.find((u) => u.role === 'helper') ?? helper[0])?.id ?? null,
          enquiryId: o.enquiryId,
          subjectType: 'order',
          subjectId: r.orderId,
          notes: `Reply was due ${r.replyBy?.toISOString().slice(0, 10) ?? ''}. Call, or ask another forwarder from the Freight tab.`,
        },
      })
    })
    return 'no reply'
  },
})
