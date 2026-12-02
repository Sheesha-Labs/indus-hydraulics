import 'server-only'
import type { Prisma } from '@indus/ops-db'
import type { ActionRequest, EffectContext, EffectResult, ProposalDraft, Verified } from '../types'

/** #19's "FX moved" card (S17-T07, board 161). Built in T07. */
export interface FxIn {
  mode: 'fx'
  quotationId: string
  version: number
  enquiryRef: string
  number: string | null
  currency: string
}

export async function fxGather(
  _request: ActionRequest
): Promise<{ input: FxIn; versions: Record<string, string | number> }> {
  throw new Error('FX moved cards arrive in S17-T07')
}

export function fxOptions(_v: Verified<unknown>, _input: FxIn): ProposalDraft {
  throw new Error('FX moved cards arrive in S17-T07')
}

export async function fxEffect(
  _tx: Prisma.TransactionClient,
  _v: Verified<unknown>,
  _ctx: EffectContext
): Promise<EffectResult> {
  throw new Error('FX moved cards arrive in S17-T07')
}
