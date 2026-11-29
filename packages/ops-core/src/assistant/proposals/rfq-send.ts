import { z } from 'zod'
import { proposalBase } from './base'
import { registerActionKind, registerProposalKind } from './registry'

/**
 * The Send supplier RFQs card (S12-T05/T06, boards 136 and 105): one IH-RFQ ref to its suppliers. The preview is
 * the send plan: per supplier the From / Cc, the currency asked, the send time in their zone and in Dubai, first
 * contact and whether the identifier check passed for that exact draft. Nothing on it is editable on the card;
 * each supplier's email is edited on board 135, which re-runs the check and bumps the card.
 */
export const rfqPlanRow = z.object({
  recipientId: z.string(),
  outboundId: z.string().nullable(),
  supplierId: z.string(),
  supplier: z.string(),
  place: z.string(),
  from: z.string(),
  cc: z.string(),
  currency: z.string().nullable(),
  sendAt: z.string(),
  sendLabel: z.string(),
  firstContact: z.boolean(),
  passed: z.boolean(),
  reason: z.string().nullable(),
})
export type RfqPlanRow = z.infer<typeof rfqPlanRow>

export const rfqSendPlan = z.object({
  rfqId: z.string(),
  rfqRef: z.string(),
  enquiryId: z.string(),
  enquiryRef: z.string(),
  groupName: z.string(),
  lineCount: z.number().int(),
  rows: z.array(rfqPlanRow),
  replyBy: z.string().nullable(),
  cap: z.number().int(),
  capLeft: z.number().int(),
  mailbox: z.string().nullable(),
  undoMinutes: z.number(),
  allPassed: z.boolean(),
  firstContacts: z.array(z.string()),
})
export type RfqSendPlan = z.infer<typeof rfqSendPlan>

export const rfqSendProposal = proposalBase.extend({
  kind: z.literal('rfq_send'),
  plan: rfqSendPlan,
})
export type RfqSendProposal = z.infer<typeof rfqSendProposal>

declare module './registry' {
  interface ProposalKinds {
    rfq_send: RfqSendProposal
  }
}

registerProposalKind('rfq_send', rfqSendProposal, (s) => ({
  headline: s.headline,
  reasons: s.reasons,
  checks: s.checks,
  confidence: s.confidence,
  unsureAbout: s.unsureAbout ?? null,
  options: s.options ?? null,
  onApproveText: s.onApproveText ?? null,
  kind: 'rfq_send',
  plan: (s.preview as { plan?: unknown } | null)?.plan,
}))
registerActionKind('send_supplier_rfqs', 'rfq_send')
