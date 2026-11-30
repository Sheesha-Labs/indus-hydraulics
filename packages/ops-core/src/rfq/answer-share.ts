import type { RecipientStatus } from '../state/labels'

/**
 * The client's answer shared back with suppliers (S14-T06, #15, boards 64 and 108). Pure.
 *
 *   buildAnswerBlock   one canonical block for the answered lines — every supplier on a line gets these exact bytes,
 *                      so their prices stay comparable. Lines are named as the supplier saw them (their RFQ position
 *                      and the description as sent), never in the client's words.
 *   recipientsForLine  who hears the answer: every active recipient whose RFQ includes the line (the routing toggle
 *                      "share with all suppliers on the line"), or only those who asked; never one withdrawn,
 *                      regretted or taken off the RFQ
 */
export interface AnswerLine {
  position: number
  description: string
  answerText: string
}

export function buildAnswerBlock(lines: readonly AnswerLine[]): string {
  return [...lines]
    .sort((a, b) => a.position - b.position)
    .map(
      (l) =>
        `Line ${l.position} (${l.description.trim()}): ${l.answerText.trim().replace(/^“|”$/g, '')}`
    )
    .join('\n')
}

export interface ShareRecipient {
  recipientId: string
  status: RecipientStatus
  removed: boolean
  /** The lines on this recipient's RFQ (not dropped). */
  lineIds: readonly string[]
}

const OUT: ReadonlySet<RecipientStatus> = new Set([
  'withdrawn',
  'regretted',
  'bounced',
  'draft',
  'awaiting_approval',
  'scheduled',
])

export function recipientsForLine(
  recipients: readonly ShareRecipient[],
  lineId: string,
  shareWithAllOnLine: boolean,
  askers: readonly string[]
): string[] {
  return recipients
    .filter((r) => !r.removed && !OUT.has(r.status) && r.lineIds.includes(lineId))
    .filter((r) => shareWithAllOnLine || askers.includes(r.recipientId))
    .map((r) => r.recipientId)
}
