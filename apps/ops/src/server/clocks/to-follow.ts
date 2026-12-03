import 'server-only'
import { opsDb } from '@indus/ops-db'
import { requestAction } from '../assistant/request'
import { planGiveUp } from '../quotation/partial'
import { registerClock } from './registry'

/**
 * The to-follow clock (S23-T03, board 170; one of ops.clocks.tick's clocks): a line sent "Price to follow" gets its
 * give-up date (N working days from the send) the first time the clock sees it; on that date, still without a
 * price, it asks client_line_give_up (Draft and ask), once per give-up date (an extension is a new date, so a new
 * card). A line priced meanwhile is left alone: the person sends it as a supplementary or a revision.
 */
const today = (now: Date) => new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`)

registerClock<{ id: string; enquiryId: string; giveUpAt: Date | null }>({
  key: 'quotation.to_follow',
  due: (now, limit) =>
    opsDb.enquiryLine.findMany({
      where: {
        status: 'to_follow',
        selectedQuoteLineId: null,
        OR: [{ giveUpAt: null }, { giveUpAt: { lte: today(now) } }],
      },
      orderBy: { giveUpAt: { sort: 'asc', nulls: 'first' } },
      take: limit,
      select: { id: true, enquiryId: true, giveUpAt: true },
    }),
  async fire(l, now) {
    const out = await planGiveUp(l.id, now)
    if (out !== 'due') return out
    const fresh = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: l.id },
      select: { giveUpAt: true },
    })
    await requestAction({
      actionKey: 'client_line_give_up',
      subjectType: 'enquiry_line',
      subjectId: l.id,
      enquiryId: l.enquiryId,
      trigger: 'clock.to_follow',
      origin: 'live',
      sourceVersion: fresh.giveUpAt?.toISOString().slice(0, 10) ?? 'due',
    })
    return 'give-up requested'
  },
})
