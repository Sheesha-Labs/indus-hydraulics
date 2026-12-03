import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { opsDb } from '@indus/ops-db'
import { emitEvent } from '../../inngest/emit'
import { TX_OPTIONS } from '../../lib/tx-options'
import { recountMailCounters } from '../mail/counters'
import { getSetting } from '../settings/get'
import { processIntakeEvent } from './process'

/**
 * The website's alert email (S19-T07, 08-map-integrations §7.3, ADR-23). In the dark run ('both') the storefront
 * still emails every enquiry to sales@, with `X-Indus-Intake: <outbox id>`. Without this step #4 would read that
 * email and create the same enquiry a second time.
 *
 * A deterministic pre-step before #1 classification (server/mail/router.ts routeReceived): when a live inbound
 * message carries the header with a UUID AND comes from a sender in `intake.sources.alertSenders`, the outbox row
 * is processed first if it has not been (idempotent), and the message is linked to the submission's enquiry or
 * call-back (linkedBy rule), classified client_enquiry · Sure · handled, and skips #1–#4. Its attachments stay mail
 * attachments (they are the files the intake already copied). The website intake batch takes the copy in the
 * client mailbox (sales@) as its source, so a question to the visitor (#7) goes out in that thread: the alert is
 * sent to sales@ and purchase@ alike, and client mail never leaves from purchase@ (§8.5). The purchase@ copy is
 * linked and handled the same way but never becomes the batch's source.
 *
 * The backlog run after the pipeline switch is turned on (assistant/pipeline-switch.ts) calls this too.
 *
 *   no header, a header that is not a UUID, or another sender (a spoofed header)  → normal classification
 *   the outbox has no such row                                                    → normal classification + Sentry
 *
 * (decision) No new MailClass "website_alert": the class list is the classifier's vocabulary, and a class the
 * model can choose must never mean "trust this mail". The alert gets the labels a linked client enquiry gets.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type AlertLink =
  | { linked: false; why: 'no_header' | 'not_uuid' | 'sender' | 'no_outbox_row' | 'not_inbound' }
  | {
      linked: true
      submissionId: string
      enquiryId: string | null
      callbackRequestId: string | null
    }

export async function linkWebsiteAlert(messageId: string): Promise<AlertLink> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: {
      id: true,
      direction: true,
      fromAddress: true,
      headerFlags: true,
      threadId: true,
      mailbox: { select: { role: true } },
    },
  })
  if (!m || m.direction !== 'inbound') return { linked: false, why: 'not_inbound' }
  const header = (m.headerFlags as { xIndusIntake?: unknown } | null)?.xIndusIntake
  if (typeof header !== 'string' || !header) return { linked: false, why: 'no_header' }
  if (!UUID.test(header)) return { linked: false, why: 'not_uuid' }
  const senders = (await getSetting('intake.sources')).alertSenders
  if (!senders.includes(m.fromAddress.trim().toLowerCase())) return { linked: false, why: 'sender' }

  const out = await processIntakeEvent(header.toLowerCase())
  if (out.status === 'missing') {
    Sentry.captureMessage('website alert email names an intake event that does not exist', {
      level: 'warning',
      tags: { mail_message: m.id },
    })
    return { linked: false, why: 'no_outbox_row' }
  }
  const sub = await opsDb.websiteSubmission.findUnique({
    where: { deliveryId: header.toLowerCase() },
    select: { id: true, enquiryId: true, callbackRequestId: true },
  })
  if (!sub) return { linked: false, why: 'no_outbox_row' }

  await opsDb.$transaction(async (tx) => {
    if (sub.enquiryId)
      await tx.mailLink.upsert({
        where: {
          messageId_subjectType_subjectId: {
            messageId: m.id,
            subjectType: 'enquiry',
            subjectId: sub.enquiryId,
          },
        },
        create: {
          messageId: m.id,
          enquiryId: sub.enquiryId,
          subjectType: 'enquiry',
          subjectId: sub.enquiryId,
          linkedBy: 'rule',
          confidence: 'sure',
        },
        update: { removedAt: null },
      })
    if (sub.callbackRequestId)
      await tx.mailLink.upsert({
        where: {
          messageId_subjectType_subjectId: {
            messageId: m.id,
            subjectType: 'callback_request',
            subjectId: sub.callbackRequestId,
          },
        },
        create: {
          messageId: m.id,
          enquiryId: sub.enquiryId,
          subjectType: 'callback_request',
          subjectId: sub.callbackRequestId,
          linkedBy: 'rule',
          confidence: 'sure',
        },
        update: { removedAt: null },
      })
    await tx.mailMessage.update({
      where: { id: m.id },
      data: { classification: 'client_enquiry', confidence: 'sure', handledState: 'handled' },
    })
    if (sub.enquiryId) {
      await tx.mailThread.updateMany({
        where: { id: m.threadId, enquiryId: null },
        data: { enquiryId: sub.enquiryId },
      })
      // The visitor's thread for #7 and every later reply: only the client mailbox's copy.
      if (m.mailbox.role === 'client')
        await tx.intakeBatch.updateMany({
          where: { enquiryId: sub.enquiryId, source: 'website', mailMessageId: null },
          data: { mailMessageId: m.id },
        })
    }
  }, TX_OPTIONS)

  if (sub.enquiryId)
    await emitEvent({
      name: 'ops/mail.linked',
      id: `mail-linked:${m.id}:website`,
      data: {
        messageId: m.id,
        actionId: null,
        subjectType: 'enquiry',
        subjectId: sub.enquiryId,
        enquiryId: sub.enquiryId,
      },
    })
  await recountMailCounters()
  return {
    linked: true,
    submissionId: sub.id,
    enquiryId: sub.enquiryId,
    callbackRequestId: sub.callbackRequestId,
  }
}
