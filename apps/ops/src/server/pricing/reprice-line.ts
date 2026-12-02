import 'server-only'
import {
  add,
  compare,
  markupOf,
  marginOf,
  mul,
  quoteTotals,
  roundSell,
  sellFromMargin,
  sub,
  toDecimalString,
  type DecimalString,
  type Fixed,
  type FxSnapshot,
  type QuoteVatTreatment,
  type RoundingRule,
} from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'
import { writeTracked } from '../assistant/write-tracked'

/**
 * One line repriced inside a caller's transaction (a card's effect: the price guard's "Lower line 8", a judgement
 * call's "Approve at 9.8%", "Keep the floor"). It never reads outside the transaction (pool of one): the line's
 * stored landed unit in the quotation currency is the basis; totals and the internal economics are recomputed from
 * the stored lines; the quotation's version moves so every card built on the old prices goes stale.
 */
export interface LineReprice {
  quotationId: string
  enquiryLineId: string
  /** A margin on sell (rounded by the quotation's rule) or an exact rate. */
  marginPct?: DecimalString
  rate?: DecimalString
  floor?: { exception: true; reason: string; byId: string } | { exception: false }
  actor: { kind: 'user' | 'assistant'; id?: string | null }
  actionId?: string | null
  note: string
}

const d4 = (v: Prisma.Decimal | null) => (v === null ? null : v.toDecimalPlaces(4).toString())

export async function repriceLineIn(
  tx: Prisma.TransactionClient,
  r: LineReprice
): Promise<{ rate: DecimalString; marginPct: DecimalString }> {
  const q = await tx.quotation.findUniqueOrThrow({
    where: { id: r.quotationId },
    select: {
      id: true,
      enquiryId: true,
      status: true,
      currency: true,
      vatTreatment: true,
      fxSnapshot: true,
      roundingRule: true,
      lines: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          enquiryLineId: true,
          qty: true,
          rate: true,
          status: true,
          vatTreatment: true,
          costUnitAed: true,
          costUnitQuote: true,
          marginPct: true,
          floorException: true,
          floorReason: true,
        },
      },
    },
  })
  if (q.status !== 'draft' && q.status !== 'awaiting_approval')
    throw new Error('Only a draft quotation is repriced')
  const line = q.lines.find((l) => l.enquiryLineId === r.enquiryLineId)
  if (!line || line.status !== 'priced' || !line.costUnitQuote)
    throw new Error('That line has no price to change')
  const cost = d4(line.costUnitQuote)!
  const rate =
    r.rate !== undefined
      ? toDecimalString(r.rate, 2)
      : roundSell(sellFromMargin(cost, r.marginPct!), q.roundingRule as RoundingRule | null).value
  const marginPct = marginOf(rate, cost)
  const lines = q.lines.map((l) => ({ ...l, _rate: l.id === line.id ? rate : d4(l.rate) }))
  const fx = q.fxSnapshot as unknown as FxSnapshot | null
  const totals = quoteTotals({
    lines: lines.map((l) => ({
      qty: d4(l.qty)!,
      rate: l._rate,
      status: l.status,
      vatTreatment: l.vatTreatment as 'export_zero_rated' | 'local_standard' | null,
    })),
    currency: q.currency,
    vatTreatment: q.vatTreatment as QuoteVatTreatment,
    fxToAed: fx?.rates[q.currency] ?? null,
  })
  const fxRate = fx?.rates[q.currency] ?? '1'
  let landed: Fixed = 0n
  let sell: Fixed = 0n
  lines.forEach((l, i) => {
    const amount = totals.lines[i]!.amount
    if (l.status !== 'priced' || !amount || !l.costUnitAed) return
    landed = add(landed, mul(d4(l.costUnitAed)!, d4(l.qty)!))
    sell = add(sell, mul(amount, fxRate))
  })
  const i = lines.findIndex((l) => l.id === line.id)
  const floor = r.floor
  return writeTracked(
    tx,
    {
      actor: r.actor,
      actionId: r.actionId ?? null,
      enquiryId: q.enquiryId,
      subjectType: 'quotation',
      subjectId: q.id,
      changes: [
        { field: 'line.rate', before: d4(line.rate), after: rate, kind: 'money', sensitive: false },
        {
          field: 'line.marginPct',
          before: d4(line.marginPct),
          after: marginPct,
          kind: 'money',
          sensitive: true,
        },
        ...(floor
          ? [
              {
                field: 'line.floorException',
                before: line.floorException ? line.floorReason : null,
                after: floor.exception ? floor.reason : null,
                kind: 'decision' as const,
                sensitive: true,
              },
            ]
          : []),
      ],
      note: r.note,
    },
    async (t) => {
      await t.quotationLine.update({
        where: { id: line.id },
        data: {
          rate,
          amount: totals.lines[i]!.amount,
          taxPct: totals.lines[i]!.taxPct,
          taxAmount: totals.lines[i]!.taxAmount,
          marginPct,
          markupPct: markupOf(rate, cost),
          marginManual: true,
          ...(r.rate !== undefined ? { roundingApplied: 'manual', roundedFrom: rate } : {}),
          marginReason: r.note,
          ...(floor
            ? floor.exception
              ? { floorException: true, floorReason: floor.reason, floorApprovedById: floor.byId }
              : { floorException: false, floorReason: null, floorApprovedById: null }
            : {}),
        },
      })
      const has = compare(sell, '0') > 0 && compare(landed, '0') > 0
      await t.quotation.update({
        where: { id: q.id },
        data: {
          subtotal: totals.subtotal,
          vatAmount: totals.vat,
          vatAmountAed: totals.vatAed,
          total: totals.total,
          landedTotalAed: toDecimalString(landed, 2),
          sellTotalAed: toDecimalString(sell, 2),
          grossProfitAed: toDecimalString(sub(sell, landed), 2),
          marginPct: has ? marginOf(sell, landed) : null,
          markupPct: has ? markupOf(sell, landed) : null,
          version: { increment: 1 },
        },
      })
      return { rate, marginPct }
    }
  )
}
