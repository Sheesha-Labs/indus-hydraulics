import 'server-only'
import {
  aedRoundingRule,
  snapshotRates,
  type FxSnapshot,
  type PricingDefaults,
  type RoundingRule,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { getSettings } from '../settings/get'

/**
 * What Pricing reads besides the quotation (S17-T02): the thresholds from Settings and the latest stored CBUAE
 * rates. Read before any transaction opens (pool of one, ADR-04). Nothing commercial is a code constant.
 */
export interface PricingSettings {
  defaults: PricingDefaults
  aedRule: RoundingRule
  lastPriceWarnPct: number
  validityDays: number
  repricePct: number
}

export async function pricingSettings(): Promise<PricingSettings> {
  const [defaults, guard, quotation, fx] = await getSettings([
    'pricing.defaults',
    'pricing.guard',
    'quotation.defaults',
    'fx',
  ] as const)
  return {
    defaults,
    aedRule: aedRoundingRule(defaults),
    lastPriceWarnPct: guard.lastPriceWarnPct,
    validityDays: quotation.validityDays,
    repricePct: fx.repriceThresholdPct,
  }
}

/** The latest rate per currency that is not marked stale, as an FX snapshot (AED per unit). */
export async function latestSnapshot(): Promise<FxSnapshot> {
  const rows = await opsDb.fxRate.findMany({
    where: { stale: false },
    orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
    distinct: ['currency'],
    select: { currency: true, rateToAed: true, rateDate: true },
  })
  const latest = rows.reduce<Date | null>((d, r) => (!d || r.rateDate > d ? r.rateDate : d), null)
  return snapshotRates(
    // rateToAed is already per unit (printedRate / quoteUnit, S15).
    rows.map((r) => ({
      currency: r.currency,
      aedPerUnit: r.rateToAed.toDecimalPlaces(4).toString(),
    })),
    (latest ?? new Date()).toISOString().slice(0, 10)
  )
}
