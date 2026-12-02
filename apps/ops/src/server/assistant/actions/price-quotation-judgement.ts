import 'server-only'
import type { Prisma } from '@indus/ops-db'
import type { ActionRequest, EffectContext, EffectResult, ProposalDraft, Verified } from '../types'

/** #19 judgement calls (S17-T06, board 107). Built in T06. */
export interface JudgementIn {
  mode: 'judge'
  quotationId: string
  version: number
  enquiryRef: string
  number: string | null
  currency: string
  checks: import('../types').Check[]
  confidence: import('@indus/ops-db').$Enums.Confidence
}

export async function judgementGather(
  _request: ActionRequest
): Promise<{ input: JudgementIn; versions: Record<string, string | number> }> {
  throw new Error('Judgement calls arrive in S17-T06')
}

export function judgementOptions(_v: Verified<unknown>, _input: JudgementIn): ProposalDraft {
  throw new Error('Judgement calls arrive in S17-T06')
}

export async function judgementEffect(
  _tx: Prisma.TransactionClient,
  _v: Verified<unknown>,
  _ctx: EffectContext
): Promise<EffectResult> {
  throw new Error('Judgement calls arrive in S17-T06')
}
