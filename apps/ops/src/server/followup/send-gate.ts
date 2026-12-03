import 'server-only'
import { findValidityChase } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { registerGateCheck, type GateHookInput } from '../mail-send/hooks'

/**
 * The third "never chase validity" check (S22-T01): the exact text of a follow-up email at the moment it would
 * leave. A follow-up whose body talks about the quotation's validity or expiry, or presses with a deadline, is
 * stopped with the reason `validity_chase`.
 */
export async function validityChaseCheck(i: GateHookInput): Promise<string | null> {
  if (i.kind !== 'follow_up') return null
  const row = await opsDb.outboundEmail.findUnique({
    where: { id: i.outboundId },
    select: { bodyText: true },
  })
  if (!row?.bodyText) return null
  return findValidityChase(row.bodyText).length ? 'validity_chase' : null
}

/** Called once where the send function loads (inngest/mail/send.ts). */
export function registerFollowUpGate(): void {
  registerGateCheck('validity_chase', validityChaseCheck)
}
