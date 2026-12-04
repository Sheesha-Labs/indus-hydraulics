import 'server-only'
import {
  applyTemplate,
  buildRfq,
  buildRfqEmail,
  computeReplyBy,
  dateKey,
  DEFAULT_COUNTRY_WEEKENDS,
  INDUS_TZ,
  internalLineRef,
  proposedMessageId,
  salutation,
  templateOptions,
  wallTime,
  type CalendarDate,
  type RfqEmailLine,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { formatDate } from '@indus/ops-ui/format'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor } from '../assistant/write-tracked'
import { issueDocument } from '../documents/issue'
import { toSupplierSafeRfq } from '../documents/mappers'
import { getActiveTemplate } from '../documents/templates'
import { attachmentContentOfStored } from '../identity/extract-file-meta'
import {
  runIdentifierCheck,
  storedCheck,
  type CheckAttachment,
  type ModelCall,
} from '../identity/check'
import { holidaysFor } from '../mail-send/slot'
import { resolveSendEnvelope } from '../mail-send/envelope'
import { getSetting, getSettings } from '../settings/get'
import { draftOpener } from './opener'

/**
 * RFQ drafts per supplier (S12-T04, boards 135 and 63). `prepareRfqDrafts` builds, for every supplier on one RFQ:
 *
 *   lines        supplier_rfq_line per group line: the quantity asked and the description as sent, with the client's
 *                part number and item code replaced by our internal ref
 *   reply-by     the rule (send + 3 UAE working days, or deadline − 2, +1 for CN/JP, never before send + 1)
 *   opener       a sentence cited from the supplier's own site, or the generic opener, marked
 *   PDF          when the RFQ attaches it: one issued A4 RFQ per ref (the same file to every supplier)
 *   email        the template filled for that supplier, as a draft outbound_email from purchase@, Cc sales@
 *   check        the identifier check on the exact draft (subject, bodies, To/Cc, attachment names, hashes and
 *                text), stored on the run table and on the row; the send gate needs the same hash
 *
 * Model calls (opener, identifier check) and the PDF render happen outside any transaction; each draft is then
 * written in one short transaction. `draftableRfqs` lists what can be drafted now.
 */
export async function draftableRfqs(
  enquiryId: string
): Promise<Array<{ id: string; ref: string; version: string }>> {
  const rfqs = await opsDb.supplierRfq.findMany({
    where: {
      enquiryId,
      kind: 'primary',
      status: { in: ['reserved', 'draft'] },
      tradeGroupId: { not: null },
    },
    select: {
      id: true,
      ref: true,
      updatedAt: true,
      tradeGroup: { select: { lines: { where: { cancelledAt: null }, select: { id: true } } } },
      recipients: {
        where: { removedAt: null },
        select: { id: true, status: true, updatedAt: true },
      },
    },
  })
  return rfqs
    .filter((r) => (r.tradeGroup?.lines.length ?? 0) > 0 && r.recipients.length > 0)
    .filter((r) =>
      r.recipients.every((x) => x.status === 'draft' || x.status === 'awaiting_approval')
    )
    .map((r) => ({
      id: r.id,
      ref: r.ref,
      version: [
        r.updatedAt.getTime(),
        r
          .tradeGroup!.lines.map((l) => l.id)
          .sort()
          .join('.'),
        r.recipients
          .map((x) => `${x.id}@${x.updatedAt.getTime()}`)
          .sort()
          .join('.'),
      ].join('|'),
    }))
}

export const RFQ_TEMPLATE_KEYS = [
  'supplier_rfq',
  'supplier_rfq_single_line',
  'supplier_rfq_zh_line',
  'supplier_rfq_generic_opener',
] as const

export async function rfqTemplates(db: Pick<Prisma.TransactionClient, 'emailTemplate'> = opsDb) {
  const rows = await db.emailTemplate.findMany({
    where: { key: { in: [...RFQ_TEMPLATE_KEYS] }, archivedAt: null },
    select: { key: true, subjectTemplate: true, bodyTemplate: true, signoffStatus: true },
  })
  const by = new Map(rows.map((r) => [r.key, r]))
  const need = (k: (typeof RFQ_TEMPLATE_KEYS)[number]) => {
    const r = by.get(k)
    if (!r)
      throw new SafeError(`The ${k} email template is missing; restore it in Settings › Templates.`)
    return r
  }
  return {
    templates: {
      subject: need('supplier_rfq').subjectTemplate,
      subjectSingleLine: need('supplier_rfq_single_line').subjectTemplate,
      cover: need('supplier_rfq').bodyTemplate,
      zhLine: need('supplier_rfq_zh_line').bodyTemplate,
    },
    genericOpener: need('supplier_rfq_generic_opener').bodyTemplate,
    awaitingSignoff: rows.some((r) => r.signoffStatus === 'awaiting'),
  }
}

const todayDubai = (now: Date): CalendarDate => {
  const w = wallTime(now, INDUS_TZ)
  return { year: w.year, month: w.month, day: w.day }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The description as sent: the client's part number and item code replaced by our internal ref. */
export function sentDescriptionOf(
  description: string,
  clientCodes: readonly (string | null)[],
  internalRef: string
): string {
  let out = description
  for (const code of clientCodes) {
    if (!code || code.trim().length < 3) continue
    out = out.replace(new RegExp(escapeRe(code.trim()), 'gi'), internalRef)
  }
  return out.trim()
}

export interface PreparedDraft {
  recipientId: string
  outboundId: string
  supplier: string
  passed: boolean
  reason: string | null
  openerGeneric: boolean
  replyBy: string
  tooTight: boolean
}

export async function prepareRfqDrafts(
  rfqId: string,
  actor: { kind: 'user'; id: string } | { kind: 'assistant'; actionId?: string | null },
  now = new Date(),
  deps: { model?: ModelCall; opener?: typeof draftOpener } = {}
): Promise<{ rfqRef: string; drafts: PreparedDraft[] }> {
  const rfq = await opsDb.supplierRfq.findUniqueOrThrow({
    where: { id: rfqId },
    select: {
      id: true,
      ref: true,
      status: true,
      round: true,
      attachPdf: true,
      askValidityDays: true,
      askAlternativeMake: true,
      showTargetPrice: true,
      rfqDocumentId: true,
      attachCleanedDatasheet: true,
      cleanedDatasheetFileId: true,
      enquiry: { select: { id: true, ref: true, deadline: true } },
      tradeGroup: {
        select: {
          id: true,
          name: true,
          tradeId: true,
          lines: {
            where: { cancelledAt: null },
            orderBy: { no: 'asc' },
            select: {
              id: true,
              no: true,
              description: true,
              qty: true,
              uom: true,
              requestedMake: true,
              clientPartNo: true,
              clientItemCode: true,
              equivalentsPolicy: true,
              doNotOfferPartNos: true,
              part: { select: { partNo: true } },
            },
          },
        },
      },
      recipients: {
        where: { removedAt: null, status: { in: ['draft', 'awaiting_approval'] } },
        select: {
          id: true,
          language: true,
          askCurrency: true,
          askPort: true,
          outboundId: true,
          supplier: { select: { id: true, name: true, country: true } },
          contact: { select: { email: true, name: true, firstName: true, salutation: true } },
        },
      },
    },
  })
  if (!['reserved', 'draft', 'awaiting_approval'].includes(rfq.status))
    throw new SafeError(`${rfq.ref} is ${rfq.status.replace('_', ' ')}; it cannot be redrafted.`)
  const group = rfq.tradeGroup
  if (!group || !group.lines.length) throw new SafeError(`${rfq.ref} has no lines.`)
  if (!rfq.recipients.length) throw new SafeError(`${rfq.ref} has no supplier to ask.`)

  const [{ templates, genericOpener }, [rule, weekends, validity, names], holidays, envelope] =
    await Promise.all([
      rfqTemplates(),
      getSettings([
        'rfq.reply_by',
        'calendar.country_weekends',
        'rfq.validity',
        'send.attachment_names',
      ] as const),
      holidaysFor(['AE'], now),
      resolveSendEnvelope('supplier_rfq'),
    ])
  if (!envelope.ok) throw new SafeError(envelope.message)
  const env = envelope.envelope

  // 1 The lines as sent (one short transaction).
  const lines: RfqEmailLine[] = group.lines.map((l, i) => {
    const ref = internalLineRef(rfq.enquiry.ref, l.no)
    return {
      position: i + 1,
      internalRef: ref,
      partNo: l.part?.partNo ?? null,
      description: sentDescriptionOf(l.description, [l.clientPartNo, l.clientItemCode], ref),
      qty: Number(l.qty.toString()).toString(),
      uom: l.uom,
      make: l.requestedMake?.trim() || 'Any approved',
      // S13 (board 125): the equivalents decision and the variants not to offer print under the line.
      equivalents: l.equivalentsPolicy,
      doNotOffer: l.doNotOfferPartNos,
    }
  })
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, actor.kind === 'user' ? actor : { kind: 'assistant' })
    for (const [i, l] of group.lines.entries()) {
      const data = {
        position: i + 1,
        qtyAsked: l.qty,
        sentDescription: lines[i]!.description,
        droppedAt: null,
      }
      await tx.supplierRfqLine.upsert({
        where: { rfqId_lineId: { rfqId: rfq.id, lineId: l.id } },
        update: data,
        create: { rfqId: rfq.id, lineId: l.id, ...data },
      })
    }
    await tx.supplierRfqLine.updateMany({
      where: { rfqId: rfq.id, lineId: { notIn: group.lines.map((l) => l.id) }, droppedAt: null },
      data: { droppedAt: now },
    })
  }, TX_OPTIONS)

  // 2 Reply-by per supplier; the group's is the latest of them.
  const today = todayDubai(now)
  const deadline = rfq.enquiry.deadline ? todayDubai(rfq.enquiry.deadline) : null
  const replyByOf = (country: string | null) =>
    computeReplyBy({
      sendDate: today,
      clientDeadline: deadline,
      supplierCountry: country,
      rule,
      holidays,
      weekends: weekends ?? DEFAULT_COUNTRY_WEEKENDS,
    })
  // S32-T07 (P16): on a tender the suppliers' reply-by is the working-back plan's, not the default rule's.
  const planned = (
    await opsDb.tenderPlanStep.findFirst({
      where: { key: 'supplier_reply_by', tender: { enquiryId: rfq.enquiry.id } },
      select: { plannedAt: true },
    })
  )?.plannedAt
  const planDay = planned ? todayDubai(planned) : null
  const dates = rfq.recipients.map((r) =>
    planDay && dateKey(planDay) >= dateKey(today)
      ? { ...replyByOf(r.supplier.country), date: planDay, tooTight: false }
      : replyByOf(r.supplier.country)
  )
  const groupReplyBy = dates.reduce((a, b) => (dateKey(b.date) > dateKey(a.date) ? b : a)).date
  const label = (d: CalendarDate) => formatDate(new Date(`${dateKey(d)}T08:00:00Z`), { now })
  const asDate = (d: CalendarDate) => new Date(`${dateKey(d)}T00:00:00.000Z`)

  // 3 The A4 RFQ, once per ref, when the RFQ attaches it.
  let pdf: {
    fileId: string
    documentId: string
    filename: string
    content: CheckAttachment
  } | null = null
  if (rfq.attachPdf) {
    let documentId = rfq.rfqDocumentId
    if (!documentId) {
      const owner = await opsDb.mailbox.findUnique({
        where: { id: env.mailboxId },
        select: { owner: { select: { name: true } } },
      })
      const safe = await toSupplierSafeRfq(rfq.id, {
        date: dateKey(today),
        replyBy: dateKey(groupReplyBy),
        fromName: owner?.owner?.name ?? 'Purchasing',
        fromAddress: env.mailboxAddress,
      })
      const active = await getActiveTemplate('rfq')
      const data = applyTemplate(
        buildRfq(safe, {
          template: templateOptions('rfq', active.definition),
          terms: [
            { label: 'Basis', text: 'EXW or FCA, with packed weight and dimensions' },
            { label: 'Validity', text: `At least ${rfq.askValidityDays || validity.minDays} days` },
            { label: 'Lead time', text: 'Per line' },
            { label: 'Documents', text: 'The certification for each line' },
            { label: 'Packing', text: 'Seaworthy, marked with our reference' },
            { label: 'Reference', text: `${rfq.ref} on all correspondence` },
          ],
          signer: { name: owner?.owner?.name ?? 'Purchasing', role: 'Purchasing' },
        }),
        active.definition
      )
      const issued = await issueDocument({
        kind: 'rfq',
        data,
        number: rfq.ref,
        subjectType: 'supplier_rfq',
        subjectId: rfq.id,
        enquiryId: rfq.enquiry.id,
        templateId: active.id,
        actor:
          actor.kind === 'user' ? actor : { kind: 'assistant', actionId: actor.actionId ?? null },
        now,
      })
      documentId = issued.documentId
      await opsDb.supplierRfq.update({ where: { id: rfq.id }, data: { rfqDocumentId: documentId } })
    }
    const version = await opsDb.documentVersion.findFirstOrThrow({
      where: { documentId },
      orderBy: { version: 'desc' },
      select: {
        file: {
          select: {
            id: true,
            bucket: true,
            path: true,
            filename: true,
            mimeType: true,
            sha256: true,
          },
        },
      },
    })
    const doc = { id: documentId, file: version.file }
    if (!doc.file) throw new SafeError(`The RFQ PDF for ${rfq.ref} has no file.`)
    const filename = names.supplierRfq.replace('{ref}', rfq.ref)
    pdf = {
      fileId: doc.file.id,
      documentId: doc.id,
      filename,
      content: { ...(await attachmentContentOfStored(doc.file)), fileName: filename },
    }
  }

  // 3b The cleaned client datasheet, when the RFQ attaches one (board 63 toggle).
  let datasheet: { fileId: string; filename: string; content: CheckAttachment } | null = null
  if (rfq.attachCleanedDatasheet && rfq.cleanedDatasheetFileId) {
    const f = await opsDb.storedFile.findUniqueOrThrow({
      where: { id: rfq.cleanedDatasheetFileId },
      select: { id: true, bucket: true, path: true, filename: true, mimeType: true, sha256: true },
    })
    datasheet = { fileId: f.id, filename: f.filename, content: await attachmentContentOfStored(f) }
  }

  // 4 One draft per supplier: opener, email, check, row.
  const drafts: PreparedDraft[] = []
  for (const [i, r] of rfq.recipients.entries()) {
    if (!r.contact?.email) continue
    const replyBy = dates[i]!
    const opener = await (deps.opener ?? draftOpener)({
      supplierId: r.supplier.id,
      tradeId: group.tradeId,
      tradeName: group.name,
      parts: lines.map((l) => [l.partNo, l.description].filter(Boolean).join(' ')),
      genericOpener,
      enquiryId: rfq.enquiry.id,
    })
    const email = buildRfqEmail({
      templates,
      rfqRef: rfq.ref,
      groupName: group.name,
      round: rfq.round,
      replyBy: label(replyBy.date),
      currency: r.askCurrency ?? 'USD',
      askPort: r.askPort,
      validityDays: rfq.askValidityDays || validity.minDays,
      askAlternativeMake: rfq.askAlternativeMake,
      showTargetPrice: rfq.showTargetPrice,
      language: r.language,
      salutation: salutation(r.contact),
      opener: opener.sentence,
      lines,
    })
    if (email.missing.length)
      throw new SafeError(
        `The RFQ template is missing ${email.missing.join(', ')}; fix it in Settings › Templates.`
      )
    const to = [r.contact.email.trim().toLowerCase()]
    const cc = env.cc
    const attachments: CheckAttachment[] = [
      ...(pdf ? [{ ...pdf.content }] : []),
      ...(datasheet ? [{ ...datasheet.content }] : []),
    ]
    const check = await runIdentifierCheck(
      {
        direction: 'to_supplier',
        enquiryId: rfq.enquiry.id,
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.id,
        content: {
          subject: email.subject,
          bodyText: email.bodyText,
          bodyHtml: email.bodyHtml,
          to,
          cc,
          attachments,
        },
        exemptCompanyId: r.supplier.id,
      },
      deps.model ? { model: deps.model } : {}
    )
    const outboundId = await opsDb.$transaction(async (tx) => {
      await setActor(tx, actor.kind === 'user' ? actor : { kind: 'assistant' })
      const content = {
        subject: email.subject,
        bodyText: email.bodyText,
        bodyHtml: email.bodyHtml,
        toAddresses: to,
        ccAddresses: cc,
        bccAddresses: [],
        identifierCheck: storedCheck(check, now) as Prisma.InputJsonValue,
      }
      const existing = await tx.outboundEmail.findFirst({
        where: { subjectType: 'supplier_rfq_recipient', subjectId: r.id, status: 'draft' },
        select: { id: true },
      })
      let id: string
      if (existing) {
        id = existing.id
        await tx.outboundAttachment.deleteMany({ where: { outboundId: id } })
        await tx.outboundEmail.update({ where: { id }, data: content })
      } else {
        const row = await tx.outboundEmail.create({
          data: {
            ...content,
            channel: 'gmail',
            kind: 'supplier_rfq',
            mailboxId: env.mailboxId,
            fromAlias: env.fromAlias,
            status: 'draft',
            idempotencyKey: `rfqdraft:${rfq.id}:${r.id}:${now.getTime()}`,
            enquiryId: rfq.enquiry.id,
            companyId: r.supplier.id,
            subjectType: 'supplier_rfq_recipient',
            subjectId: r.id,
            createdById: actor.kind === 'user' ? actor.id : null,
          },
          select: { id: true },
        })
        id = row.id
        await tx.outboundEmail.update({
          where: { id },
          data: { proposedRfcMessageId: proposedMessageId(id) },
        })
      }
      if (pdf)
        await tx.outboundAttachment.create({
          data: {
            outboundId: id,
            fileId: pdf.fileId,
            filename: pdf.filename,
            documentId: pdf.documentId,
            position: 0,
          },
        })
      if (datasheet)
        await tx.outboundAttachment.create({
          data: {
            outboundId: id,
            fileId: datasheet.fileId,
            filename: datasheet.filename,
            position: 1,
          },
        })
      await tx.supplierRfqRecipient.update({
        where: { id: r.id },
        data: {
          replyBy: asDate(replyBy.date),
          openerSentence: opener.sentence,
          openerSourceUrl: opener.sourceUrl,
          openerGeneric: opener.generic,
          ...(opener.generic || opener.reused ? {} : { openerFetchedAt: now }),
          outboundId: id,
        },
      })
      return id
    }, TX_OPTIONS)
    drafts.push({
      recipientId: r.id,
      outboundId,
      supplier: r.supplier.name,
      passed: check.passed,
      reason: check.reason,
      openerGeneric: opener.generic,
      replyBy: label(replyBy.date),
      tooTight: replyBy.tooTight,
    })
  }

  await opsDb.$transaction(async (tx) => {
    await setActor(tx, actor.kind === 'user' ? actor : { kind: 'assistant' })
    await tx.tradeGroup.update({ where: { id: group.id }, data: { replyBy: asDate(groupReplyBy) } })
    await tx.supplierRfq.updateMany({
      where: { id: rfq.id, status: 'reserved' },
      data: { status: 'draft' },
    })
    await tx.supplierRfq.update({ where: { id: rfq.id }, data: { replyBy: asDate(groupReplyBy) } })
  }, TX_OPTIONS)
  return { rfqRef: rfq.ref, drafts }
}

/**
 * A person's edit of one supplier's draft (board 135 Composer): the new subject and body replace the draft, and the
 * identifier check runs again on the exact new content. Refused once the RFQ is scheduled or sent.
 */
export async function updateRfqDraft(input: {
  recipientId: string
  subject: string
  bodyText: string
  user: { id: string }
}): Promise<{ passed: boolean; reason: string | null }> {
  const row = await opsDb.outboundEmail.findFirst({
    where: { subjectType: 'supplier_rfq_recipient', subjectId: input.recipientId, status: 'draft' },
    select: {
      id: true,
      toAddresses: true,
      ccAddresses: true,
      enquiryId: true,
      companyId: true,
      attachments: {
        select: {
          filename: true,
          file: {
            select: { bucket: true, path: true, filename: true, mimeType: true, sha256: true },
          },
        },
      },
    },
  })
  if (!row) throw new SafeError('This draft is no longer editable (it was approved or removed).')
  const bodyHtml = input.bodyText
    .split(/\n{2,}/)
    .map(
      (p) =>
        `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
    )
    .join('')
  const attachments: CheckAttachment[] = []
  for (const a of row.attachments)
    attachments.push({ ...(await attachmentContentOfStored(a.file)), fileName: a.filename })
  const check = await runIdentifierCheck({
    direction: 'to_supplier',
    enquiryId: row.enquiryId,
    subjectType: 'supplier_rfq_recipient',
    subjectId: input.recipientId,
    content: {
      subject: input.subject,
      bodyText: input.bodyText,
      bodyHtml,
      to: row.toAddresses,
      cc: row.ccAddresses,
      attachments,
    },
    exemptCompanyId: row.companyId,
  })
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.user.id })
    await tx.outboundEmail.update({
      where: { id: row.id },
      data: {
        subject: input.subject,
        bodyText: input.bodyText,
        bodyHtml,
        identifierCheck: storedCheck(check) as Prisma.InputJsonValue,
      },
    })
  }, TX_OPTIONS)
  return { passed: check.passed, reason: check.reason }
}

/** The RFQ toggles of board 63 (validity, target price, alternative make, cleaned datasheet, PDF). */
export async function setRfqOptions(input: {
  rfqId: string
  options: {
    askValidityDays?: number | undefined
    showTargetPrice?: boolean | undefined
    askAlternativeMake?: boolean | undefined
    attachCleanedDatasheet?: boolean | undefined
    attachPdf?: boolean | undefined
  }
  user: { id: string }
}): Promise<void> {
  const min = (await getSetting('rfq.validity')).minDays
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.user.id })
    const rfq = await tx.supplierRfq.findUniqueOrThrow({
      where: { id: input.rfqId },
      select: { round: true, status: true },
    })
    if (!['reserved', 'draft', 'awaiting_approval'].includes(rfq.status))
      throw new SafeError('This RFQ is already scheduled or sent.')
    if (input.options.showTargetPrice && rfq.round === 1)
      throw new SafeError('A target price is never shown on the first round.')
    if (input.options.askValidityDays !== undefined && input.options.askValidityDays < min)
      throw new SafeError(`Ask for at least ${min} days of validity.`)
    const data = Object.fromEntries(
      Object.entries(input.options).filter(([, v]) => v !== undefined)
    )
    await tx.supplierRfq.update({ where: { id: input.rfqId }, data })
  }, TX_OPTIONS)
}

export async function setRecipientLanguage(input: {
  recipientId: string
  language: 'en' | 'en_zh'
  user: { id: string }
}): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.user.id })
    const r = await tx.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: input.recipientId },
      select: { status: true },
    })
    if (!['draft', 'awaiting_approval'].includes(r.status))
      throw new SafeError('This RFQ is already scheduled or sent to that supplier.')
    await tx.supplierRfqRecipient.update({
      where: { id: input.recipientId },
      data: { language: input.language },
    })
  }, TX_OPTIONS)
}
