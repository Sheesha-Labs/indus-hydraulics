import 'server-only'
import { applyTemplate, buildRfq, templateOptions, type DocumentData, type Letterhead, type RecordHeaderState } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access'
import { loadLetterhead } from '../server/documents/assets'
import { toSupplierSafeRfq } from '../server/documents/mappers'
import { getActiveTemplate } from '../server/documents/templates'
import { clientSite } from '../server/identity/facts'
import { getEnquiryCockpit } from './enquiry-cockpit'
import { getRfqDraftView, type RfqDraftView } from './rfq-draft'

/**
 * Board 63 · Supplier RFQ preview (S12-T05): the enquiry cockpit header (Suppliers tab, "n RFQs ready", Send n RFQs),
 * the A4 RFQ as it will be attached, and beside it the client identifiers by category — each with what it was and
 * what the supplier sees instead — for the supplier chosen in the strip, plus the RFQ's switches.
 */
export interface IdentifierRow {
  label: string
  original: string | null
  shown: string
  ok: boolean
}

export interface RfqPreview {
  draft: RfqDraftView
  header: RecordHeaderState | null
  strip: RecordHeaderState | null
  doc: { data: DocumentData; letterhead: Letterhead } | null
  rows: IdentifierRow[]
  found: number
  ready: number
}

export async function getRfqPreview(
  enquiryRef: string,
  rfqRef: string,
  recipientId: string | null,
  user: Pick<OpsUser, 'id' | 'role' | 'canSeeMargins' | 'canSendSupplierMail'>
): Promise<RfqPreview | null> {
  const rfq = await opsDb.supplierRfq.findUnique({
    where: { ref: rfqRef },
    select: {
      id: true,
      ref: true,
      replyBy: true,
      enquiry: {
        select: {
          ref: true,
          clientRef: true,
          deliveryPoint: true,
          client: { select: { name: true, contacts: { where: { archivedAt: null }, take: 1, select: { email: true } } } },
          lines: { select: { clientPartNo: true, clientItemCode: true } },
        },
      },
      recipients: { where: { removedAt: null }, select: { id: true, supplierId: true } },
    },
  })
  if (!rfq || rfq.enquiry.ref !== enquiryRef) return null
  const supplierId = rfq.recipients.find((r) => r.id === recipientId)?.supplierId ?? null
  const draft = await getRfqDraftView(enquiryRef, rfqRef, supplierId, user)
  if (!draft) return null

  const cockpit = await getEnquiryCockpit(enquiryRef, user.role === 'owner' ? 'owner' : 'helper', user.canSeeMargins)
  const ready = draft.recipients.length
  const base = cockpit?.header('suppliers') ?? null
  const header: RecordHeaderState | null = base
    ? {
        ...base,
        chip: { tone: 'warn', label: `${ready} RFQ${ready === 1 ? '' : 's'} ready` },
        cta: draft.canEdit
          ? { label: `Send ${ready} RFQ${ready === 1 ? '' : 's'}`, href: `/enquiries/${enquiryRef}/rfqs/${rfqRef}?view=plan` }
          : null,
      }
    : null

  // The A4 RFQ as it would be attached (the issued file when there is one is the same data).
  let doc: RfqPreview['doc'] = null
  if (draft.lines.length) {
    const mailbox = await opsDb.mailbox.findFirst({
      where: { role: 'supplier' },
      orderBy: { createdAt: 'asc' },
      select: { address: true, owner: { select: { name: true } } },
    })
    const today = new Date().toISOString().slice(0, 10)
    const safe = await toSupplierSafeRfq(rfq.id, {
      date: today,
      replyBy: rfq.replyBy?.toISOString().slice(0, 10) ?? today,
      fromName: mailbox?.owner?.name ?? 'Purchasing',
      fromAddress: mailbox?.address ?? '',
    })
    const active = await getActiveTemplate('rfq')
    const data = applyTemplate(
      buildRfq(safe, {
        template: templateOptions('rfq', active.definition),
        terms: [
          { label: 'Basis', text: 'EXW or FCA, with packed weight and dimensions' },
          { label: 'Validity', text: `At least ${draft.options.askValidityDays} days` },
          { label: 'Lead time', text: 'Per line' },
          { label: 'Documents', text: 'The certification for each line' },
          { label: 'Packing', text: 'Seaworthy, marked with our reference' },
          { label: 'Reference', text: `${rfq.ref} on all correspondence` },
        ],
        signer: { name: mailbox?.owner?.name ?? 'Purchasing', role: 'Purchasing' },
      }),
      active.definition
    )
    const { letterhead } = await loadLetterhead({ role: 'supplier' })
    doc = { data, letterhead }
  }

  const failed = new Set((draft.current?.check.rows ?? []).filter((r) => !r.ok).map((r) => r.key))
  const codes = rfq.enquiry.lines.flatMap((l) => [l.clientPartNo, l.clientItemCode]).filter((c): c is string => !!c)
  const site = clientSite(rfq.enquiry.deliveryPoint)
  const firstRef = draft.lines[0]?.internalRef
  const rows: IdentifierRow[] = [
    { label: 'Client name', original: rfq.enquiry.client?.name ?? null, shown: 'Removed', ok: !failed.has('client') },
    {
      label: 'Client reference',
      original: rfq.enquiry.clientRef,
      shown: `Replaced by ${rfq.ref}`,
      ok: !failed.has('client'),
    },
    {
      label: 'Client part numbers',
      original: codes.length ? `${codes[0]}${codes.length > 1 ? ' …' : ''}` : null,
      shown: firstRef ? `Replaced by ${firstRef}${draft.lines.length > 1 ? ' …' : ''}` : 'None',
      ok: !failed.has('codes'),
    },
    { label: 'Delivery site', original: site, shown: 'Shown as Dubai, UAE', ok: !failed.has('site') },
    {
      label: 'Client contacts',
      original: rfq.enquiry.client?.contacts[0]?.email ?? null,
      shown: 'Not in To or Cc',
      ok: !failed.has('client'),
    },
    {
      label: 'Attachment',
      original: draft.options.cleanedDatasheet ? 'Client datasheet' : null,
      shown: draft.options.cleanedDatasheet ? 'Renamed, checked clean' : 'No client attachment',
      ok: !failed.has('attachment'),
    },
  ]
  return {
    draft,
    header,
    strip: cockpit?.header('overview') ?? null,
    doc,
    rows,
    found: rows.filter((r) => !r.ok).length,
    ready,
  }
}
