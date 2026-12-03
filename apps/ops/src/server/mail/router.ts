import 'server-only'
import { startEmailIntake } from '../intake/email-body'
import { watchBankChange } from '../directory/bank-change'
import { opsDb } from '@indus/ops-db'
import type { StoredMailFlags } from '@indus/ops-core'
import { requestAction, requestActionQuietly } from '../assistant/request'
import { isMailPipelineEnabled } from '../assistant/pipeline-switch'
import { markStaleOnInbound } from '../assistant/staleness'
import { handleBounce } from './bounce'
import { emitEvent } from '../../inngest/emit'
import { noteRegistrationRequest } from '../sourcing/rfq-states'

/**
 * The mail pipeline router (S05-T04): which action a mail event starts.
 *
 *   ops/mail.received    live inbound mail → #1 classify. Backfilled and imported mail is never acted on;
 *                        our own sent mail (outbound) is not classified.
 *   ops/mail.classified  business classes → #2 link, and ask_open_copy when an attachment is password-
 *                        protected; an out-of-office reply → ooo_facts; a bounce → handleBounce (S05-T07).
 *                        Not business and phishing are handled where they stand.
 *
 * Downstream hooks by class: create the enquiry (S08), the supplier question (S14), capture the quote (S15), read
 * the client's PO (S22, #24).
 */
const NO_LINK = new Set(['not_business', 'auto_reply', 'bounce', 'phishing', 'unclassified'])

export type RouteResult = { requested: string | null; skipped?: string }

export async function routeReceived(data: {
  messageId: string
  origin?: string
}): Promise<RouteResult> {
  if ((data.origin ?? 'live') !== 'live') return { requested: null, skipped: 'origin' }
  const m = await opsDb.mailMessage.findUnique({
    where: { id: data.messageId },
    select: { id: true, direction: true, origin: true, bodyTextHash: true },
  })
  if (!m) return { requested: null, skipped: 'missing' }
  if (m.direction !== 'inbound') return { requested: null, skipped: 'outbound' }
  if (m.origin !== 'live') return { requested: null, skipped: 'origin' }
  // S06-T01: a reply in a thread makes the open proposals drafted in it stale, switch or not.
  await markStaleOnInbound(m.id)
  // S05-T09: the switch. Off, the message stays unclassified; switching on sorts it with the backlog.
  if (!(await isMailPipelineEnabled())) return { requested: null, skipped: 'pipeline_off' }
  // S19-T07: the website's own alert email (X-Indus-Intake from the configured sender) is linked to the
  // enquiry the intake already made, and skips #1–#4, so a website enquiry is never created twice.
  const { linkWebsiteAlert } = await import('../intake/alert-link')
  const alert = await linkWebsiteAlert(m.id)
  if (alert.linked) return { requested: null, skipped: 'website_alert' }
  const id = await requestAction({
    actionKey: 'classify_mail',
    subjectType: 'mail_message',
    subjectId: m.id,
    trigger: 'mail.received',
    origin: 'live',
    sourceVersion: m.bodyTextHash ?? 1,
  })
  return { requested: id }
}

export async function routeClassified(data: {
  messageId: string
  class?: string
  origin?: string
  actionId?: string
}): Promise<RouteResult & { also?: string[] }> {
  if ((data.origin ?? 'live') !== 'live') return { requested: null, skipped: 'origin' }
  const cls = String(data.class ?? 'unclassified')
  if (cls === 'auto_reply') return routeAutoReply(data.messageId)
  if (cls === 'bounce') {
    const out = await handleBounce(data.messageId, data.actionId ?? null)
    return out.kind === 'skipped'
      ? { requested: null, skipped: `bounce:${out.why}` }
      : { requested: null, also: [`bounce:${out.kind}`] }
  }
  if (NO_LINK.has(cls)) return { requested: null, skipped: 'class' }
  const also = await routeProtectedAttachment(data.messageId)
  // #4 (S08-T06): a live client enquiry is read into an intake now; the Create enquiry card follows once
  // its body and attachments are read (capture → requestEnquiryWhenSettled).
  if (cls === 'client_enquiry') await startEmailIntake(null, data.messageId).catch(() => null)
  // S09-T06 (171b state 5): a client reply in the thread of a regretted enquiry may name new lines. It is read
  // like an enquiry; the Create enquiry card that follows links the new enquiry to the regretted one.
  if (cls === 'client_reply' && (await inRegrettedThread(data.messageId)))
    await startEmailIntake(null, data.messageId).catch(() => null)
  // S09-T07: a client reply in the thread of an enquiry with questions waiting is read against them.
  if (cls === 'client_reply') await requestAnswerMatch(data.messageId)
  // S14-T05 (board 64): a supplier's question on an RFQ is read, pauses its reply-by and is routed (ops.rfq.question).
  if (cls === 'supplier_question')
    await emitEvent({
      name: 'ops/rfq.question.received',
      id: `rfq-question:${data.messageId}`,
      data: { messageId: data.messageId },
    })
  // S15-T03 (#17): a supplier's quote is read into a supplier quote (ops.quote.capture).
  if (cls === 'supplier_quote')
    await emitEvent({
      name: 'ops/quote.capture.requested',
      id: `quote-capture:${data.messageId}`,
      data: { messageId: data.messageId, key: data.messageId },
    })
  // S22-T03 (#24): a client's PO is read and matched to its quotation; never an enquiry (no intake above).
  if (cls === 'client_po')
    await requestActionQuietly({
      actionKey: 'recognise_client_po',
      subjectType: 'mail_message',
      subjectId: data.messageId,
      trigger: 'mail.classified',
      origin: 'live',
      sourceVersion: `mail:${data.messageId}`,
    })
  // S14-T04 (board 141): a supplier asking for portal registration or an NDA on an RFQ → a task for the Owner.
  if (cls.startsWith('supplier_')) await noteRegistrationRequest(data.messageId).catch(() => null)
  // S10-T07 (board 132): mail from a known supplier asking to change bank details blocks payments at once.
  const bankChange = await watchBankChange(data.messageId).catch(() => false)
  const id = await requestAction({
    actionKey: 'link_mail',
    subjectType: 'mail_message',
    subjectId: data.messageId,
    trigger: 'mail.classified',
    origin: 'live',
    sourceVersion: String(data.class),
  })
  const extra = [...(also ? [also] : []), ...(bankChange ? ['bank_change_alert'] : [])]
  return extra.length ? { requested: id, also: extra } : { requested: id }
}

async function requestAnswerMatch(messageId: string): Promise<void> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: {
      bodyTextHash: true,
      thread: {
        select: {
          enquiry: {
            select: {
              id: true,
              _count: { select: { clientQuestions: { where: { status: 'sent' } } } },
            },
          },
        },
      },
    },
  })
  const e = m?.thread.enquiry
  if (!e || !e._count.clientQuestions) return
  await requestAction({
    actionKey: 'match_client_answers',
    subjectType: 'mail_message',
    subjectId: messageId,
    enquiryId: e.id,
    trigger: 'mail.classified',
    origin: 'live',
    sourceVersion: m.bodyTextHash ?? 1,
  })
}

async function inRegrettedThread(messageId: string): Promise<boolean> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: { thread: { select: { enquiry: { select: { stage: true } } } } },
  })
  return m?.thread.enquiry?.stage === 'regretted'
}

/** An out-of-office reply → ooo_facts; an automatic acknowledgement needs nothing. */
async function routeAutoReply(messageId: string): Promise<RouteResult> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: { id: true, flags: true, bodyTextHash: true },
  })
  const kind = ((m?.flags as StoredMailFlags | null) ?? {}).autoReply?.kind
  if (!m || kind !== 'out_of_office') return { requested: null, skipped: 'auto_ack' }
  const id = await requestAction({
    actionKey: 'ooo_facts',
    subjectType: 'mail_message',
    subjectId: m.id,
    trigger: 'mail.classified',
    origin: 'live',
    sourceVersion: m.bodyTextHash ?? 1,
  })
  return { requested: id }
}

/** Board 97 (3): a password-protected attachment on business mail → ask_open_copy (Draft and ask). */
async function routeProtectedAttachment(messageId: string): Promise<string | null> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: { id: true, mailboxId: true, flags: true },
  })
  const files = ((m?.flags as StoredMailFlags | null) ?? {}).passwordProtected ?? []
  if (!m || files.length === 0) return null
  return requestAction({
    actionKey: 'ask_open_copy',
    subjectType: 'mail_message',
    subjectId: m.id,
    trigger: 'mail.password_protected',
    origin: 'live',
    sourceVersion: files.join('|').slice(0, 200),
    mailboxId: m.mailboxId,
  })
}

/** A person's "Draft “Ask sender for an open copy”" (board 97): same action, origin manual. */
export async function askForOpenCopy(messageId: string): Promise<'queued' | 'nothing' | 'failed'> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: {
      id: true,
      mailboxId: true,
      attachments: {
        where: { extractionStatus: 'password_protected' },
        select: { filename: true },
      },
    },
  })
  if (!m || m.attachments.length === 0) return 'nothing'
  const ok = await requestActionQuietly({
    actionKey: 'ask_open_copy',
    subjectType: 'mail_message',
    subjectId: m.id,
    trigger: 'person',
    origin: 'manual',
    sourceVersion: m.attachments
      .map((a) => a.filename)
      .join('|')
      .slice(0, 200),
    mailboxId: m.mailboxId,
  })
  return ok ? 'queued' : 'failed'
}
