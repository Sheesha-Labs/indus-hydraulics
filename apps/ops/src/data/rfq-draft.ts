import 'server-only'
import { IDENTIFIER_KIND_LABEL, internalLineRef, linesText, type Finding } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { formatDate } from '@indus/ops-ui/format'
import type { OpsUser } from '../lib/access'

/**
 * Board 135 · one supplier's RFQ draft (S12-T04): the email exactly as it will go (subject, From purchase@, To, Cc,
 * attachments, body with the line table), the opener and the page it cites, the identifier check on these exact
 * bytes by category, the RFQ's attachment and language switches, and stepping to the previous and next supplier.
 * Reads: the RFQ with its group lines, recipients and their drafts (one statement); the identifier run of the
 * shown draft.
 */
export interface DraftRecipient {
  id: string
  supplierId: string
  name: string
  short: string
}

export interface CheckRow {
  key: 'client' | 'codes' | 'attachment' | 'site'
  label: string
  ok: boolean
  detail: string
}

export interface RfqDraftView {
  enquiryId: string
  enquiryRef: string
  rfqId: string
  rfqRef: string
  rfqStatus: string
  round: number
  options: {
    attachPdf: boolean
    attachCleanedDatasheet: boolean
    cleanedDatasheet: string | null
    askValidityDays: number
    showTargetPrice: boolean
    askAlternativeMake: boolean
  }
  recipients: DraftRecipient[]
  current: {
    recipientId: string
    supplier: string
    firstContact: boolean
    language: 'en' | 'en_zh'
    currency: string | null
    currencyReason: string | null
    replyBy: string | null
    status: string
    opener: { sentence: string | null; url: string | null; generic: boolean }
    draft: {
      outboundId: string
      subject: string
      from: { name: string; address: string }
      to: string
      cc: string
      attachments: string[]
      bodyText: string
      editable: boolean
    } | null
    check: {
      ran: boolean
      passed: boolean
      rows: CheckRow[]
      model: string | null
      runId: string | null
      /** A model-only finding the Owner may override with a reason (ADR-13); a word-for-word hit never is. */
      overridable: boolean
      overrideReason: string | null
    }
  } | null
  /** The line table as printed in the body (to render it as a table). */
  linesBlock: string
  lines: Array<{ position: number; internalRef: string; partNo: string | null; description: string; qty: string; make: string }>
  prev: DraftRecipient | null
  next: DraftRecipient | null
  templateAwaitingSignoff: boolean
  canEdit: boolean
  /** The Owner may override a model-only identifier finding. */
  isOwner: boolean
}

const short = (name: string) => name.split(/\s+/)[0] ?? name

function checkRows(findings: Finding[], facts: { client: string | null; clientRef: string | null; codes: string[]; site: string | null }, hasAttachment: boolean): CheckRow[] {
  const of = (kinds: readonly string[]) => findings.filter((f) => kinds.includes(f.kind))
  const listed = (xs: (string | null)[]) => xs.filter(Boolean).slice(0, 3).join(', ')
  const fail = (fs: Finding[]) =>
    fs
      .slice(0, 2)
      .map((f) => `${IDENTIFIER_KIND_LABEL[f.kind]} “${f.term}” in the ${f.where.replace('_', ' ')}`)
      .join('; ')
  const client = of(['company_name', 'alias', 'domain', 'email', 'contact_name', 'phone', 'client_ref', 'enquiry_ref'])
  const codes = of(['client_part_no'])
  const site = of(['site', 'vessel', 'project'])
  const attach = findings.filter((f) => ['attachment_text', 'file_name', 'pdf_meta', 'office_meta', 'image_exif'].includes(f.where))
  return [
    {
      key: 'client',
      label: 'No client name, domain or reference',
      ok: client.length === 0,
      detail: client.length ? fail(client) : `${listed([facts.client, facts.clientRef]) || 'Client details'} not found`,
    },
    {
      key: 'codes',
      label: 'No client item codes',
      ok: codes.length === 0,
      detail: codes.length ? fail(codes) : facts.codes.length ? `${listed(facts.codes)}… replaced by our refs` : 'None on these lines',
    },
    {
      key: 'attachment',
      label: 'No client details in attachments',
      ok: attach.length === 0,
      detail: attach.length ? fail(attach) : hasAttachment ? 'Text, file names and metadata checked' : 'No attachment',
    },
    {
      key: 'site',
      label: 'No delivery site',
      ok: site.length === 0,
      detail: site.length ? fail(site) : facts.site ? `“${facts.site}” not found` : 'Shown as Dubai, UAE',
    },
  ]
}

export async function getRfqDraftView(
  enquiryRef: string,
  rfqRef: string,
  supplierId: string | null,
  user: Pick<OpsUser, 'role' | 'canSendSupplierMail'>,
  now = new Date()
): Promise<RfqDraftView | null> {
  const rfq = await opsDb.supplierRfq.findUnique({
    where: { ref: rfqRef },
    select: {
      id: true,
      ref: true,
      status: true,
      round: true,
      attachPdf: true,
      attachCleanedDatasheet: true,
      askValidityDays: true,
      showTargetPrice: true,
      askAlternativeMake: true,
      cleanedDatasheetFileId: true,
      enquiry: {
        select: {
          id: true,
          ref: true,
          clientRef: true,
          deliveryPoint: true,
          client: { select: { name: true } },
        },
      },
      lines: {
        where: { droppedAt: null },
        orderBy: { position: 'asc' },
        select: {
          position: true,
          qtyAsked: true,
          sentDescription: true,
          line: {
            select: {
              no: true,
              uom: true,
              description: true,
              requestedMake: true,
              clientPartNo: true,
              clientItemCode: true,
              part: { select: { partNo: true } },
            },
          },
        },
      },
      recipients: {
        where: { removedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          status: true,
          firstContact: true,
          language: true,
          askCurrency: true,
          currencyAskedReason: true,
          replyBy: true,
          openerSentence: true,
          openerSourceUrl: true,
          openerGeneric: true,
          supplier: { select: { id: true, name: true } },
        },
      },
    },
  })
  if (!rfq || rfq.enquiry.ref !== enquiryRef) return null
  const recipients = rfq.recipients.map((r) => ({
    id: r.id,
    supplierId: r.supplier.id,
    name: r.supplier.name,
    short: short(r.supplier.name),
  }))
  const idx = Math.max(0, supplierId ? recipients.findIndex((r) => r.supplierId === supplierId) : 0)
  const r = rfq.recipients[idx] ?? null
  const [draft, cleaned, template] = await Promise.all([
    r
      ? opsDb.outboundEmail.findFirst({
          where: { subjectType: 'supplier_rfq_recipient', subjectId: r.id, status: { notIn: ['cancelled', 'superseded'] } },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            status: true,
            subject: true,
            bodyText: true,
            toAddresses: true,
            ccAddresses: true,
            identifierCheck: true,
            mailbox: { select: { address: true, displayName: true, owner: { select: { name: true } } } },
            attachments: { orderBy: { position: 'asc' }, select: { filename: true } },
          },
        })
      : null,
    rfq.cleanedDatasheetFileId
      ? opsDb.storedFile.findUnique({ where: { id: rfq.cleanedDatasheetFileId }, select: { filename: true } })
      : null,
    opsDb.emailTemplate.findMany({
      where: { key: { startsWith: 'supplier_rfq' }, signoffStatus: 'awaiting' },
      select: { key: true },
    }),
  ])
  const stored = (draft?.identifierCheck ?? null) as { runId?: string | null; passed?: boolean } | null
  const run = stored?.runId
    ? await opsDb.identifierCheckRun.findUnique({
        where: { id: stored.runId },
        select: { deterministicFindings: true, modelVerdict: true, modelFindings: true, passed: true, overrideReason: true },
      })
    : null
  const findings = (run?.deterministicFindings ?? []) as unknown as Finding[]
  const model = run
    ? run.modelVerdict === 'finding'
      ? ((run.modelFindings ?? []) as unknown as Array<{ quote: string; why: string }>).map((f) => `“${f.quote}”: ${f.why}`).join(' ')
      : run.modelVerdict === 'skipped'
        ? 'Model check skipped (no client on record)'
        : 'Model check: nothing found'
    : null
  const codes = rfq.lines.flatMap((l) => [l.line.clientPartNo, l.line.clientItemCode]).filter((c): c is string => !!c)
  const lines = rfq.lines.map((l) => ({
    position: l.position,
    internalRef: internalLineRef(rfq.enquiry.ref, l.line.no),
    partNo: l.line.part?.partNo ?? null,
    description: l.sentDescription ?? l.line.description,
    qty: `${Number(l.qtyAsked.toString())}`,
    uom: l.line.uom,
    make: l.line.requestedMake?.trim() || 'Any approved',
  }))
  const canEdit =
    ['reserved', 'draft', 'awaiting_approval'].includes(rfq.status) &&
    (user.role === 'owner' || user.canSendSupplierMail)
  return {
    isOwner: user.role === 'owner',
    enquiryId: rfq.enquiry.id,
    enquiryRef: rfq.enquiry.ref,
    rfqId: rfq.id,
    rfqRef: rfq.ref,
    rfqStatus: rfq.status,
    round: rfq.round,
    options: {
      attachPdf: rfq.attachPdf,
      attachCleanedDatasheet: rfq.attachCleanedDatasheet,
      cleanedDatasheet: cleaned?.filename ?? null,
      askValidityDays: rfq.askValidityDays,
      showTargetPrice: rfq.showTargetPrice,
      askAlternativeMake: rfq.askAlternativeMake,
    },
    recipients,
    current: r
      ? {
          recipientId: r.id,
          supplier: r.supplier.name,
          firstContact: r.firstContact,
          language: r.language,
          currency: r.askCurrency,
          currencyReason: r.currencyAskedReason,
          replyBy: r.replyBy ? formatDate(new Date(r.replyBy.getTime() + 8 * 3_600_000), { now }) : null,
          status: r.status,
          opener: { sentence: r.openerSentence, url: r.openerSourceUrl, generic: r.openerGeneric },
          draft: draft
            ? {
                outboundId: draft.id,
                subject: draft.subject,
                from: {
                  name: draft.mailbox?.owner?.name ?? draft.mailbox?.displayName ?? 'Purchasing',
                  address: draft.mailbox?.address ?? '',
                },
                to: draft.toAddresses.join(', '),
                cc: draft.ccAddresses.join(', '),
                attachments: draft.attachments.map((a) => a.filename),
                bodyText: draft.bodyText ?? '',
                editable: draft.status === 'draft' && canEdit,
              }
            : null,
          check: {
            ran: !!run,
            passed: !!run && (run.passed || !!run.overrideReason),
            rows: checkRows(
              findings,
              {
                client: rfq.enquiry.client?.name ?? null,
                clientRef: rfq.enquiry.clientRef,
                codes,
                site: rfq.enquiry.deliveryPoint && !/^dubai/i.test(rfq.enquiry.deliveryPoint) ? rfq.enquiry.deliveryPoint : null,
              },
              (draft?.attachments.length ?? 0) > 0
            ),
            model,
            runId: stored?.runId ?? null,
            overridable:
              !!run &&
              !run.passed &&
              !run.overrideReason &&
              run.modelVerdict === 'finding' &&
              findings.length === 0,
            overrideReason: run?.overrideReason ?? null,
          },
        }
      : null,
    linesBlock: linesText(lines),
    lines,
    prev: idx > 0 ? (recipients[idx - 1] ?? null) : null,
    next: idx < recipients.length - 1 ? (recipients[idx + 1] ?? null) : null,
    templateAwaitingSignoff: template.length > 0,
    canEdit,
  }
}
