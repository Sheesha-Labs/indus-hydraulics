import 'server-only'
import { formatDecimal, pctLabel, type FxSnapshot } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { fxEffectFor, keepPricesForFxIn, repriceForFxIn } from '../../pricing/reprice-fx'
import type { ActionRequest, EffectContext, EffectResult, ProposalDraft, Verified } from '../types'

/**
 * #19's "FX moved" card (S17-T07, board 161): one card per quotation when a cost currency moved past the reprice
 * threshold since it was priced. Banner "EUR/AED +2.6% since the quotes were captured."; options "Reprice EUR lines ·
 * Landed +AED 4,180; margin kept" and "Keep prices · Margin falls to 13.9%". Every figure is computed by code.
 */
export interface FxIn {
  mode: 'fx'
  quotationId: string
  version: number
  enquiryRef: string
  number: string | null
  currency: string
  banner: string
  movedCurrencies: string[]
  landedDeltaAed: string
  marginAfter: string | null
  marginBefore: string | null
  latest: FxSnapshot
}

export interface FxOut {
  mode: 'fx'
  quotationId: string
  latest: FxSnapshot
}

export async function fxGather(
  request: ActionRequest
): Promise<{ input: FxIn; versions: Record<string, string | number> }> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: request.subjectId },
    select: {
      id: true,
      version: true,
      number: true,
      currency: true,
      enquiry: { select: { ref: true } },
    },
  })
  const r = await fxEffectFor(q.id)
  if (!r) throw new Error('This quotation has no FX snapshot')
  const moved = r.effect.moves.filter((m) => Number(m.pct) !== 0)
  const sign = (p: string) => `${Number(p) > 0 ? '+' : '−'}${Math.abs(Number(p)).toFixed(1)}%`
  return {
    input: {
      mode: 'fx',
      quotationId: q.id,
      version: q.version,
      enquiryRef: q.enquiry.ref,
      number: q.number,
      currency: q.currency,
      banner: `${moved.map((m) => `${m.currency}/AED ${sign(m.pct)}`).join(', ')} since the supplier quotes were captured.`,
      movedCurrencies: moved.map((m) => m.currency),
      landedDeltaAed: r.effect.landedDeltaAed,
      marginAfter: r.effect.marginAfterPct,
      marginBefore: r.effect.marginBeforePct,
      latest: r.latest,
    },
    versions: { quotation: q.version },
  }
}

export function fxOut(input: FxIn): FxOut {
  return { mode: 'fx', quotationId: input.quotationId, latest: input.latest }
}

export function fxOptions(v: Verified<unknown>, input: FxIn): ProposalDraft {
  const delta = Number(input.landedDeltaAed)
  const landed = `${delta >= 0 ? '+' : '−'}AED ${formatDecimal(String(Math.abs(delta)), 0).digits}`
  return {
    headline: `FX moved on ${input.number ?? 'the draft quotation'}: ${input.banner}`,
    reasons: [
      { text: input.banner },
      ...(input.marginBefore && input.marginAfter
        ? [
            {
              text: `At today’s prices the margin would go from ${pctLabel(input.marginBefore)}% to ${pctLabel(input.marginAfter)}%.`,
            },
          ]
        : []),
    ],
    preview: { mode: 'fx', quotationId: input.quotationId },
    checks: v.checks,
    confidence: 'sure',
    options: [
      {
        key: 'reprice',
        label: `Reprice ${input.movedCurrencies.join(' and ')} lines`,
        consequence: `Landed ${landed}; margin kept`,
      },
      {
        key: 'keep',
        label: 'Keep prices',
        consequence: input.marginAfter
          ? `Margin falls to ${pctLabel(input.marginAfter)}%`
          : 'Margin falls',
      },
    ],
    onApproveText: 'Changes the draft quotation only; nothing reaches the client.',
  }
}

export async function fxEffect(
  tx: Prisma.TransactionClient,
  v: Verified<unknown>,
  ctx: EffectContext
): Promise<EffectResult> {
  const out = v.out as FxOut
  if (!ctx.decidedById) throw new Error('Only a person decides')
  if (ctx.chosenOption === 'reprice') {
    const n = await repriceForFxIn(tx, {
      quotationId: out.quotationId,
      latest: out.latest,
      by: ctx.decidedById,
      actionId: ctx.actionId,
    })
    return {
      note: `Repriced ${n} line${n === 1 ? '' : 's'} for the new exchange rate`,
      undoable: false,
    }
  }
  await keepPricesForFxIn(tx, {
    quotationId: out.quotationId,
    latest: out.latest,
    by: ctx.decidedById,
    actionId: ctx.actionId,
  })
  return { note: 'Kept prices', undoable: false }
}
