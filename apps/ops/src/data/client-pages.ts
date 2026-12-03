import 'server-only'
import { findLegacyQuotation, verifyLegacyLink, type LegacyQuotation } from '../server/documents/legacy-quote'
import { quotationDocument } from '../server/quotation/document'
import {
  buildClientDocumentView,
  buildClientQuotationView,
  isEstimateSnapshot,
  isHouseSnapshot,
  orderStatusSteps,
  type ClientDocKind,
  type ClientDocumentView,
  type ClientQuotationView,
  type LinkPrefix,
  type LinkState,
  type OrderStatusStep,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { bankLines } from '../server/documents/assets'
import { signFileToken } from '../server/documents/file-token'
import { linkUrl, resolveToken, type Resolved } from '../server/documents/links'
import { getSetting, getSettings } from '../server/settings/get'

/**
 * Client page reads (S18-T02/T04/T05). The token is the only credential; no console session is read. Each page
 * gets one link read (the row by lid with its document and issued version) plus the cached company settings.
 * Every DTO here is client-safe by construction: it is built from the ISSUED snapshot (ops-core client-pages) or
 * from named settings, never from live quotation, supplier or cost rows.
 */
export interface ClientContact {
  /** The person who prepared it: the snapshot's signer. */
  name: string | null
  /** The sales mailbox (sales@), never a personal address. */
  email: string | null
  phone: string | null
  /** The company logo: a ten-minute scoped file URL, or null for the neutral wordmark. */
  logoUrl: string | null
}

export type ClientLinkState = LinkState | 'invalid'

export interface PublicQuotation {
  state: ClientLinkState
  view: ClientQuotationView | null
  contact: ClientContact
  /** On a replaced link: the revision, and its own link when it has an active one. */
  replacedBy: { number: string; url: string | null } | null
  /** For the after() open record. */
  record: {
    link: { id: string; documentId: string | null; openCount: number }
    doc: {
      kind: string
      number: string | null
      subjectType: string | null
      subjectId: string | null
      enquiryId: string | null
    } | null
  } | null
}

/** The company's public contact line and logo (cached settings, one mailbox read). */
export async function clientContact(name: string | null = null): Promise<ClientContact> {
  const [[profile, assets], mailbox] = await Promise.all([
    getSettings(['company.profile', 'company.assets'] as const),
    opsDb.mailbox.findFirst({
      where: { role: 'client' },
      orderBy: { createdAt: 'asc' },
      select: { address: true },
    }),
  ])
  return {
    name,
    email: mailbox?.address ?? null,
    phone: profile.phone || null,
    logoUrl: assets.logoFileId
      ? `/api/files/${assets.logoFileId}?inline=1&t=${encodeURIComponent(signFileToken(assets.logoFileId, 600))}`
      : null,
  }
}

function recordOf(r: Exclude<Resolved, { state: 'invalid' }>): PublicQuotation['record'] {
  return {
    link: { id: r.link.id, documentId: r.link.documentId, openCount: r.link.openCount },
    doc: r.document
      ? {
          kind: r.document.kind,
          number: r.document.number,
          subjectType: r.document.subjectType,
          subjectId: r.document.subjectId,
          enquiryId: r.document.enquiryId,
        }
      : null,
  }
}

async function replacement(
  documentId: string | null
): Promise<{ number: string; url: string | null } | null> {
  if (!documentId) return null
  const d = await opsDb.document.findUnique({
    where: { id: documentId },
    select: {
      number: true,
      revision: true,
      shareLinks: {
        where: { status: 'active', expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { lid: true, expiresAt: true, pathPrefix: true },
      },
    },
  })
  if (!d?.number) return null
  const number = d.revision > 1 && !/-R\d+$/.test(d.number) ? `${d.number}-R${d.revision}` : d.number
  const link = d.shareLinks[0]
  return { number, url: link ? await linkUrl(link) : null }
}

/**
 * /q/<token>. A readable page for active, generating (the PDF is still being made) and replaced (the R1 stays
 * readable without Accept) links; every other state is a state page with no document data.
 */
export async function getPublicQuotation(token: string): Promise<PublicQuotation> {
  const r = await resolveToken(token, '/q')
  if (r.state === 'invalid') return { state: 'invalid', view: null, contact: await clientContact(), replacedBy: null, record: null }
  const readable = r.state === 'active' || r.state === 'generating' || r.state === 'replaced'
  const snapshot = r.version?.dataSnapshot
  const view = readable && isEstimateSnapshot(snapshot) ? buildClientQuotationView(snapshot) : null
  return {
    // A link whose snapshot is not an issued quotation is never shown as one.
    state: readable && !view ? 'withdrawn' : r.state,
    view,
    contact: await clientContact(view?.preparedBy ?? null),
    replacedBy: r.state === 'replaced' ? await replacement(r.link.replacedByDocumentId) : null,
    record: recordOf(r),
  }
}

/** Only what the expired / withdrawn / invalid state pages need: the contact line. */
export async function getLinkStateOnly(
  token: string,
  prefix: LinkPrefix
): Promise<{ state: ClientLinkState; contact: ClientContact; documentNumber: string | null }> {
  const r = await resolveToken(token, prefix)
  return {
    state: r.state,
    contact: await clientContact(),
    documentNumber: r.state === 'invalid' ? null : (r.document?.number ?? null),
  }
}

/** The accept and change pages (board 229): the quotation's state and view, its lines and the upload cap. */
export async function getQuotationForm(token: string): Promise<
  PublicQuotation & { maxMb: number; lines: { no: number; label: string }[]; deliveryPrefill: string }
> {
  const [q, intake] = await Promise.all([getPublicQuotation(token), getSetting('intake')])
  const view = q.view
  const lines = view
    ? view.table.rows
        .map((r) => ({
          no: Number(r.cells[0]?.v),
          label: (r.cells[view.table.descCol]?.v ?? '').slice(0, 80),
        }))
        .filter((l) => Number.isInteger(l.no) && l.no > 0)
    : []
  const inc = view?.incoterm ?? ''
  return {
    ...q,
    maxMb: intake.maxUploadMb,
    lines,
    deliveryPrefill: /^DAP\s+/i.test(inc) ? inc.replace(/^DAP\s+/i, '') : '',
  }
}

// ── Order documents (/d) and the order status page (/s), S18-T04 ────────────────────────────

const DOC_KINDS = ['order_acknowledgement', 'proforma_invoice', 'tax_invoice', 'delivery_note'] as const

export interface PublicDocument {
  state: ClientLinkState
  view: ClientDocumentView | null
  /** Proforma only: the confirmed bank block printed for the document's currency. */
  bank: string[]
  /** Tax invoice only: what the client_invoice mirror says (Zoho is the truth). */
  status: 'Paid' | 'Part-paid' | 'Due' | null
  /** The upload cap for a payment advice (`intake.maxUploadMb`). */
  maxMb: number
  contact: ClientContact
  replacedBy: { number: string; url: string | null } | null
  record: PublicQuotation['record']
}

const STATUS_WORD: Record<string, PublicDocument['status']> = {
  paid: 'Paid',
  part_paid: 'Part-paid',
  short_paid: 'Part-paid',
  sent: 'Due',
  overdue: 'Due',
}

export async function getPublicDocument(token: string): Promise<PublicDocument> {
  const r = await resolveToken(token, '/d')
  const empty = { view: null, bank: [], status: null, replacedBy: null, maxMb: 20 }
  if (r.state === 'invalid') return { state: 'invalid', ...empty, contact: await clientContact(), record: null }
  const kind = r.document?.kind
  const snapshot = r.version?.dataSnapshot
  const readable = r.state === 'active' || r.state === 'generating' || r.state === 'replaced'
  const view =
    readable && kind && (DOC_KINDS as readonly string[]).includes(kind) && isHouseSnapshot(snapshot)
      ? buildClientDocumentView(snapshot, kind as ClientDocKind)
      : null
  const [bank, invoice, intake] = await Promise.all([
    view?.bankCurrency ? bankLines(view.bankCurrency) : Promise.resolve([] as string[]),
    view?.kind === 'tax_invoice' && r.document
      ? opsDb.clientInvoice.findUnique({ where: { documentId: r.document.id }, select: { status: true } })
      : Promise.resolve(null),
    getSetting('intake'),
  ])
  return {
    state: readable && !view ? 'withdrawn' : r.state,
    view,
    bank,
    status: invoice ? (STATUS_WORD[invoice.status] ?? null) : null,
    maxMb: intake.maxUploadMb,
    contact: await clientContact(),
    replacedBy: r.state === 'replaced' ? await replacement(r.link.replacedByDocumentId) : null,
    record: recordOf(r),
  }
}

export interface PublicOrderStatus {
  state: ClientLinkState
  ref: string | null
  steps: OrderStatusStep[]
  latest: { at: string; text: string } | null
  documents: { label: string; url: string }[]
  contact: ClientContact
  record: PublicQuotation['record']
}

const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' })
const short = (d: Date | null | undefined) => (d ? SHORT.format(d).replace('Sept', 'Sep') : null)

/**
 * /s/<token>: where the order stands, from its stage, with the latest update KB wrote for the client and links to
 * the order's own shared documents. Never a supplier, factory or forwarder: the order row's client-facing fields
 * only. Off by default (`links.share_defaults.order_status`): without a live link the page is "No longer available".
 */
export async function getPublicOrderStatus(token: string): Promise<PublicOrderStatus> {
  const r = await resolveToken(token, '/s')
  const base = { ref: null, steps: [], latest: null, documents: [] }
  if (r.state === 'invalid') return { state: 'invalid', ...base, contact: await clientContact(), record: null }
  if (r.state !== 'active' || !r.link.orderId)
    return { state: r.state === 'generating' ? 'active' : r.state, ...base, contact: await clientContact(), record: null }
  const o = await opsDb.order.findUnique({
    where: { id: r.link.orderId },
    select: {
      ref: true,
      stage: true,
      stageChangedAt: true,
      latestReadyDate: true,
      requiredDeliveryDate: true,
      clientStatusNote: true,
      clientStatusNoteAt: true,
    },
  })
  if (!o || o.stage === 'cancelled')
    return { state: 'withdrawn', ...base, contact: await clientContact(), record: null }
  return {
    state: 'active',
    ref: o.ref,
    steps: orderStatusSteps(o.stage, {
      stageDate: short(o.stageChangedAt),
      estDelivery: short(o.requiredDeliveryDate ?? o.latestReadyDate),
    }),
    latest: o.clientStatusNote
      ? { at: short(o.clientStatusNoteAt ?? o.stageChangedAt) ?? '', text: o.clientStatusNote }
      : null,
    documents: await Promise.all(
      (
        await opsDb.shareLink.findMany({
          where: {
            status: 'active',
            expiresAt: { gt: new Date() },
            document: { orderId: r.link.orderId, status: { notIn: ['void', 'cancelled'] } },
          },
          orderBy: { createdAt: 'asc' },
          select: { lid: true, expiresAt: true, pathPrefix: true, document: { select: { number: true } } },
        })
      ).map(async (l) => ({ label: l.document?.number ?? 'Document', url: await linkUrl(l) }))
    ),
    contact: await clientContact(),
    record: { link: { id: r.link.id, documentId: null, openCount: r.link.openCount }, doc: null },
  }
}

/**
 * /q/legacy/<code> (S21-T07): an old website quotation link. Verified with the website's secret; the imported
 * quotation rendered with the client columns only (C36), from the live record (an imported quotation has no issued
 * snapshot), its stored PDF and whether Operations replaced it since.
 */
export type PublicLegacyQuotation =
  | { state: 'expired' | 'missing'; contact: ClientContact }
  | {
      state: 'active' | 'replaced'
      contact: ClientContact
      view: ClientQuotationView
      pdf: boolean
      replacedBy: { number: string } | null
      record: LegacyQuotation
    }

export async function getLegacyQuotation(code: string, token: string | null): Promise<PublicLegacyQuotation> {
  const check = verifyLegacyLink(token, code)
  if (!check.ok) return { state: 'expired', contact: await clientContact() }
  const q = await findLegacyQuotation(code)
  if (!q) return { state: 'missing', contact: await clientContact() }
  const doc = await quotationDocument(q.quotationId, q.number ? { number: q.number } : {})
  if (!isEstimateSnapshot(doc.data)) return { state: 'missing', contact: await clientContact() }
  const view = buildClientQuotationView(doc.data)
  return {
    state: q.replacedBy ? 'replaced' : 'active',
    contact: await clientContact(view.preparedBy || null),
    view,
    pdf: !!q.pdfFileId,
    replacedBy: q.replacedBy,
    record: q,
  }
}
