import 'server-only'
import type { Prisma } from '@indus/ops-db'
import { applyJudgement, judgementInput, type JudgementIn } from '../../pricing/judgement'
import type { ActionRequest, EffectContext, EffectResult, ProposalDraft, Verified } from '../types'

/**
 * #19's judgement calls (S17-T06, board 107). The input carries the options with their computed effects; the
 * output repeats what the effect needs (it never reads outside its transaction). Only the Owner decides.
 */
export type { JudgementIn }

export interface JudgementOut {
  mode: 'judge'
  options: JudgementIn['options']
  reply: JudgementIn['reply']
  kind: JudgementIn['kind']
  lineNo: number | null
  clientId: string | null
  tradeId: string | null
  quotationId: string
}

export async function judgementGather(
  request: ActionRequest
): Promise<{ input: JudgementIn; versions: Record<string, string | number> }> {
  const input = await judgementInput(request)
  return { input, versions: { quotation: input.version } }
}

export function judgementOut(input: JudgementIn): JudgementOut {
  return {
    mode: 'judge',
    options: input.options,
    reply: input.reply,
    kind: input.kind,
    lineNo: input.lineNo,
    clientId: input.clientId,
    tradeId: input.tradeId,
    quotationId: input.quotationId,
  }
}

export function judgementOptions(v: Verified<unknown>, input: JudgementIn): ProposalDraft {
  return {
    headline: input.headline,
    reasons: [
      ...input.reasons.map((text) => ({ text })),
      ...(input.evidence
        ? [
            {
              text: `${input.evidence.from} wrote on ${input.evidence.at}: “${input.evidence.excerpt.slice(0, 220)}” · Open thread in Mail ↗ ${input.evidence.href}`,
            },
          ]
        : []),
    ],
    preview: {
      mode: 'judge',
      quotationId: input.quotationId,
      ...(input.evidence ? { evidence: input.evidence } : {}),
    },
    checks: v.checks,
    confidence: v.confidence,
    unsureAbout: input.unsure,
    options: input.options.map((o) => ({ key: o.key, label: o.label, consequence: o.consequence })),
    onApproveText:
      'Applies the option you chose to the draft quotation; nothing reaches the client.',
  }
}

export async function judgementEffect(
  tx: Prisma.TransactionClient,
  v: Verified<unknown>,
  ctx: EffectContext
): Promise<EffectResult> {
  const out = v.out as JudgementOut
  if (!ctx.decidedById) throw new Error('Only a person decides a judgement call')
  if (!ctx.chosenOption) throw new Error('Choose one of the options')
  const r = await applyJudgement(tx, {
    out,
    chosen: ctx.chosenOption,
    actionId: ctx.actionId,
    quotationId: out.quotationId,
    enquiryId: ctx.request.enquiryId ?? '',
    by: ctx.decidedById,
  })
  return { note: r.note, undoable: false, emit: r.emit }
}
