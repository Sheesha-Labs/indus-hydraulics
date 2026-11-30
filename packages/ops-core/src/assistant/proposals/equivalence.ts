import { z } from 'zod'
import { proposalBase } from './base'
import { registerActionKind, registerProposalKind } from './registry'

/**
 * The equivalents question (S13-T06, board 125, action decide_equivalent, always asks): the client named a brand
 * and the RFQ is silent about alternatives. The preview is the line in the client's wording, the variants that
 * are NOT equivalents (each with the page that shows why), the exact part where it was found, and the possible
 * equivalents; the options are "Yes, mark as alternatives", "Exact brand only" and "Ask the client".
 */
export const equivalenceVariant = z.object({
  partNo: z.string().min(1).max(80),
  reason: z.string().min(1).max(300),
  url: z.string().max(600).nullable(),
  label: z.string().max(60).nullable(),
})
export type EquivalenceVariant = z.infer<typeof equivalenceVariant>

export const equivalencePreview = z.object({
  lineId: z.string(),
  lineNo: z.number().int(),
  enquiryRef: z.string(),
  wording: z.string().max(600),
  sourceHref: z.string().nullable(),
  sourceLabel: z.string().nullable(),
  exact: z
    .object({ text: z.string().max(200), where: z.string().max(200), url: z.string().nullable() })
    .nullable(),
  variants: z.array(equivalenceVariant).max(12),
  possible: z
    .array(
      z.object({
        text: z.string().max(200),
        where: z.string().max(200),
        url: z.string().nullable(),
      })
    )
    .max(8),
})
export type EquivalencePreview = z.infer<typeof equivalencePreview>

export const equivalenceProposal = proposalBase.extend({
  kind: z.literal('equivalence'),
  equivalence: equivalencePreview,
})
export type EquivalenceProposal = z.infer<typeof equivalenceProposal>

declare module './registry' {
  interface ProposalKinds {
    equivalence: EquivalenceProposal
  }
}

registerProposalKind('equivalence', equivalenceProposal, (s) => ({
  headline: s.headline,
  reasons: s.reasons,
  checks: s.checks,
  confidence: s.confidence,
  unsureAbout: s.unsureAbout ?? null,
  options: s.options ?? null,
  onApproveText: s.onApproveText ?? null,
  kind: 'equivalence',
  equivalence: (s.preview as { equivalence?: unknown } | null)?.equivalence,
}))
registerActionKind('decide_equivalent', 'equivalence')
