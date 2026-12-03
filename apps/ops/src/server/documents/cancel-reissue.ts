import 'server-only'
import type { DocKind, DocumentData, OrderExceptionStatus } from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { renderDocumentPdf } from '@indus/ops-pdf'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { clientThread } from '../enquiry/client-thread'
import {
  cancelInTx,
  draftExceptionEmail,
  openException,
  resolveException,
  type ExceptionEmailDraft,
} from '../orders/exceptions/service'
import { OPS_BUCKETS } from '../storage/buckets'
import { getStorage } from '../storage/storage'
import { loadLetterhead } from './assets'
import { pdfPageCount, sha256OfBytes } from './hash'
import { documentKey, downloadName } from './keys'
import { mailboxRoleFor, RECORD_KIND } from './kinds'
import { changeDocumentStatus } from './status'

/**
 * Board 201 · Cancel and reissue any document (S28-T07). An issued file is immutable, so a cancellation is a new
 * version of the old document carrying "CANCELLED" across every page (rendered from the same snapshot; the issued
 * file is never touched), and the old document goes to superseded with its reason. A new document takes its place
 * as a draft with the number "<base>-R<n>" and points at it (supersedesId); it is approved and sent through its own
 * flow (OA #26, PI, supplier PO #28 by the Owner …). The old document's active online links move to "replaced", so
 * the client page shows the revision. A correction email is drafted from the mailbox the original went out on
 * (sales@ for client documents, purchase@ in the PO thread for a supplier PO), checked in its direction.
 *
 * Tax invoices are never cancelled: they are corrected by a credit note and a new invoice (the machine, this
 * service and the database trigger all refuse). A quotation is revised from its own page (R<n>, S23).
 * Undo inside 5 minutes: the old document returns to its status and version, the draft is voided, the links come
 * back; nothing has left.
 *
 * (decision) The "-R<n>" number is derived from the issued base and not registered in issued_number: revisions of
 * order documents never leave a sequence's range. The correction email names the corrected document; the document
 * itself is attached when it is sent through its own flow.
 */
type By = { id: string; role: 'owner' | 'helper' }
export type ReissueReason = $Enums.ReissueReason

const REISSUABLE: ReadonlyArray<$Enums.DocumentKind> = [
  'order_acknowledgement',
  'proforma_invoice',
  'supplier_po',
  'delivery_note',
  'packing_list',
  'collection_note',
]
const DOC_KIND: Partial<Record<$Enums.DocumentKind, DocKind>> = Object.fromEntries(
  Object.entries(RECORD_KIND).map(([k, v]) => [v, k as DocKind])
)
const UNDO_MS = 5 * 60_000
const LABEL: Partial<Record<$Enums.DocumentKind, string>> = {
  order_acknowledgement: 'order acknowledgement',
  proforma_invoice: 'proforma invoice',
  supplier_po: 'purchase order',
  delivery_note: 'delivery note',
  packing_list: 'packing list',
  collection_note: 'collection note',
}
export const REASON_WORD: Record<ReissueReason, string> = {
  wrong_price: 'Wrong price',
  wrong_address: 'Wrong address',
  wrong_quantity: 'Wrong quantity',
  wrong_attachment: 'Wrong attachment',
  client_request: 'Client request',
  typo: 'Typo',
  other: 'Other',
}

interface ReissueEffects {
  reissue?: {
    oldDocumentId: string
    newDocumentId: string
    oldStatus: 'approved' | 'sent'
    oldVersion: number
    cancelledVersionId: string
    replacedLinkIds: string[]
    at: string
  }
  emails?: ExceptionEmailDraft[]
}

async function loadDoc(documentId: string) {
  const d = await opsDb.document.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      kind: true,
      direction: true,
      number: true,
      revision: true,
      status: true,
      currentVersion: true,
      orderId: true,
      enquiryId: true,
      companyId: true,
      subjectType: true,
      subjectId: true,
      sentAt: true,
      versions: {
        orderBy: { version: 'desc' },
        take: 1,
        select: { version: true, dataSnapshot: true, templateId: true },
      },
    },
  })
  if (!d) throw new SafeError('That document was not found.')
  return d
}

/** Why this document cannot be cancelled and reissued here, or null. */
export function reissueRefusal(d: {
  kind: $Enums.DocumentKind
  direction: string
  status: string
  orderId: string | null
}): string | null {
  if (d.kind === 'tax_invoice')
    return 'Tax invoices are corrected by a credit note and a new invoice'
  if (d.kind === 'quotation') return 'A quotation is revised from its own page'
  if (d.direction !== 'produced') return 'Only a document Indus issued is reissued'
  if (!REISSUABLE.includes(d.kind)) return 'This document is not reissued here'
  if (!['approved', 'sent'].includes(d.status)) return 'Only an issued document is reissued'
  if (!d.orderId) return 'Only an order document is reissued here'
  return null
}

export async function cancelAndReissueDocument(
  by: By,
  i: { documentId: string; reason: ReissueReason; note: string | null }
): Promise<{ exceptionId: string; newDocumentId: string; number: string }> {
  const d = await loadDoc(i.documentId)
  const refused = reissueRefusal(d)
  if (refused) throw new SafeError(refused)
  if (d.kind === 'supplier_po' && by.role !== 'owner')
    throw new SafeError('Only the Owner reissues a supplier PO.')
  const v = d.versions[0]
  if (!v?.dataSnapshot) throw new SafeError('That document has no issued version to cancel.')
  const kind = DOC_KIND[d.kind]!
  // 1. The cancelled version: the same snapshot with CANCELLED across it, rendered outside any transaction.
  const { letterhead, assets } = await loadLetterhead({ role: mailboxRoleFor(kind) })
  const bytes = await renderDocumentPdf(
    v.dataSnapshot as unknown as DocumentData,
    letterhead,
    assets,
    {
      watermark: 'CANCELLED',
    }
  )
  const sha256 = sha256OfBytes(bytes)
  const now = new Date()
  const key = documentKey({
    kind: d.kind,
    issuedAt: now,
    number: `${d.number ?? 'document'}-cancelled`,
    revision: d.revision,
    sha256,
  })
  const { existed } = await getStorage().upload(
    OPS_BUCKETS.documents,
    key,
    bytes,
    'application/pdf'
  )
  if (existed) throw new SafeError('That cancelled copy already exists; reload the page.')
  const base = (d.number ?? '').replace(/-R\d+$/, '')
  const chain = await opsDb.document.count({
    where: { kind: d.kind, number: { startsWith: `${base}-R` } },
  })
  const number = `${base}-R${chain + 1}`
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const file = await tx.storedFile.create({
      data: {
        bucket: OPS_BUCKETS.documents,
        path: key,
        filename: downloadName(`${d.number ?? 'document'}-CANCELLED`, d.revision),
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        sha256,
        pageCount: pdfPageCount(bytes),
        source: 'generated',
        uploadedById: by.id,
      },
      select: { id: true },
    })
    const cancelled = await tx.documentVersion.create({
      data: {
        documentId: d.id,
        version: d.currentVersion + 1,
        fileId: file.id,
        templateId: v.templateId,
        dataSnapshot: v.dataSnapshot as Prisma.InputJsonValue,
        watermark: 'Cancelled',
        note: `${REASON_WORD[i.reason]}${i.note?.trim() ? ` · ${i.note.trim()}` : ''}`,
        sha256,
        renderedAt: now,
        createdByKind: 'user',
        createdById: by.id,
      },
      select: { id: true },
    })
    // 2. The old document is superseded, with its reason; the new one is a draft that points at it.
    const oldStatus = (await changeDocumentStatus(tx, {
      documentId: d.id,
      to: 'superseded',
      ctx: { reissueReason: i.reason },
      data: {
        currentVersion: d.currentVersion + 1,
        reissueReason: i.reason,
        reissueNote: i.note?.trim() || null,
        cancelledAt: now,
        cancelledById: by.id,
      },
    })) as 'approved' | 'sent'
    const next = await tx.document.create({
      data: {
        kind: d.kind,
        direction: 'produced',
        number,
        revision: d.revision + 1,
        enquiryId: d.enquiryId,
        orderId: d.orderId,
        companyId: d.companyId,
        subjectType: d.subjectType,
        subjectId: d.subjectId,
        status: 'draft',
        supersedesId: d.id,
        reissueReason: i.reason,
        reissueNote: i.note?.trim() || null,
        versions: {
          create: [
            {
              version: 1,
              templateId: v.templateId,
              dataSnapshot: v.dataSnapshot as Prisma.InputJsonValue,
              note: 'Reissue: correct the snapshot, then approve',
              createdByKind: 'user',
              createdById: by.id,
            },
          ],
        },
      },
      select: { id: true },
    })
    // 3. The online links of the old document now say "replaced".
    const links = await tx.shareLink.findMany({
      where: { documentId: d.id, status: 'active' },
      select: { id: true },
    })
    if (links.length)
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          subjectType: 'document',
          subjectId: d.id,
          changes: [{ field: 'share_link', before: 'active', after: 'replaced', kind: 'link' }],
          note: `Replaced by ${number}`,
        },
        (t) =>
          t.shareLink.updateMany({
            where: { id: { in: links.map((l) => l.id) } },
            data: { status: 'replaced', replacedByDocumentId: next.id },
          })
      )
    // 4. The exception (board 201) carries the correction email and the undo.
    const exceptionId = await openException(tx, {
      orderId: d.orderId!,
      kind: 'reissue',
      subjectType: 'document',
      subjectId: d.id,
      trigger: 'document_menu',
      title: `Cancel and reissue · ${d.number ?? ''}`.trim(),
      actor: { kind: 'user', id: by.id },
    })
    const effects: ReissueEffects = {
      reissue: {
        oldDocumentId: d.id,
        newDocumentId: next.id,
        oldStatus,
        oldVersion: d.currentVersion,
        cancelledVersionId: cancelled.id,
        replacedLinkIds: links.map((l) => l.id),
        at: now.toISOString(),
      },
    }
    await tx.orderException.update({
      where: { id: exceptionId },
      data: { effects: effects as unknown as Prisma.InputJsonValue },
    })
    return { exceptionId, newDocumentId: next.id, number }
  }, TX_OPTIONS)
}

async function loadReissue(exceptionId: string) {
  const e = await opsDb.orderException.findUnique({
    where: { id: exceptionId },
    select: { id: true, kind: true, status: true, enquiryId: true, effects: true, orderId: true },
  })
  if (!e || e.kind !== 'reissue') throw new SafeError('That reissue was not found.')
  const r = (e.effects as ReissueEffects | null)?.reissue
  if (!r) throw new SafeError('That reissue was not found.')
  return { e, r, fx: (e.effects ?? {}) as ReissueEffects }
}

/** Undo inside 5 minutes: the old document back as it was, the draft voided, the links active again. */
export async function undoReissue(by: By, exceptionId: string): Promise<void> {
  const { e, r } = await loadReissue(exceptionId)
  if (!['open', 'decided'].includes(e.status)) throw new SafeError('That reissue is closed.')
  if (Date.now() - Date.parse(r.at) > UNDO_MS)
    throw new SafeError('The undo window has passed: reissue again instead.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await changeDocumentStatus(tx, {
      documentId: r.newDocumentId,
      to: 'void',
      data: { reissueNote: 'Reissue undone' },
    })
    await tx.document.update({ where: { id: r.newDocumentId }, data: { supersedesId: null } })
    await tx.documentVersion.update({
      where: { id: r.cancelledVersionId },
      data: { note: 'Void: reissue undone' },
    })
    await changeDocumentStatus(tx, {
      documentId: r.oldDocumentId,
      to: r.oldStatus,
      ctx: { withinUndo: true },
      data: {
        currentVersion: r.oldVersion,
        reissueReason: null,
        reissueNote: null,
        cancelledAt: null,
        cancelledById: null,
      },
    })
    if (r.replacedLinkIds.length)
      await tx.shareLink.updateMany({
        where: { id: { in: r.replacedLinkIds }, status: 'replaced' },
        data: { status: 'active', replacedByDocumentId: null },
      })
    await cancelInTx(tx, e.id, { kind: 'user', id: by.id }, 'Reissue undone')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: e.enquiryId,
        subjectType: 'document',
        subjectId: r.oldDocumentId,
        changes: [{ field: 'reissue', before: 'reissued', after: 'undone', kind: 'decision' }],
      },
      async () => undefined
    )
  }, TX_OPTIONS)
}

/** The correction email from the mailbox the original went out on. */
export async function draftCorrectionEmail(by: By, exceptionId: string): Promise<void> {
  const { e, r } = await loadReissue(exceptionId)
  const [old, next] = await Promise.all([
    opsDb.document.findUniqueOrThrow({
      where: { id: r.oldDocumentId },
      select: { kind: true, number: true, reissueReason: true, subjectId: true },
    }),
    opsDb.document.findUniqueOrThrow({ where: { id: r.newDocumentId }, select: { number: true } }),
  ])
  const what = LABEL[old.kind] ?? 'document'
  const reason = old.reissueReason ? REASON_WORD[old.reissueReason].toLowerCase() : 'a correction'
  if (old.kind === 'supplier_po') {
    const po = old.subjectId
      ? await opsDb.supplierPo.findUnique({
          where: { id: old.subjectId },
          select: { id: true, contact: { select: { firstName: true, email: true } } },
        })
      : null
    if (!po?.contact?.email) throw new SafeError('The supplier PO has no contact email.')
    await draftExceptionEmail(
      e.id,
      {
        purpose: 'correction',
        mailbox: 'purchase',
        supplierPoId: po.id,
        to: [po.contact.email],
        subject: `Corrected ${what} · ${next.number ?? ''}`.trim(),
        body: [
          `Dear ${po.contact.firstName ?? 'Sir or Madam'},`,
          `Please disregard our ${what} ${old.number ?? ''} (${reason}). The corrected ${what} ${next.number ?? ''} follows and replaces it.`,
          'Kind regards,',
        ].join('\n\n'),
        kind: 'supplier_po_amendment',
        statesClientAmount: false,
      },
      by.id
    )
    return
  }
  const thread = await clientThread(e.enquiryId)
  if (!thread.contact?.email) throw new SafeError('The client has no email on file.')
  await draftExceptionEmail(
    e.id,
    {
      purpose: 'correction',
      mailbox: 'sales',
      supplierPoId: null,
      to: [thread.contact.email],
      subject: `Corrected ${what} · ${next.number ?? ''}`.trim(),
      body: [
        `Dear ${thread.contact.firstName ?? 'Sir or Madam'},`,
        `Please disregard our ${what} ${old.number ?? ''} (${reason}). The corrected ${what} ${next.number ?? ''} follows and replaces it; the online link now points to it.`,
        'Kind regards,',
      ].join('\n\n'),
      kind: 'client_order_change',
      statesClientAmount: false,
    },
    by.id
  )
}

export async function closeReissue(by: By, exceptionId: string): Promise<void> {
  const { e } = await loadReissue(exceptionId)
  if (!['open', 'decided'].includes(e.status)) throw new SafeError('That reissue is closed.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await resolveException(tx, e.id, { kind: 'user', id: by.id })
  }, TX_OPTIONS)
}

/* ------------------------------------------------------------------ view ------------------------------------- */

export interface ReissueView {
  orderRef: string
  exceptionId: string | null
  status: OrderExceptionStatus | null
  /** Issued documents of the order that can be picked. */
  documents: Array<{
    id: string
    kind: $Enums.DocumentKind
    label: string
    number: string | null
    status: string
    refusal: string | null
  }>
  old: {
    id: string
    number: string | null
    kind: string
    status: string
    reason: string | null
  } | null
  next: { id: string; number: string | null; status: string } | null
  undoUntil: string | null
  /** The client opened the original online (YYYY-MM-DD): they may act on it. */
  openedOnline: string | null
  emails: Array<ExceptionEmailDraft & { state: string | null }>
}

export async function reissueView(orderRef: string): Promise<ReissueView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: { id: true, ref: true },
  })
  if (!o) return null
  const [docs, ex] = await Promise.all([
    opsDb.document.findMany({
      where: { orderId: o.id, direction: 'produced', status: { in: ['approved', 'sent'] } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, kind: true, number: true, status: true, direction: true, orderId: true },
    }),
    opsDb.orderException.findMany({
      where: { orderId: o.id, kind: 'reissue' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, effects: true },
    }),
  ])
  const pick = ex.find((x) => ['open', 'decided'].includes(x.status)) ?? null
  const base: ReissueView = {
    orderRef: o.ref,
    exceptionId: pick?.id ?? null,
    status: (pick?.status as OrderExceptionStatus | undefined) ?? null,
    documents: docs.map((d) => ({
      id: d.id,
      kind: d.kind,
      label: LABEL[d.kind] ?? d.kind.replace(/_/g, ' '),
      number: d.number,
      status: d.status,
      refusal: reissueRefusal(d),
    })),
    old: null,
    next: null,
    undoUntil: null,
    openedOnline: null,
    emails: [],
  }
  const r = (pick?.effects as ReissueEffects | null)?.reissue
  if (!pick || !r) return base
  const [old, next, accepted, actions] = await Promise.all([
    opsDb.document.findUnique({
      where: { id: r.oldDocumentId },
      select: { id: true, number: true, kind: true, status: true, reissueReason: true },
    }),
    opsDb.document.findUnique({
      where: { id: r.newDocumentId },
      select: { id: true, number: true, status: true },
    }),
    opsDb.shareLink.findFirst({
      where: { id: { in: r.replacedLinkIds }, lastOpenedAt: { not: null } },
      orderBy: { lastOpenedAt: 'desc' },
      select: { lastOpenedAt: true },
    }),
    opsDb.assistantAction.findMany({
      where: { actionKey: 'order_exception_email', subjectId: pick.id },
      orderBy: { createdAt: 'desc' },
      select: { state: true, inputs: true },
    }),
  ])
  const emails = ((pick.effects ?? {}) as ReissueEffects).emails ?? []
  const until = Date.parse(r.at) + UNDO_MS
  return {
    ...base,
    old: old
      ? {
          id: old.id,
          number: old.number,
          kind: LABEL[old.kind] ?? old.kind,
          status: old.status,
          reason: old.reissueReason ? REASON_WORD[old.reissueReason] : null,
        }
      : null,
    next: next ? { id: next.id, number: next.number, status: next.status } : null,
    undoUntil: until > Date.now() ? new Date(until).toISOString() : null,
    openedOnline: accepted?.lastOpenedAt?.toISOString().slice(0, 10) ?? null,
    emails: emails.map((d) => ({
      ...d,
      state:
        actions.find((a) => (a.inputs as { purpose?: string } | null)?.purpose === d.purpose)
          ?.state ?? null,
    })),
  }
}
