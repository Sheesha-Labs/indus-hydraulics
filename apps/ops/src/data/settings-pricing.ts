import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Board 215 · Pricing, VAT and FX (S34-T02): the four settings rows with their versions and sign-off state, the
 * top-level trades with their default margin, and the latest USD rate. Two queries.
 */
export interface SettingRowView<V = unknown> {
  value: V
  version: number
  awaiting: boolean
}

export interface PricingSettingsView {
  pricing: SettingRowView<{
    marginPct: number
    floorPct: number
    hardMinPct: number
    priceGuardPct: number
    rounding: { stepAed: number; above: { thresholdAed: number; stepAed: number } }
  }>
  landed: SettingRowView<{ freightPct: number; insurancePct: number; dutyPct: number; bankPct: number }>
  vat: SettingRowView<{
    standardRatePct: number
    localWording: string
    exportWording: string
    exportEvidence?: string[]
    aedLineWhenForeign?: boolean
    mixedGoodsPct?: number
    mixedServicesPct?: number
    offerLine?: boolean
  }>
  fx: SettingRowView<{ source: string; fetchTimes: string[]; timezone: string; lockAt: string; repriceThresholdPct: number }>
  categories: Array<{ tradeId: string; name: string; marginPct: number | null }>
  latestUsd: { rate: string; rateDate: string; fetchedAt: string; source: string } | null
}

const KEYS = ['pricing.defaults', 'landed.defaults', 'vat', 'fx'] as const

export async function getPricingSettings(): Promise<PricingSettingsView> {
  const [rows, trades, usd] = await opsDb.$transaction([
    opsDb.settingsEntry.findMany({
      where: { key: { in: [...KEYS] } },
      select: { key: true, value: true, version: true, signoffStatus: true },
    }),
    opsDb.trade.findMany({
      where: { archivedAt: null, parentId: null },
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, defaultMarginPct: true },
    }),
    opsDb.fxRate.findFirst({
      where: { currency: 'USD' },
      orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
      select: { rateToAed: true, rateDate: true, fetchedAt: true, source: true },
    }),
  ])
  const row = <V,>(k: (typeof KEYS)[number]): SettingRowView<V> => {
    const r = rows.find((x) => x.key === k)
    if (!r) throw new Error(`setting ${k} missing`)
    return { value: r.value as V, version: r.version, awaiting: r.signoffStatus === 'awaiting' }
  }
  return {
    pricing: row('pricing.defaults'),
    landed: row('landed.defaults'),
    vat: row('vat'),
    fx: row('fx'),
    categories: trades.map((t) => ({
      tradeId: t.id,
      name: t.name,
      marginPct: t.defaultMarginPct === null ? null : Number(t.defaultMarginPct),
    })),
    latestUsd: usd
      ? {
          rate: usd.rateToAed.toString(),
          rateDate: usd.rateDate.toISOString().slice(0, 10),
          fetchedAt: usd.fetchedAt.toISOString(),
          source: usd.source,
        }
      : null,
  }
}
