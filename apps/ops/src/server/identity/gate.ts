import 'server-only'
import { audienceForKind, type CheckDirection } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { registerIdentifierHook, type GateHookInput } from '../mail-send/hooks'
import { raiseNotification } from '../notify/raise'
import { contentHash, runFor } from './check'
import { notifyKey } from '../notify/resolvers'

/**
 * The identifier check at send time (S12-T01b, ADR-13, CLAUDE.md §10.3): the send worker's step 10. The hash is
 * recomputed from the queued row — subject, both bodies, To and Cc, each attachment's file name and the sha256 of
 * the stored file — so a message edited after its check (a word of the body, a swapped attachment, a new Cc) has
 * no run for its hash and stops. Nothing is resent automatically (ADR-07).
 *
 *   RUN_REQUIRED_KINDS   kinds whose drafts store an identifier_check_run (S12: supplier RFQs). A later sprint adds
 *                        its kind here when its drafts store runs (chasers S14, quotations S17 …).
 *   other supplier-bound kinds keep the S10 rule until then: the row's stored deterministic check must have passed.
 */
export const RUN_REQUIRED_KINDS: ReadonlySet<string> = new Set([
  'supplier_rfq',
  // S14: follow-ups in the supplier's RFQ thread store a run for their exact bytes (server/sourcing/followups.ts).
  'supplier_chaser',
  'supplier_rfq_change',
  'supplier_rfq_withdrawal',
  'client_answer_share',
])

export const IDENTIFIER_STOP_REASON = 'identifier_check_missing_or_failed'

export function directionForKind(kind: string): CheckDirection | null {
  const a = audienceForKind(kind)
  if (a === 'supplier' || a === 'forwarder') return 'to_supplier'
  if (a === 'client') return 'to_client'
  return null
}

export async function identifierGate(
  input: GateHookInput
): Promise<{ passed: boolean; reason?: string }> {
  const direction = directionForKind(input.kind)
  if (!direction) return { passed: true }
  const row = await opsDb.outboundEmail.findUnique({
    where: { id: input.outboundId },
    select: {
      subject: true,
      bodyText: true,
      bodyHtml: true,
      toAddresses: true,
      ccAddresses: true,
      identifierCheck: true,
      enquiryId: true,
      companyId: true,
      attachments: {
        orderBy: { position: 'asc' },
        select: { filename: true, file: { select: { sha256: true } } },
      },
    },
  })
  if (!row) return { passed: false, reason: IDENTIFIER_STOP_REASON }

  if (!RUN_REQUIRED_KINDS.has(input.kind)) {
    // Not yet run-backed: client-bound kinds have their own S09 gate; supplier-bound ones need the stored pass.
    if (direction === 'to_client') return { passed: true }
    const stored = row.identifierCheck as { passed?: unknown } | null
    return stored?.passed === true
      ? { passed: true }
      : { passed: false, reason: IDENTIFIER_STOP_REASON }
  }

  const hash = contentHash({
    subject: row.subject,
    bodyText: row.bodyText,
    bodyHtml: row.bodyHtml,
    to: row.toAddresses,
    cc: row.ccAddresses,
    attachments: row.attachments.map((a) => ({ fileName: a.filename, sha256: a.file.sha256 })),
  })
  const run = await runFor(hash, direction)
  if (run && (run.passed || run.overridden)) return { passed: true }

  await raiseNotification({
    event: 'action_failed',
    severity: 'warning',
    title: 'Identifier check did not pass for this exact message',
    body: run
      ? 'Not sent: the check found something that identifies the other party. Open the draft, change it and run the check again.'
      : 'Not sent: this exact message was never checked (it changed after its check). Run the check again from the draft.',
    dedupeKey: notifyKey('identifier_gate', input.outboundId),
    subjectType: row.enquiryId ? 'enquiry' : 'company',
    subjectId: row.enquiryId ?? row.companyId ?? input.outboundId,
    audience: 'all',
  })
  return { passed: false, reason: IDENTIFIER_STOP_REASON }
}

let registered = false
/** Called once where the send function loads (inngest/mail/send.ts). */
export function registerIdentifierGate(): void {
  if (registered) return
  registerIdentifierHook(identifierGate)
  registered = true
}
