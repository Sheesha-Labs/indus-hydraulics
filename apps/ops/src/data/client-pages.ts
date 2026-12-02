import 'server-only'
import {
  buildClientQuotationView,
  isEstimateSnapshot,
  type ClientQuotationView,
  type LinkPrefix,
  type LinkState,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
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
