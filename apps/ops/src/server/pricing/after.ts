import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { opsDb } from '@indus/ops-db'
import { requestActionQuietly } from '../assistant/request'
import { rememberPriceSchedule } from '../quotation/price-schedule'
import { runGuardFor } from './guard'
import type { PricedResult } from './price-quotation'

/**
 * After a pricing change has committed (S17-T02): the price guard runs again (its card is requested when it warns)
 * and #19 is asked for the pricing card when the quotation is new, or when the set of lines below the floor is no
 * longer what the open card asks about (161: one card for the whole quotation). A slider drag that leaves the same
 * lines below the floor asks nothing new; that card goes stale and offers Redraft. Never fails the person's change.
 */
export async function afterPricing(enquiryId: string, r: PricedResult): Promise<void> {
  try {
    await runGuardFor(r.quotationId)
    // S17-T08: the first build remembers whether the client sent their own price schedule to fill.
    if (r.created) await rememberPriceSchedule(r.quotationId).catch(() => false)
    const open = await opsDb.assistantAction.findFirst({
      where: {
        actionKey: 'price_quotation',
        subjectId: r.quotationId,
        state: { in: ['proposed', 'later'] },
        idempotencyKey: { contains: ':price:' },
      },
      orderBy: { createdAt: 'desc' },
      select: { output: true },
    })
    const asked = ((open?.output as { belowFloor?: { no: number }[] } | null)?.belowFloor ?? [])
      .map((b) => b.no)
      .sort((a, b) => a - b)
      .join(',')
    const now = [...r.belowFloor].sort((a, b) => a - b).join(',')
    if (!r.created && (open ? asked === now : !now)) return
    await requestActionQuietly({
      actionKey: 'price_quotation',
      subjectType: 'quotation',
      subjectId: r.quotationId,
      enquiryId,
      trigger: r.created ? 'pricing.built' : 'pricing.below_floor',
      origin: 'live',
      sourceVersion: `price:v${r.version}`,
    })
  } catch (error) {
    Sentry.withScope((scope) => {
      scope.setTag('step', 'after-pricing')
      Sentry.captureException(error)
    })
  }
}
