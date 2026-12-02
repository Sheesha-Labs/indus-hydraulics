import 'server-only'
import { createHash } from 'node:crypto'
import {
  compare,
  historyMedian,
  lowerToHistory,
  runPriceGuard,
  type GuardResult,
  type RoundingRule,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { requestActionQuietly } from '../assistant/request'
import { priceHistory } from './history'
import { pricingSettings } from './inputs'

/**
 * The price guard (S17-T02, board 155) after each pricing change: runPriceGuard over the quotation's priced lines
 * with the history of the same parts and the supplier validity behind each line; stored on the quotation. When it
 * warns, #19 is asked for ONE "Price guard" card for this result (a new result supersedes the old card). Warnings
 * never block #20; the send card shows them.
 */
export interface StoredGuard extends GuardResult {
  runAt: string
  /** Board 155's "Lower line 8 to 3,750 (margin 13%)": the largest jump moved to its history median. */
  lower: { lineNo: number; enquiryLineId: string; rate: string; marginPct: string } | null
  hash: string
}

const DAY = (d: Date) => d.toISOString().slice(0, 10)

export async function runGuardFor(quotationId: string, now = new Date()): Promise<StoredGuard> {
  const s = await pricingSettings()
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      id: true,
      enquiryId: true,
      clientId: true,
      currency: true,
      validityDays: true,
      validUntil: true,
      roundingRule: true,
      lines: {
        where: { status: 'priced', rate: { not: null } },
        orderBy: { position: 'asc' },
        select: {
          lineNo: true,
          enquiryLineId: true,
          rate: true,
          costUnitQuote: true,
          enquiryLine: { select: { partId: true } },
          sourceQuoteLine: {
            select: { quote: { select: { validUntil: true, supplierRef: true } } },
          },
        },
      },
    },
  })
  const partIds = [
    ...new Set(q.lines.map((l) => l.enquiryLine?.partId).filter((x): x is string => !!x)),
  ]
  const hist = await priceHistory(q.clientId, partIds, q.id)
  const validUntil = q.validUntil ?? new Date(now.getTime() + q.validityDays * 86_400_000)
  const lines = q.lines.map((l) => ({
    lineNo: l.lineNo,
    partKey: l.enquiryLine?.partId ?? null,
    unitSell: l.rate!.toDecimalPlaces(4).toString(),
    currency: q.currency,
  }))
  const result = runPriceGuard({
    lines,
    historySameClient: hist.sameClient,
    historyOtherClients: hist.otherClients,
    supplierValidity: q.lines.flatMap((l) =>
      l.sourceQuoteLine?.quote.validUntil
        ? [
            {
              lineNo: l.lineNo,
              validUntil: DAY(l.sourceQuoteLine.quote.validUntil),
              ref: l.sourceQuoteLine.quote.supplierRef,
            },
          ]
        : []
    ),
    quotationValidUntil: DAY(validUntil),
    thresholdPct: s.defaults.priceGuardPct,
    lastPriceWarnPct: s.lastPriceWarnPct,
  })

  // The jump to lower: the warned history jump, else the largest move against history when it warns at all.
  const jump =
    result.checks.find((c) => c.key === 'history_jump' && c.mark === 'warn') ??
    result.checks.find((c) => c.key === 'last_price_client' && c.mark === 'warn')
  let lower: StoredGuard['lower'] = null
  if (jump?.lineNo) {
    const l = q.lines.find((x) => x.lineNo === jump.lineNo)
    const med = historyMedian(
      [...hist.sameClient, ...hist.otherClients],
      l?.enquiryLine?.partId ?? null,
      q.currency
    )
    if (l?.enquiryLineId && l.costUnitQuote && l.rate && med) {
      const r = lowerToHistory(
        med,
        l.costUnitQuote.toDecimalPlaces(4).toString(),
        q.roundingRule as RoundingRule | null
      )
      if (compare(r.rate, l.rate.toDecimalPlaces(4).toString()) < 0)
        lower = { lineNo: l.lineNo, enquiryLineId: l.enquiryLineId, ...r }
    }
  }
  const hash = createHash('sha256')
    .update(JSON.stringify([result.checks.map((c) => [c.key, c.lineNo, c.mark, c.text]), lower]))
    .digest('hex')
    .slice(0, 16)
  const stored: StoredGuard = { ...result, runAt: now.toISOString(), lower, hash }
  await opsDb.quotation.update({
    where: { id: q.id },
    data: { priceGuard: stored as unknown as Prisma.InputJsonValue, priceGuardRunAt: now },
  })
  if (result.warnings > 0)
    await requestActionQuietly({
      actionKey: 'price_quotation',
      subjectType: 'quotation',
      subjectId: q.id,
      enquiryId: q.enquiryId,
      trigger: 'pricing.guard',
      origin: 'live',
      sourceVersion: `guard:${hash}`,
    })
  return stored
}
