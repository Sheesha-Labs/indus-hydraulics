import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { fillTemplate, formatDecimal, proposedMessageId, replyReferences } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { emitEvent, emitEventOrThrow } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { issueVersion } from '../documents/issue'
import {
  createShareLinkTx,
  linkExpiryDays,
  linksEnabled,
  markReplaced,
  publicOrigin,
  signLink,
  withdrawLinkTx,
} from '../documents/links'
import { enquiryDenyList, scanClientBound } from '../identity/client-bound'
import { clientThread } from '../enquiry/client-thread'
import { walkEnquiryTo } from '../enquiry/transition'
import { replySubject } from '../mail/reply'
import { undoSend } from '../mail-send/undo'
import { allocate, release } from '../numbering/allocate'
import { allocateRevision } from '../numbering/revision'
import { stopFollowUps } from '../followup/pause'
import { onPartialSent } from './partial'
import { getSetting, getSettings } from '../settings/get'
import { ZOHO_PUSH_REQUESTED } from '../zoho/push'
import { NUMBERING_UNSEEDED, runQuotationChecks, type QuotationChecks } from './checks'
import { quotationDocument, type TermsDiffer } from './document'
import { changeDocumentStatus } from '../documents/status'

/**
 * #20 Send quotation (S17-T04, board 157; ADR-07, ADR-11, ADR-15). Locked Draft and ask: only the Owner approves,
 * never batched, from sales@ in the client's thread after the undo window.
 *
 *   sendInputs        the cover email from the `quotation_cover` template filled by code (no model), the thread,
 *                     the next free number, the checks and their hard blocks
 *   scheduleSend…     on approval: Tx1 allocates INDUS/Q in the transaction that approves the quotation, snapshots
 *                     its deviations and terms and schedules the email; then the PDF is rendered and issued outside
 *                     any transaction (its SHA-256 stored) and attached in issueVersion's own transaction; only then
 *                     is the send requested. A render failure holds the email (never sent without its PDF); the
 *                     number stays allocated until Undo
 *   undo…             inside the window: the email is cancelled, the quotation returns to draft with every edit kept,
 *                     the number is released, the issued file is voided (kept for audit, never served) and the
 *                     online link withdrawn ("quotation undone")
 *   S18-T07           Tx1 also makes the document row (no version yet), the online link when the card's "View
 *                     online link" is on (its URL replaces ONLINE_LINK_MARK in the email) and, for a revision,
 *                     marks the previous quotation's links replaced
 *   onSent…           once it has left: quotation sent, document sent, enquiry Quoted, follow-up date, label
 */
export interface SendInputs {
  quotationId: string
  version: number
  enquiryId: string
  enquiryRef: string
  clientName: string
  clientId: string | null
  contactId: string | null
  number: string | null
  /** The next free number (shown in the email until approval), or null while unseeded. */
  nextNumber: string | null
  mailbox: { id: string; address: string } | null
  to: string | null
  inThread: boolean
  threadId: string | null
  rfcMessageId: string | null
  referencesRfcIds: string[]
  subject: string
  body: string
  /**
   * S18-T07: the body without the online-link sentence (the card's "View online link" switch off), or null when the
   * cover template has no {online_link_sentence} (then there is no switch and no link).
   */
  bodyOff: string | null
  /** The switch's default: `links.share_defaults.quotation`. */
  onlineDefault: boolean
  missing: string[]
  fileName: string
  currency: string
  total: string
  vat: string
  linesPriced: number
  linesTotal: number
  toFollow: number[]
  deadline: string | null
  checks: QuotationChecks
}

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const fmtDay = (d: Date) => DAY.format(d).replace('Sept', 'Sep')
const PREVIEW = 'INDUS/Q · next free'
/**
 * S18-T07: where the online link goes in the cover email until approval makes it. The approving transaction creates
 * the link and puts its URL here; an approved body without this mark (the switch off, or edited away) gets no link.
 */
export const ONLINE_LINK_MARK = '[online link, made when you approve]'
const OPTIONAL_SENTENCES = ['to_follow_sentence', 'online_link_sentence'] as const

export function fileNameFor(number: string | null): string {
  return `${(number ?? 'INDUS-Q-draft').replace(/\//g, '-')}.pdf`
}

export async function sendInputs(quotationId: string, now = new Date()): Promise<SendInputs> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      id: true,
      version: true,
      number: true,
      currency: true,
      total: true,
      vatAmount: true,
      validityDays: true,
      validUntil: true,
      clientId: true,
      client: { select: { name: true } },
      enquiry: { select: { id: true, ref: true, deadline: true, title: true } },
      lines: { orderBy: { position: 'asc' }, select: { lineNo: true, status: true } },
      kind: true,
      supersedes: { select: { number: true } },
      supplementaryOf: { select: { number: true } },
    },
  })
  // S23: a revision or a supplementary has its own one-line cover; the main cover when that is not seeded.
  const coverKey =
    q.kind === 'revision'
      ? 'client_revision_cover'
      : q.kind === 'supplementary'
        ? 'client_supplementary_cover'
        : 'quotation_cover'
  const covers = await opsDb.emailTemplate.findMany({
    where: { key: { in: [coverKey, 'quotation_cover'] } },
    select: { key: true, subjectTemplate: true, bodyTemplate: true },
  })
  const [thread, template, owner] = [
    await clientThread(q.enquiry.id),
    covers.find((c) => c.key === coverKey) ??
      covers.find((c) => c.key === 'quotation_cover') ??
      null,
    await opsDb.user.findFirst({
      where: { role: 'owner', status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { name: true },
    }),
  ]
  const doc = await quotationDocument(quotationId)
  const nextNumber = q.number ? null : (doc.numberShown?.replace(' · next free', '') ?? null)
  const shown = q.number ?? nextNumber ?? PREVIEW
  const priced = q.lines.filter((l) => l.status === 'priced').length
  const toFollow = q.lines.filter((l) => l.status === 'price_to_follow').map((l) => l.lineNo)
  const until = q.validUntil ?? new Date(now.getTime() + q.validityDays * 86_400_000)
  const vars: Record<string, string | null> = {
    contact_first_name: thread.contact?.firstName ?? null,
    original_subject:
      (thread.source?.subject || q.enquiry.title || '').replace(/^(re|aw|fw|fwd):\s*/i, '') || null,
    quotation_number: shown,
    line_summary:
      priced === q.lines.length ? `all ${priced} lines` : `${priced} of ${q.lines.length} lines`,
    to_follow_sentence: toFollow.length
      ? ` Line${toFollow.length === 1 ? '' : 's'} ${toFollow.join(', ')} will follow as a separate quotation.`
      : '',
    valid_until: fmtDay(until),
    owner_name: owner?.name ?? null,
    online_link_sentence: '',
    supersedes_number: q.supersedes?.number ?? '',
    supplementary_of_number: q.supplementaryOf?.number ?? '',
  }
  // contact_first_name falls back to a polite salutation; the optional sentences may be empty; the others are required.
  const missing = Object.entries(vars)
    .filter(([k, v]) => v === null && k !== 'contact_first_name')
    .map(([k]) => k.replace(/_/g, ' '))
  // S18-T07: offered only when the template has the sentence and client links can be signed.
  const hasOnline = !!template?.bodyTemplate.includes('{online_link_sentence}') && linksEnabled()
  const filled = {
    ...vars,
    contact_first_name: vars.contact_first_name ?? 'Sir or Madam',
    online_link_sentence: hasOnline
      ? `\n\nYou can also view and accept it online: ${ONLINE_LINK_MARK}`
      : '',
  } as Record<string, string>
  // Optional sentences may be empty (every line priced; the online link off): an empty one is left out, never
  // reported missing (fillTemplate keeps a placeholder whose value is empty).
  const fill = (values: Record<string, string>) =>
    fillTemplate(
      OPTIONAL_SENTENCES.reduce(
        (t, k) => (values[k] === '' ? t.split(`{${k}}`).join('') : t),
        template!.bodyTemplate
      ),
      values
    )
  const filledBody = template ? fill(filled) : null
  const body = filledBody?.text ?? ''
  const bodyOff = template && hasOnline ? fill({ ...filled, online_link_sentence: '' }).text : null
  const [shareDefaults] = await getSettings(['links.share_defaults'] as const)
  for (const m of filledBody?.missing ?? [])
    if (!missing.includes(m)) missing.push(m.replace(/_/g, ' '))
  const subject = thread.source
    ? replySubject(thread.source.subject)
    : `Quotation ${shown} · ${q.enquiry.title}`
  if (!template) missing.push('the quotation_cover template')
  const fileName = fileNameFor(q.number ?? nextNumber)
  const to = thread.contact?.email ?? thread.source?.to ?? null
  if (!to) missing.push('the client contact’s email')
  const checks = await runQuotationChecks(quotationId, {
    doc,
    email: { subject, body, missing, inThread: !!thread.source?.inSales, to },
    fileName,
  })
  return {
    quotationId: q.id,
    version: q.version,
    enquiryId: q.enquiry.id,
    enquiryRef: q.enquiry.ref,
    clientName: q.client?.name ?? 'the client',
    clientId: q.clientId,
    contactId: thread.contact?.id ?? null,
    number: q.number,
    nextNumber,
    mailbox: thread.mailbox,
    to,
    inThread: !!thread.source?.inSales,
    threadId: thread.source?.inSales ? thread.source.threadId : null,
    rfcMessageId: thread.source?.inSales ? thread.source.rfcMessageId : null,
    referencesRfcIds: thread.source?.inSales ? thread.source.referencesRfcIds : [],
    subject,
    body,
    bodyOff,
    onlineDefault: hasOnline && shareDefaults.quotation,
    missing,
    fileName,
    currency: q.currency,
    total: formatDecimal(q.total.toString(), 2).digits,
    vat: q.vatAmount.toString(),
    linesPriced: priced,
    linesTotal: q.lines.length,
    toFollow,
    deadline: q.enquiry.deadline ? fmtDay(q.enquiry.deadline) : null,
    checks,
  }
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const textToHtml = (t: string) =>
  t
    .split('\n\n')
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('')

/** Approval of the #20 card: number, document, attachment, then the send request. */
export async function scheduleQuotationSend(i: {
  actionId: string
  version: number
  basisHash: string | null
  decidedById: string
  now: Date
  quotationId: string
}): Promise<{ outboundIds: string[]; undoUntil: string }> {
  const action = await opsDb.assistantAction.findUniqueOrThrow({
    where: { id: i.actionId },
    select: { preview: true, effectivePayload: true },
  })
  const preview = (action.preview ?? {}) as {
    to?: string[]
    cc?: string[]
    subject?: string
    text?: string
  }
  const edit = (action.effectivePayload ?? {}) as {
    to?: string[]
    cc?: string[]
    subject?: string
    body?: string
  }
  const inputs = await sendInputs(i.quotationId, i.now)
  if (inputs.checks.blocks.length) throw new SafeError(inputs.checks.blocks[0]!.text)
  if (!inputs.mailbox) throw new SafeError('Waiting for sales@: connect the mailbox first.')
  const { sendWindowMinutes } = await getSetting('undo')
  const undoUntil = new Date(i.now.getTime() + sendWindowMinutes * 60_000)
  const doc0 = await quotationDocument(i.quotationId)
  const q0 = await opsDb.quotation.findUniqueOrThrow({
    where: { id: i.quotationId },
    select: {
      validityDays: true,
      revision: true,
      kind: true,
      baseNumber: true,
      enquiryId: true,
      supersedes: { select: { documentId: true } },
    },
  })
  // S23-T02: a revision keeps its base number and takes -R<n> (ADR-15); everything else allocates a new base.
  const asRevision = q0.kind === 'revision' && q0.baseNumber !== null && q0.revision > 1
  // S18-T07: read before the transaction (the pool holds one connection): the link's expiry and origin.
  const [expiryDays, origin] = await Promise.all([linkExpiryDays(), publicOrigin()])
  const today = i.now.toISOString().slice(0, 10)
  // The exact text this person approves (after edits): no supplier name, cost or margin (ADR-13).
  {
    const deny = await enquiryDenyList(q0.enquiryId)
    const s = scanClientBound(
      `${edit.subject ?? preview.subject ?? inputs.subject}\n${edit.body ?? preview.text ?? inputs.body}`,
      deny
    )
    const hits = [...s.identity, ...s.money.filter((m) => m.kind === 'margin')]
    if (hits.length)
      throw new SafeError(
        `The email names a supplier, a cost or a margin: ${[...new Set(hits.map((h) => `“${h.term}”`))].slice(0, 3).join(', ')}.`
      )
  }

  // Tx1: the number, the approval, the snapshots and the scheduled email, together or not at all.
  let tx1: { number: string; outboundId: string; documentId: string }
  try {
    tx1 = await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'user', id: i.decidedById })
      const cur = await tx.quotation.findUniqueOrThrow({
        where: { id: i.quotationId },
        select: { status: true, version: true },
      })
      if (cur.status !== 'draft' && cur.status !== 'awaiting_approval')
        throw new SafeError('This quotation is no longer a draft.')
      if (cur.version !== inputs.version)
        throw new SafeError('The quotation changed after this card was built; redraft it.')
      const n = asRevision
        ? await allocateRevision(tx, {
            base: q0.baseNumber!,
            revision: q0.revision,
            quotationId: i.quotationId,
          })
        : await allocate(tx, 'quotation', '', { type: 'quotation', id: i.quotationId })
      // The card showed the next free number, or the placeholder while unseeded: the email takes the real one.
      const swap = (s: string): string =>
        [inputs.nextNumber, PREVIEW].reduce<string>(
          (t, from) => (from ? t.split(from).join(n.formatted) : t),
          s
        )
      const subject = swap(edit.subject ?? preview.subject ?? inputs.subject)
      let body = swap(edit.body ?? preview.text ?? inputs.body)
      // S18-T07: the document row exists from this transaction on (no version yet: its link shows "Preparing your
      // PDF" until the issued file is stored). After an Undo the number comes back with its voided document.
      // A released number can come back to ANOTHER quotation (Undo on one, approval of the next): its voided row
      // is taken over (never served; its old version stays as history) rather than a second row with that number.
      const voided = await tx.document.findFirst({
        where: { kind: 'quotation', number: n.formatted, status: 'void' },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      })
      const documentId = voided
        ? (await changeDocumentStatus(tx, {
            documentId: voided.id,
            to: 'draft',
            ctx: { reuseReleasedNumber: true },
            data: {
              subjectType: 'quotation',
              subjectId: i.quotationId,
              enquiryId: q0.enquiryId,
              companyId: inputs.clientId,
            },
          }),
          voided.id)
        : (
            await tx.document.create({
              data: {
                kind: 'quotation',
                direction: 'produced',
                number: n.formatted,
                revision: q0.revision,
                status: 'draft',
                subjectType: 'quotation',
                subjectId: i.quotationId,
                enquiryId: q0.enquiryId,
                companyId: inputs.clientId,
                currentVersion: 0,
              },
              select: { id: true },
            })
          ).id
      const actor = { kind: 'user' as const, id: i.decidedById }
      if (body.includes(ONLINE_LINK_MARK)) {
        const l = await createShareLinkTx(tx, {
          kind: 'quotation',
          documentId,
          expiresInDays: expiryDays,
          by: actor,
          enquiryId: q0.enquiryId,
          now: i.now,
        })
        body = body.split(ONLINE_LINK_MARK).join(`${origin}${l.pathPrefix}/${signLink(l)}`)
      }
      // A revision (R2) replaces the previous quotation's online links: their page shows "replaced by" this one.
      if (q0.supersedes?.documentId)
        await markReplaced(tx, q0.supersedes.documentId, documentId, actor)
      await tx.quotation.update({ where: { id: i.quotationId }, data: { documentId } })
      const devs = await tx.deviation.findMany({
        where: { enquiryLine: { enquiryId: q0.enquiryId }, status: 'accepted' },
        orderBy: [{ enquiryLine: { no: 'asc' } }, { createdAt: 'asc' }],
        select: {
          id: true,
          printText: true,
          field: true,
          asked: true,
          offered: true,
          enquiryLine: { select: { no: true } },
        },
      })
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: i.decidedById },
          actionId: i.actionId,
          enquiryId: q0.enquiryId,
          subjectType: 'quotation',
          subjectId: i.quotationId,
          changes: [
            { field: 'status', before: cur.status, after: 'approved', kind: 'status' },
            { field: 'number', before: null, after: n.formatted, kind: 'documents' },
          ],
          note: `Approved ${n.formatted}`,
        },
        async (t) => {
          await t.quotation.update({
            where: { id: i.quotationId },
            data: {
              status: 'approved',
              baseNumber: asRevision ? q0.baseNumber : Number(n.value),
              number: n.formatted,
              approvedById: i.decidedById,
              approvedAt: i.now,
              approvalActionId: i.actionId,
              quotationDate: new Date(`${today}T00:00:00Z`),
              validUntil: new Date(Date.parse(`${today}T00:00:00Z`) + q0.validityDays * 86_400_000),
              basisHash: i.basisHash,
            },
          })
          await t.quotationDeviation.deleteMany({ where: { quotationId: i.quotationId } })
          await t.quotationTerm.deleteMany({ where: { quotationId: i.quotationId } })
          if (devs.length)
            await t.quotationDeviation.createMany({
              data: devs.map((d, k) => ({
                quotationId: i.quotationId,
                deviationId: d.id,
                text:
                  d.printText ?? `Line ${d.enquiryLine.no}: ${d.field}: ${d.asked} → ${d.offered}`,
                position: k + 1,
              })),
            })
          const terms = doc0.terms.terms.filter((t0) => !t0.error)
          if (terms.length)
            await t.quotationTerm.createMany({
              data: terms.map((t0, k) => ({
                quotationId: i.quotationId,
                category: t0.category,
                text: t0.text,
                differsFromClientRfq: t0.category === 'payment' && doc0.terms.differs.length > 0,
                position: k + 1,
              })),
            })
        }
      )
      const o = await tx.outboundEmail.create({
        data: {
          channel: 'gmail',
          kind: 'quotation',
          mailboxId: inputs.mailbox!.id,
          threadId: inputs.threadId,
          inReplyToRfcId: inputs.rfcMessageId,
          referencesRfcIds: inputs.rfcMessageId
            ? replyReferences(inputs.referencesRfcIds, inputs.rfcMessageId)
            : [],
          toAddresses: edit.to ?? preview.to ?? (inputs.to ? [inputs.to] : []),
          ccAddresses: edit.cc ?? preview.cc ?? [],
          bccAddresses: [],
          subject,
          bodyHtml: textToHtml(body),
          bodyText: body,
          status: 'scheduled',
          undoUntil,
          idempotencyKey: `${i.actionId}:${i.version}`,
          approvedById: i.decidedById,
          approvedAt: i.now,
          basisHash: i.basisHash,
          actionId: i.actionId,
          enquiryId: q0.enquiryId,
          companyId: inputs.clientId,
          contactId: inputs.contactId,
          subjectType: 'quotation',
          subjectId: i.quotationId,
          createdById: i.decidedById,
        },
        select: { id: true },
      })
      await tx.outboundEmail.update({
        where: { id: o.id },
        data: { proposedRfcMessageId: proposedMessageId(o.id) },
      })
      return { number: n.formatted, outboundId: o.id, documentId }
    }, TX_OPTIONS)
  } catch (e) {
    if (e instanceof Error && /not seeded/.test(e.message)) throw new SafeError(NUMBERING_UNSEEDED)
    throw e
  }

  // Outside any transaction: the PDF with its real number, stored with its SHA-256, attached in the same write.
  const attach = async (tx: Prisma.TransactionClient, documentId: string) => {
    const v = await tx.documentVersion.findFirstOrThrow({
      where: { documentId, fileId: { not: null } },
      orderBy: { version: 'desc' },
      select: { id: true, fileId: true },
    })
    await tx.outboundAttachment.create({
      data: {
        outboundId: tx1.outboundId,
        fileId: v.fileId!,
        filename: fileNameFor(tx1.number),
        documentId,
        position: 0,
      },
    })
    await tx.documentVersion.update({
      where: { id: v.id },
      data: { sentOutboundId: tx1.outboundId },
    })
    const q = await tx.quotation.update({
      where: { id: i.quotationId },
      data: { documentId },
      select: { termsDiffer: true },
    })
    // S17-T08: the client's own price schedule, filled from these prices, goes beside the PDF.
    const schedule = ((q.termsDiffer ?? {}) as TermsDiffer).priceSchedule
    if (schedule?.filledFileId)
      await tx.outboundAttachment.create({
        data: {
          outboundId: tx1.outboundId,
          fileId: schedule.filledFileId,
          filename: schedule.filledName ?? 'Price schedule (Indus).xlsx',
          position: 1,
        },
      })
  }
  try {
    const doc = await quotationDocument(i.quotationId, { number: tx1.number, date: today })
    const issue = {
      kind: 'quotation' as const,
      data: doc.data,
      number: tx1.number,
      revision: q0.revision,
      enquiryId: q0.enquiryId,
      companyId: inputs.clientId,
      currency: inputs.currency,
      signerId:
        (
          await opsDb.user.findFirst({
            where: { role: 'owner', status: 'active' },
            select: { id: true },
          })
        )?.id ?? null,
      actor: { kind: 'user' as const, id: i.decidedById },
      now: i.now,
    }
    // The document row was made in Tx1 (S18-T07): this stores its first (or, after an Undo, next) version.
    await issueVersion(tx1.documentId, issue, { inTransaction: attach })
  } catch (error) {
    Sentry.withScope((scope) => {
      scope.setTag('step', 'quotation-render')
      Sentry.captureException(error)
    })
    await opsDb.outboundEmail.updateMany({
      where: { id: tx1.outboundId, status: 'scheduled' },
      data: { status: 'held', failureReason: 'render_failed' },
    })
    return { outboundIds: [tx1.outboundId], undoUntil: undoUntil.toISOString() }
  }
  await emitEventOrThrow({
    name: 'ops/mail.send.requested',
    id: `send:${tx1.outboundId}`,
    data: {
      outboundId: tx1.outboundId,
      mailboxId: inputs.mailbox.id,
      undoUntil: undoUntil.toISOString(),
    },
  })
  return { outboundIds: [tx1.outboundId], undoUntil: undoUntil.toISOString() }
}

/**
 * Undo inside the window: nothing left the building, so the number goes back. Edits on the quotation are kept and
 * its version does not move, so the card that returns can be approved again and takes the same number.
 */
export async function undoQuotationSend(
  actionId: string,
  by: { id: string } | null,
  now = new Date()
) {
  const rows = await opsDb.outboundEmail.findMany({
    where: { actionId, kind: 'quotation' },
    select: { id: true, status: true, subjectId: true },
  })
  for (const r of rows.filter((x) =>
    ['scheduled', 'held', 'waiting_for_mailbox'].includes(x.status)
  )) {
    const res = await undoSend(r.id, { now: () => now })
    if (!res.success) throw new SafeError(res.error)
  }
  const quotationId = rows[0]?.subjectId
  if (!quotationId) return
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, by ? { kind: 'user', id: by.id } : { kind: 'system' })
    const q = await tx.quotation.findUniqueOrThrow({
      where: { id: quotationId },
      select: { number: true, status: true, enquiryId: true, documentId: true, kind: true },
    })
    if (q.status !== 'approved' || !q.number) return
    const outbound = await tx.outboundEmail.findFirst({
      where: { actionId, kind: 'quotation' },
      orderBy: { createdAt: 'desc' },
      select: { status: true },
    })
    await release(tx, 'quotation', q.number, { outboundStatus: outbound?.status ?? null })
    await writeTracked(
      tx,
      {
        actor: by ? { kind: 'user', id: by.id } : { kind: 'system' },
        actionId,
        enquiryId: q.enquiryId,
        subjectType: 'quotation',
        subjectId: quotationId,
        changes: [
          { field: 'status', before: 'approved', after: 'draft', kind: 'status' },
          { field: 'number', before: q.number, after: null, kind: 'documents' },
        ],
        note: `Undone · ${q.number} released`,
      },
      async (t) => {
        await t.quotation.update({
          where: { id: quotationId },
          data: {
            status: 'draft',
            number: null,
            // A revision keeps its base (it was set when drafted); a new quotation gives its number back.
            ...(q.kind === 'revision' ? {} : { baseNumber: null }),
            approvedById: null,
            approvedAt: null,
            approvalActionId: null,
            quotationDate: null,
            validUntil: null,
            documentId: null,
          },
        })
        await t.quotationDeviation.deleteMany({ where: { quotationId } })
        await t.quotationTerm.deleteMany({ where: { quotationId } })
        if (q.documentId)
          await changeDocumentStatus(t, {
            documentId: q.documentId,
            to: 'void',
            ctx: { withinUndo: true },
          })
      }
    )
    // S18-T07: nothing left the building, so neither does the online link.
    if (q.documentId)
      for (const l of await tx.shareLink.findMany({
        where: { documentId: q.documentId, status: 'active' },
        select: { id: true },
      }))
        await withdrawLinkTx(
          tx,
          l.id,
          'quotation undone',
          by ? { kind: 'user', id: by.id } : { kind: 'system' },
          now
        )
  }, TX_OPTIONS)
}

/** The email has left (or failed). Sent: quotation and document sent, enquiry Quoted, a follow-up date, the label. */
export async function onQuotationOutboundSettled(
  tx: Prisma.TransactionClient,
  row: { outboundId: string; status: string; subjectId: string | null; sentAt: Date | null },
  actionId: string
): Promise<
  { name: `ops/${string}`; id?: string; data: Record<string, string | number | boolean | null> }[]
> {
  if (row.status !== 'sent' || !row.subjectId) return []
  const q = await tx.quotation.findUniqueOrThrow({
    where: { id: row.subjectId },
    select: {
      id: true,
      number: true,
      enquiryId: true,
      documentId: true,
      approvedById: true,
      version: true,
      supersedes: { select: { id: true, number: true, status: true } },
      client: {
        select: { clientProfile: { select: { followUpCadence: { select: { steps: true } } } } },
      },
    },
  })
  const sentAt = row.sentAt ?? new Date()
  const steps = q.client?.clientProfile?.followUpCadence?.steps as
    { days?: number }[] | null | undefined
  const firstDays =
    Array.isArray(steps) && typeof steps[0]?.days === 'number' ? steps[0].days : null
  const actor = q.approvedById
    ? { kind: 'user' as const, id: q.approvedById }
    : { kind: 'system' as const }
  await writeTracked(
    tx,
    {
      actor,
      actionId,
      enquiryId: q.enquiryId,
      subjectType: 'quotation',
      subjectId: q.id,
      changes: [{ field: 'status', before: 'approved', after: 'sent', kind: 'status' }],
      note: `${q.number} sent · Zoho estimate push requested`,
    },
    async (t) => {
      await t.quotation.update({
        where: { id: q.id },
        data: {
          status: 'sent',
          sentAt,
          sentOutboundId: row.outboundId,
          ...(firstDays !== null
            ? { nextTouchAt: new Date(sentAt.getTime() + firstDays * 86_400_000) }
            : {}),
        },
      })
      if (q.documentId) await changeDocumentStatus(t, { documentId: q.documentId, to: 'sent' })
    }
  )
  // S23-T02: a revision supersedes the quotation it replaces once it has LEFT (not at approval): the old one is
  // Superseded, its follow-ups stop (the cadence restarts from this send) and its online links already show
  // "replaced" (Tx1). The previous Zoho estimate is left as it is.
  const prev = q.supersedes
  if (prev && !['superseded', 'won', 'lost', 'cancelled'].includes(prev.status)) {
    await writeTracked(
      tx,
      {
        actor,
        actionId,
        enquiryId: q.enquiryId,
        subjectType: 'quotation',
        subjectId: prev.id,
        changes: [{ field: 'status', before: prev.status, after: 'superseded', kind: 'status' }],
        note: `${prev.number ?? 'The quotation'} superseded by ${q.number}`,
      },
      (t) => t.quotation.update({ where: { id: prev.id }, data: { status: 'superseded' } })
    )
    await stopFollowUps(tx, prev.id, `superseded by ${q.number}`)
  }
  // S23-T03: lines sent "Price to follow" start their clock; lines this quotation prices leave To follow.
  await onPartialSent(tx, { id: q.id, enquiryId: q.enquiryId, number: q.number }, actor)
  await walkEnquiryTo(tx, {
    enquiryId: q.enquiryId,
    to: 'quoted',
    ctx: { hasSentQuotation: true },
    actor,
    actionId,
  })
  return [
    {
      name: 'ops/quotation.sent',
      id: `quotation-sent:${row.outboundId}`,
      data: { outboundId: row.outboundId },
    },
    // S21-T03: the estimate goes to Zoho with the same INDUS/Q (dry run until the Owner switches push mode live).
    {
      name: ZOHO_PUSH_REQUESTED,
      id: `zoho-push:estimate:${q.id}:${q.version}`,
      data: { type: 'estimate', id: q.id, version: q.version },
    },
  ]
}

/** Quietly asks the label job after a send outside the action's settle (tests, reconcile). */
export async function emitQuotationSent(outboundId: string): Promise<void> {
  await emitEvent({
    name: 'ops/quotation.sent',
    id: `quotation-sent:${outboundId}`,
    data: { outboundId },
  })
}

/**
 * Board 161 "Send failed": only on the Owner's click, a NEW email with a new idempotency key (the failed one is never
 * retried automatically), the same body and the same PDF, after the undo window again.
 */
export async function resendFailedQuotation(
  outboundId: string,
  by: { id: string },
  now = new Date()
): Promise<{ outboundId: string; undoRemainingMs: number }> {
  const o = await opsDb.outboundEmail.findUniqueOrThrow({
    where: { id: outboundId },
    select: {
      status: true,
      kind: true,
      mailboxId: true,
      threadId: true,
      inReplyToRfcId: true,
      referencesRfcIds: true,
      toAddresses: true,
      ccAddresses: true,
      subject: true,
      bodyHtml: true,
      bodyText: true,
      fromAlias: true,
      actionId: true,
      enquiryId: true,
      companyId: true,
      contactId: true,
      subjectType: true,
      subjectId: true,
      basisHash: true,
      attachments: {
        orderBy: { position: 'asc' },
        select: { fileId: true, filename: true, documentId: true, position: true },
      },
    },
  })
  if (o.kind !== 'quotation' || o.status !== 'failed')
    throw new SafeError('Only a failed quotation email is sent again.')
  if (!o.mailboxId) throw new SafeError('Waiting for sales@: connect the mailbox first.')
  const { sendWindowMinutes } = await getSetting('undo')
  const undoUntil = new Date(now.getTime() + sendWindowMinutes * 60_000)
  const id = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const row = await tx.outboundEmail.create({
      data: {
        channel: 'gmail',
        kind: 'quotation',
        mailboxId: o.mailboxId,
        threadId: o.threadId,
        inReplyToRfcId: o.inReplyToRfcId,
        referencesRfcIds: o.referencesRfcIds,
        toAddresses: o.toAddresses,
        ccAddresses: o.ccAddresses,
        bccAddresses: [],
        subject: o.subject,
        bodyHtml: o.bodyHtml,
        bodyText: o.bodyText,
        fromAlias: o.fromAlias,
        status: 'scheduled',
        undoUntil,
        idempotencyKey: `resend:${outboundId}`,
        approvedById: by.id,
        approvedAt: now,
        basisHash: o.basisHash,
        actionId: o.actionId,
        enquiryId: o.enquiryId,
        companyId: o.companyId,
        contactId: o.contactId,
        subjectType: o.subjectType,
        subjectId: o.subjectId,
        retryOfId: outboundId,
        createdById: by.id,
        attachments: {
          create: o.attachments.map((a) => ({
            fileId: a.fileId,
            filename: a.filename,
            documentId: a.documentId,
            position: a.position,
          })),
        },
      },
      select: { id: true },
    })
    await tx.outboundEmail.update({
      where: { id: row.id },
      data: { proposedRfcMessageId: proposedMessageId(row.id) },
    })
    return row.id
  }, TX_OPTIONS)
  await emitEventOrThrow({
    name: 'ops/mail.send.requested',
    id: `send:${id}`,
    data: { outboundId: id, mailboxId: o.mailboxId, undoUntil: undoUntil.toISOString() },
  })
  return { outboundId: id, undoRemainingMs: undoUntil.getTime() - now.getTime() }
}
