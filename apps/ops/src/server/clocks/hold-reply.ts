import 'server-only'
import { addWorkingDays, type CalendarDate } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { requestAction } from '../assistant/request'
import { holidaysFor } from '../mail-send/slot'
import { getSettings } from '../settings/get'
import { registerClock } from './registry'

/**
 * The hold-reply clock (S23-T05, #23; one of ops.clocks.tick's clocks): a supplier asked to hold prices who has not
 * answered after N working days (on the supplier's country calendar) gets one reminder, Draft and ask, in the same
 * thread. Only one: the reminder's idempotency key is the hold date, so it is never asked twice.
 */
const cal = (d: Date): CalendarDate => ({
  year: d.getUTCFullYear(),
  month: d.getUTCMonth() + 1,
  day: d.getUTCDate(),
})

registerClock<{
  id: string
  enquiryId: string
  holdRequestedAt: Date | null
  holdRequestedUntil: Date | null
  country: string
}>({
  key: 'supplier.hold_reply',
  async due(now, limit) {
    const rows = await opsDb.supplierQuote.findMany({
      where: {
        holdStatus: 'asked',
        holdRequestedAt: { lte: new Date(now.getTime() - 86_400_000) },
      },
      orderBy: { holdRequestedAt: 'asc' },
      take: limit,
      select: {
        id: true,
        enquiryId: true,
        holdRequestedAt: true,
        holdRequestedUntil: true,
        supplier: { select: { country: true } },
      },
    })
    return rows.map((r) => ({ ...r, country: r.supplier.country?.toUpperCase() ?? 'AE' }))
  },
  async fire(r, now) {
    if (!r.holdRequestedAt) return 'not asked'
    const [[s, weekends], holidays] = await Promise.all([
      getSettings(['supplier_hold', 'calendar.country_weekends'] as const),
      holidaysFor([r.country], r.holdRequestedAt),
    ])
    const due = addWorkingDays(
      cal(r.holdRequestedAt),
      s.reminderWorkingDays,
      r.country,
      holidays,
      weekends
    )
    const dueKey = `${due.year}-${String(due.month).padStart(2, '0')}-${String(due.day).padStart(2, '0')}`
    if (now.toISOString().slice(0, 10) < dueKey) return 'waiting'
    const replied = await opsDb.supplierQuote.count({
      where: { id: r.id, holdStatus: { not: 'asked' } },
    })
    if (replied) return 'answered'
    const until = r.holdRequestedUntil?.toISOString().slice(0, 10) ?? 'open'
    const already = await opsDb.assistantAction.count({
      where: {
        actionKey: 'ask_price_hold',
        subjectId: r.id,
        idempotencyKey: { contains: `reminder:${until}` },
      },
    })
    if (already) return 'reminded'
    await requestAction({
      actionKey: 'ask_price_hold',
      subjectType: 'supplier_quote',
      subjectId: r.id,
      enquiryId: r.enquiryId,
      trigger: 'clock.hold_reply',
      origin: 'live',
      sourceVersion: `reminder:${until}`,
    })
    return 'reminder requested'
  },
})
