import 'server-only'
import {
  add,
  div,
  mul,
  repriceEffect,
  sub,
  toDecimalString,
  type DecimalString,
  type FxSnapshot,
  type RepriceEffect,
  type RepriceLine,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { requestActionQuietly } from '../assistant/request'
import { writeTracked } from '../assistant/write-tracked'
import { raiseNotification } from '../notify/raise'
import { latestSnapshot, pricingSettings } from './inputs'
import { repriceLineIn } from './reprice-line'
import { notifyKey } from '../notify/resolvers'

/**
 * FX moved (S17-T07, board 161; ADR-18). A quotation is priced on the CBUAE rates of its snapshot. When a newer stored
 * day moves a currency its costs are in by more than `fx.repriceThresholdPct` (2%), #19 raises ONE "FX moved" card for
 * the quotation: "Reprice EUR lines · Landed +AED 4,180; margin kept" or "Keep prices · Margin falls to 13.9%". Keep
 * records the rates seen, so the same move is not raised again; reprice moves every affected line's landed cost by
 * the rate and keeps its margin, re-rounded.
 */
export interface FxSnapshotWithAck extends FxSnapshot {
  /** The rates the Owner chose to keep prices against (Keep prices). */
  ackRates?: Record<string, DecimalString>
  ackRateDate?: string
}

const d4 = (v: Prisma.Decimal | null | undefined) => (v ? v.toDecimalPlaces(4).toString() : null)

async function linesFor(quotationId: string) {
  return opsDb.quotationLine.findMany({
    where: { quotationId, status: 'priced', costUnitAed: { not: null } },
    select: {
      enquiryLineId: true,
      lineNo: true,
      qty: true,
      amount: true,
      costUnitAed: true,
      sourceQuoteLine: {
        select: {
          landedCosts: {
            where: { isCurrent: true },
            take: 1,
            select: { supplierCurrency: true, convertedUnitAed: true },
          },
        },
      },
    },
  })
}

export async function fxEffectFor(
  quotationId: string,
  now?: FxSnapshot
): Promise<{ effect: RepriceEffect; latest: FxSnapshot; snapshot: FxSnapshotWithAck } | null> {
  const q = await opsDb.quotation.findUnique({
    where: { id: quotationId },
    select: { fxSnapshot: true, currency: true },
  })
  const snap = q?.fxSnapshot as unknown as FxSnapshotWithAck | null
  if (!q || !snap) return null
  const latest = now ?? (await latestSnapshot())
  const s = await pricingSettings()
  const lines = await linesFor(quotationId)
  const sellRate = snap.rates[q.currency] ?? '1'
  const rl: RepriceLine[] = lines.flatMap((l) => {
    const lc = l.sourceQuoteLine?.landedCosts[0]
    if (!lc || !l.costUnitAed || !l.amount) return []
    return [
      {
        currency: lc.supplierCurrency,
        baseAed: toDecimalString(mul(d4(lc.convertedUnitAed)!, d4(l.qty)!)),
        landedAed: toDecimalString(mul(d4(l.costUnitAed)!, d4(l.qty)!)),
        sellAed: toDecimalString(mul(d4(l.amount)!, sellRate)),
      },
    ]
  })
  const base: FxSnapshot = { ...snap, rates: snap.ackRates ?? snap.rates }
  return { effect: repriceEffect(base, latest.rates, rl, s.repricePct), latest, snapshot: snap }
}

/** After `ops/fx.rates.stored`: every open quotation checked; one card per quotation whose costs moved. */
export async function checkFxForOpenQuotations(
  rateDate: string
): Promise<{ checked: number; raised: number }> {
  const open = await opsDb.quotation.findMany({
    where: { status: { in: ['draft', 'awaiting_approval'] } },
    orderBy: { updatedAt: 'desc' },
    take: 500,
    select: { id: true, enquiryId: true, enquiry: { select: { ref: true } } },
  })
  const latest = await latestSnapshot()
  let raised = 0
  for (const q of open) {
    const r = await fxEffectFor(q.id, latest)
    if (!r?.effect.exceeds) continue
    raised += 1
    await requestActionQuietly({
      actionKey: 'price_quotation',
      subjectType: 'quotation',
      subjectId: q.id,
      enquiryId: q.enquiryId,
      trigger: 'fx.rates.stored',
      origin: 'live',
      sourceVersion: `fx:${rateDate}`,
    })
    const moved = r.effect.moves
      .filter((m) => Math.abs(Number(m.pct)) > 0)
      .map((m) => `${m.currency}/AED ${Number(m.pct) > 0 ? '+' : ''}${Number(m.pct).toFixed(1)}%`)
      .join(', ')
    await raiseNotification({
      event: 'fx_moved',
      title: `FX moved on ${q.enquiry.ref}`,
      body: `${moved} since it was priced`,
      dedupeKey: notifyKey('fx_moved', q.id),
      actionUrl: `/enquiries/${q.enquiry.ref}/pricing`,
      subjectType: 'quotation',
      subjectId: q.id,
      enquiryId: q.enquiryId,
    })
  }
  return { checked: open.length, raised }
}

/** "Reprice": costs move with the rate on their goods value; each line keeps its margin, re-rounded. */
export async function repriceForFxIn(
  tx: Prisma.TransactionClient,
  i: { quotationId: string; latest: FxSnapshot; by: string; actionId: string }
): Promise<number> {
  const q = await tx.quotation.findUniqueOrThrow({
    where: { id: i.quotationId },
    select: { currency: true, fxSnapshot: true, enquiryId: true },
  })
  const snap = q.fxSnapshot as unknown as FxSnapshotWithAck
  const lines = await tx.quotationLine.findMany({
    where: { quotationId: i.quotationId, status: 'priced', costUnitAed: { not: null } },
    select: {
      id: true,
      enquiryLineId: true,
      marginPct: true,
      costUnitAed: true,
      sourceQuoteLine: {
        select: {
          landedCosts: {
            where: { isCurrent: true },
            take: 1,
            select: { supplierCurrency: true, convertedUnitAed: true },
          },
        },
      },
    },
  })
  const sellRate = i.latest.rates[q.currency] ?? '1'
  let n = 0
  for (const l of lines) {
    const lc = l.sourceQuoteLine?.landedCosts[0]
    const from = lc ? snap.rates[lc.supplierCurrency] : undefined
    const to = lc ? i.latest.rates[lc.supplierCurrency] : undefined
    const cost = d4(l.costUnitAed)!
    const moved =
      lc && from && to && from !== to
        ? toDecimalString(
            add(cost, sub(div(mul(d4(lc.convertedUnitAed)!, to), from), d4(lc.convertedUnitAed)!))
          )
        : cost
    const costQuote = q.currency === 'AED' ? moved : toDecimalString(div(moved, sellRate))
    await tx.quotationLine.update({
      where: { id: l.id },
      data: { costUnitAed: moved, costUnitQuote: costQuote },
    })
    await repriceLineIn(tx, {
      quotationId: i.quotationId,
      enquiryLineId: l.enquiryLineId!,
      marginPct: d4(l.marginPct)!,
      actor: { kind: 'user', id: i.by },
      actionId: i.actionId,
      note: 'Repriced for the new exchange rate; margin kept',
    })
    n += 1
  }
  await writeTracked(
    tx,
    {
      actor: { kind: 'user', id: i.by },
      actionId: i.actionId,
      enquiryId: q.enquiryId,
      subjectType: 'quotation',
      subjectId: i.quotationId,
      changes: [
        {
          field: 'fxSnapshot',
          before: snap.rateDate,
          after: i.latest.rateDate,
          kind: 'money',
          sensitive: true,
        },
      ],
      note: 'FX snapshot moved to the latest rates',
    },
    (t) =>
      t.quotation.update({
        where: { id: i.quotationId },
        data: {
          fxSnapshot: i.latest as unknown as Prisma.InputJsonValue,
          fxRateToAed: sellRate,
        },
      })
  )
  return n
}

/** "Keep prices": the rates seen are recorded so the same move is not raised again; prices stay. */
export async function keepPricesForFxIn(
  tx: Prisma.TransactionClient,
  i: { quotationId: string; latest: FxSnapshot; by: string; actionId: string }
): Promise<void> {
  const q = await tx.quotation.findUniqueOrThrow({
    where: { id: i.quotationId },
    select: { fxSnapshot: true, enquiryId: true },
  })
  const snap = q.fxSnapshot as unknown as FxSnapshotWithAck
  await writeTracked(
    tx,
    {
      actor: { kind: 'user', id: i.by },
      actionId: i.actionId,
      enquiryId: q.enquiryId,
      subjectType: 'quotation',
      subjectId: i.quotationId,
      changes: [
        {
          field: 'fxKept',
          before: snap.ackRateDate ?? null,
          after: i.latest.rateDate,
          kind: 'decision',
          sensitive: true,
        },
      ],
      note: 'Kept prices after the exchange rate moved',
    },
    (t) =>
      t.quotation.update({
        where: { id: i.quotationId },
        data: {
          fxSnapshot: {
            ...snap,
            ackRates: i.latest.rates,
            ackRateDate: i.latest.rateDate,
          } as unknown as Prisma.InputJsonValue,
        },
      })
  )
}
