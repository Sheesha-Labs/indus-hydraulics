import { TransitionRefused, type TransitionCheck } from './enquiry'

/**
 * The claim machine (S28-T05, board 199). Pure.
 *   open → with_back_to_back            a claim went to the forwarder, the insurer or the supplier
 *   open | with_back_to_back → resolved the position is carried out and the recoveries are in (net cost known)
 *   open | with_back_to_back → rejected Indus rejects the client's claim, with a reason
 *   open → withdrawn                    the client withdrew it
 * A party's own claim uses the same statuses on claim_party: open → resolved | rejected.
 */
export const CLAIM_STATUSES = [
  'open',
  'with_back_to_back',
  'resolved',
  'rejected',
  'withdrawn',
] as const
export type ClaimStatus = (typeof CLAIM_STATUSES)[number]

export interface ClaimContext {
  reason?: string | null
  /** Every back-to-back claim has an outcome (resolved or rejected). */
  partiesSettled?: boolean
}

const RULES: ReadonlyArray<{
  from: readonly ClaimStatus[]
  to: ClaimStatus
  guard?: (c: ClaimContext) => string | null
}> = [
  { from: ['open'], to: 'with_back_to_back' },
  {
    from: ['open', 'with_back_to_back'],
    to: 'resolved',
    guard: (c) => (c.partiesSettled ? null : 'Record every back-to-back outcome first'),
  },
  {
    from: ['open', 'with_back_to_back'],
    to: 'rejected',
    guard: (c) => (c.reason?.trim() ? null : 'Say why the claim is rejected'),
  },
  {
    from: ['open'],
    to: 'withdrawn',
    guard: (c) => (c.reason?.trim() ? null : 'Say why it is withdrawn'),
  },
]
const BY = new Map<string, (typeof RULES)[number]>()
for (const r of RULES) for (const f of r.from) BY.set(`${f}>${r.to}`, r)

export function claimEdges(): ReadonlyArray<readonly [ClaimStatus, ClaimStatus]> {
  return [...BY.keys()].map((k) => k.split('>') as [ClaimStatus, ClaimStatus])
}

export function canClaimTransition(
  from: ClaimStatus,
  to: ClaimStatus,
  ctx: ClaimContext = {}
): TransitionCheck {
  if (from === to) return { ok: false, reason: `It is already ${to}` }
  const r = BY.get(`${from}>${to}`)
  if (!r) return { ok: false, reason: `${from} cannot move to ${to}` }
  const reason = r.guard?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function assertClaimTransition(from: ClaimStatus, to: ClaimStatus, ctx: ClaimContext = {}) {
  const c = canClaimTransition(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
}
