import { buildFollowUpEmail, textBlock } from './followups'

/** Test helper: an answer share built the way the server builds it (S14-T06). */
export function buildAnswerFollowUp(salutation: string, block: string) {
  return buildFollowUpEmail({
    subjectTemplate: 'RE: {original_subject}',
    bodyTemplate:
      '{salutation}\n\nFurther to your question on our RFQ {rfq_ref}, please note:\n\n{answer_block}\n\n{requote_line}',
    originalSubject: 'RFQ IH-RFQ-2609-P07 — Gate valves',
    values: { salutation, rfq_ref: 'IH-RFQ-2609-P07' },
    tables: { answer_block: textBlock(block) },
    optional: ['requote_line'],
  })
}
