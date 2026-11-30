import { z } from 'zod'
import { proposalBase } from './base'
import { registerActionKind, registerProposalKind } from './registry'

/**
 * Follow-ups to the suppliers of one RFQ, in their own threads (S14): chasers (#13, board 138) and the escalation
 * after the last one, RFQ updates after sending (board 139), withdrawals (board 140) and the client's answer shared
 * back (#15, boards 64 and 108). One approval schedules every email with one undo; the drafts were written and
 * identifier-checked before the card. The preview is what the variant panels draw: who gets a message and why, a
 * sample email, what changes when it goes, and for an escalation the choices.
 */
export const rfqMessageRow = z.object({
  recipientId: z.string(),
  outboundId: z.string().nullable(),
  supplierId: z.string(),
  supplier: z.string(),
  to: z.string().max(320),
  /** "Mon 09:00 Osaka = 04:00 Dubai" */
  sendLabel: z.string().max(80),
  passed: z.boolean(),
  reason: z.string().max(300).nullable(),
  /** "Quoted line 2 · revise and add", "Asked line 2 · not yet quoted". */
  note: z.string().max(200).nullable(),
  /** Out of office: the message waits for this date (YYYY-MM-DD). */
  deferredUntil: z.string().nullable(),
  threadId: z.string().nullable(),
})
export type RfqMessageRow = z.infer<typeof rfqMessageRow>

export const rfqMessageSample = z.object({
  from: z.string().max(320),
  to: z.string().max(320),
  cc: z.string().max(400),
  subject: z.string().max(300),
  body: z.string().max(20_000),
})
export type RfqMessageSample = z.infer<typeof rfqMessageSample>

export const escalationPreview = z.object({
  recipientId: z.string(),
  supplierId: z.string(),
  supplier: z.string(),
  phone: z.string().max(60).nullable(),
  /** A verified address found on the supplier's own contact page, if any. */
  alternate: z.object({ email: z.string().max(320), from: z.string().max(320) }).nullable(),
  /** The lines this supplier was asked, "line 5 (P08)". */
  linesLabel: z.string().max(200),
  timeline: z
    .array(
      z.object({
        date: z.string(),
        label: z.string().max(160),
        sub: z.string().max(160).nullable(),
      })
    )
    .max(12),
})
export type EscalationPreview = z.infer<typeof escalationPreview>

export const rfqMessagesPreview = z.object({
  variant: z.enum(['chase', 'escalate', 'change', 'withdraw', 'share']),
  rfqId: z.string().nullable(),
  rfqRef: z.string().nullable(),
  enquiryId: z.string(),
  enquiryRef: z.string(),
  groupName: z.string().nullable(),
  /** The chaser number (chase). */
  n: z.number().int().min(1).max(3).nullable(),
  rows: z.array(rfqMessageRow).max(60),
  sample: rfqMessageSample.nullable(),
  undoMinutes: z.number(),
  allPassed: z.boolean(),
  /** What prompted it: the client email that changed or dropped a line (board 139/140). */
  cause: z
    .object({
      label: z.string().max(160),
      quote: z.string().max(1_000).nullable(),
      href: z.string().max(400).nullable(),
    })
    .nullable(),
  /** RFQs the change does not touch: "Groups P03, P06 are untouched: no message." */
  untouched: z.array(z.string().max(40)).max(40),
  /** Effect lines (board 139 Effect, board 140 Effect). */
  effect: z.array(z.string().max(300)).max(8),
  /** The shared answer, once, exactly as every supplier gets it (share). */
  answer: z.string().max(4_000).nullable(),
  escalation: escalationPreview.nullable(),
})
export type RfqMessagesPreview = z.infer<typeof rfqMessagesPreview>

export const rfqMessagesProposal = proposalBase.extend({
  kind: z.literal('rfq_messages'),
  messages: rfqMessagesPreview,
})
export type RfqMessagesProposal = z.infer<typeof rfqMessagesProposal>

declare module './registry' {
  interface ProposalKinds {
    rfq_messages: RfqMessagesProposal
  }
}

registerProposalKind('rfq_messages', rfqMessagesProposal, (s) => ({
  headline: s.headline,
  reasons: s.reasons,
  checks: s.checks,
  confidence: s.confidence,
  unsureAbout: s.unsureAbout ?? null,
  options: s.options ?? null,
  onApproveText: s.onApproveText ?? null,
  kind: 'rfq_messages',
  messages: (s.preview as { messages?: unknown } | null)?.messages,
}))
for (const key of [
  'chase_suppliers',
  'rfq_change_followup',
  'withdraw_rfq',
  'share_client_answers',
])
  registerActionKind(key, 'rfq_messages')
