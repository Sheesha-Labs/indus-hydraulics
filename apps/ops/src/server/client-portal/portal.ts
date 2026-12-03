import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { opsDb, type Prisma } from '@indus/ops-db'
import type { ClientCallContext } from '../../lib/define-client-action'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestActionQuietly } from '../assistant/request'
import type { ActionRequest } from '../assistant/types'
import { writeTracked } from '../assistant/write-tracked'
import {
  createSupplierUpload,
  recordSupplierFile,
  verifySupplierObject,
  type VerifiedSupplierFile,
} from '../directory/document-files'
import { clientThread } from '../enquiry/client-thread'
import { raiseNotification } from '../notify/raise'
import { notifyKey } from '../notify/resolvers'

/**
 * What a client does on a quotation link (S18-T03, board 229; 08 §6; ADR-21): accept with their PO, ask for changes,
 * and (S18-T04) upload a payment advice. An acceptance is not an order: it is a client PO document, a submission, an
 * event, the quotation's client status and a "PO arrives" Review card for the PO check (S22). A change request is a
 * submission, an event, the client status, an entry on the client's mail thread and a "Client reply" card.
 *
 * Files go straight from the browser to `ops-uploads/client/<linkId>/<uuid>.<ext>` through a ten-minute signed
 * upload URL (the person's file name lives in `stored_file`); before anything is recorded the server reads the
 * object back, checks its size against `intake.maxUploadMb` and its first bytes against PDF / JPEG / PNG, and
 * hashes it. One transaction writes every row or none; the Assistant is asked after the commit.
 */
/**
 * After the commit: ask #24 for its card and tell the Owner. Never throws: the client's acceptance or request is
 * recorded already, and a card that cannot be queued is reported to Sentry, not to the client.
 */
async function afterCommit(
  request: ActionRequest,
  notice: Parameters<typeof raiseNotification>[0]
): Promise<void> {
  try {
    // The action registry: requesting an action needs its definition loaded in this process.
    await import('../assistant/actions')
    await requestActionQuietly(request)
  } catch (error) {
    Sentry.captureException(error)
  }
  await raiseNotification(notice)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function clientFilePrefix(linkId: string): string {
  if (!UUID.test(linkId)) throw new Error('unsafe client file path')
  return `client/${linkId}`
}

export async function createClientUpload(
  ctx: ClientCallContext,
  file: { name: string; size: number }
): Promise<{ key: string; uploadUrl: string }> {
  return createSupplierUpload(clientFilePrefix(ctx.link.link.id), file)
}

async function verified(
  ctx: ClientCallContext,
  files: readonly { key: string; filename: string }[]
): Promise<{ v: VerifiedSupplierFile; filename: string }[]> {
  const prefix = clientFilePrefix(ctx.link.link.id)
  const out: { v: VerifiedSupplierFile; filename: string }[] = []
  for (const f of files)
    out.push({ v: await verifySupplierObject(prefix, f.key, f.filename), filename: f.filename })
  return out
}

/** The quotation behind a /q link (the issued document's subject). */
function quotationOf(ctx: ClientCallContext): { quotationId: string; documentId: string } {
  const d = ctx.link.document
  if (!d || d.kind !== 'quotation' || d.subjectType !== 'quotation' || !d.subjectId)
    throw new SafeError('This link is not a quotation.')
  return { quotationId: d.subjectId, documentId: d.id }
}

// ── Accept ───────────────────────────────────────────────────────────────────────────────────

export interface AcceptInput {
  name: string
  role?: string | undefined
  email: string
  poNumber?: string | undefined
  poToFollow: boolean
  po?: { key: string; filename: string } | undefined
  deliveryAddress?: string | undefined
  notes?: string | undefined
}

export async function acceptQuotationOnline(
  input: AcceptInput,
  ctx: ClientCallContext,
  now = new Date()
): Promise<{ submissionId: string; poToFollow: boolean }> {
  const { quotationId } = quotationOf(ctx)
  const link = ctx.link.link
  const enquiryId = ctx.link.document?.enquiryId ?? null
  const companyId = ctx.link.document?.companyId ?? null
  const files = input.po && !input.poToFollow ? await verified(ctx, [input.po]) : []
  const poNumber = input.poToFollow ? null : input.poNumber?.trim() || null
  const toFollow = input.poToFollow || (!poNumber && files.length === 0)
  // A PO number is unique per kind on documents; a number another client already used is kept in the fields.
  const taken = poNumber
    ? await opsDb.document.findFirst({
        where: { kind: 'client_po', number: poNumber, revision: 1 },
        select: { id: true },
      })
    : null
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: { clientStatus: true, number: true },
  })
  const sub = await opsDb.$transaction(async (tx) => {
    const fileId = files[0]
      ? await recordSupplierFile(tx, files[0].v, files[0].filename, 'client_portal', null)
      : null
    const doc =
      poNumber || fileId
        ? await tx.document.create({
            data: {
              kind: 'client_po',
              direction: 'received',
              status: 'received',
              number: taken ? null : poNumber,
              enquiryId,
              companyId,
              subjectType: 'quotation',
              subjectId: quotationId,
              currentVersion: 1,
              extractedFields: {
                source: 'online_acceptance',
                unverified: true,
                ...(poNumber ? { poNumber } : {}),
              } as Prisma.InputJsonValue,
              versions: { create: { version: 1, fileId, createdByKind: 'system' } },
            },
            select: { id: true },
          })
        : null
    const s = await tx.clientPortalSubmission.create({
      data: {
        shareLinkId: link.id,
        kind: 'accept',
        name: input.name.trim(),
        contactRole: input.role?.trim() || null,
        email: input.email.trim().toLowerCase(),
        poNumber,
        poToFollow: toFollow,
        deliveryAddress: input.deliveryAddress?.trim() || null,
        message: input.notes?.trim() || null,
        poFileId: fileId,
        documentId: doc?.id ?? null,
        fileIds: fileId ? [fileId] : [],
        ipHash: ctx.ipHash,
        enquiryId,
        createdAt: now,
      },
      select: { id: true },
    })
    await tx.shareLinkEvent.create({ data: { linkId: link.id, kind: 'accepted', at: now } })
    const status = toFollow ? 'po_to_follow' : 'po_received'
    await writeTracked(
      tx,
      {
        actor: { kind: 'system' },
        enquiryId,
        subjectType: 'quotation',
        subjectId: quotationId,
        changes: [{ field: 'clientStatus', before: q.clientStatus, after: status, kind: 'status' }],
        note: `Accepted online by ${input.name.trim()}${input.role ? `, ${input.role.trim()}` : ''}${toFollow ? ' · PO to follow' : poNumber ? ` · ${poNumber}` : ''}`,
      },
      (t) => t.quotation.update({ where: { id: quotationId }, data: { clientStatus: status } })
    )
    return s
  }, TX_OPTIONS)
  await afterCommit(
    {
      actionKey: 'recognise_client_po',
      subjectType: 'quotation',
      subjectId: quotationId,
      enquiryId,
      trigger: 'client_portal.accept',
      origin: 'live',
      sourceVersion: `portal-accept:${sub.id}`,
    },
    {
      event: 'po_received',
      severity: 'warning',
      title: `${q.number ?? 'A quotation'} accepted online${toFollow ? ' · PO to follow' : ''}`,
      body: `By ${input.name.trim()}${input.role ? `, ${input.role.trim()}` : ''}`,
      dedupeKey: `portal-accept:${sub.id}`,
      actionUrl: '/review',
      subjectType: 'quotation',
      subjectId: quotationId,
      ...(enquiryId ? { enquiryId } : {}),
    }
  )
  return { submissionId: sub.id, poToFollow: toFollow }
}

// ── Ask for changes ──────────────────────────────────────────────────────────────────────────

export interface ChangesInput {
  lines: number[]
  message: string
  files: { key: string; filename: string }[]
}

/** Plain text only: tags dropped, whitespace kept tidy. */
export function plainMessage(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4_000)
}

export async function submitChangeRequest(
  input: ChangesInput,
  ctx: ClientCallContext,
  now = new Date()
): Promise<{ submissionId: string }> {
  const { quotationId } = quotationOf(ctx)
  const link = ctx.link.link
  const enquiryId = ctx.link.document?.enquiryId ?? null
  const message = plainMessage(input.message)
  if (!message) throw new SafeError('Write what you would like changed.')
  const files = await verified(ctx, input.files)
  const lines = [...new Set(input.lines)]
    .filter((n) => Number.isInteger(n) && n > 0)
    .sort((a, b) => a - b)
  const [q, thread] = await Promise.all([
    opsDb.quotation.findUniqueOrThrow({
      where: { id: quotationId },
      select: { clientStatus: true, number: true },
    }),
    enquiryId ? clientThread(enquiryId).catch(() => null) : Promise.resolve(null),
  ])
  const sub = await opsDb.$transaction(async (tx) => {
    const fileIds: string[] = []
    for (const f of files)
      fileIds.push(await recordSupplierFile(tx, f.v, f.filename, 'client_portal', null))
    const s = await tx.clientPortalSubmission.create({
      data: {
        shareLinkId: link.id,
        kind: 'ask_changes',
        lineNumbers: lines,
        message,
        fileIds,
        ipHash: ctx.ipHash,
        enquiryId,
        createdAt: now,
      },
      select: { id: true },
    })
    await tx.shareLinkEvent.create({
      data: { linkId: link.id, kind: 'changes_requested', at: now },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'system' },
        enquiryId,
        subjectType: 'quotation',
        subjectId: quotationId,
        changes: [
          {
            field: 'clientStatus',
            before: q.clientStatus,
            after: 'asked_for_changes',
            kind: 'status',
          },
        ],
        note: `Asked for changes online${lines.length ? ` on line${lines.length === 1 ? '' : 's'} ${lines.join(', ')}` : ''}`,
      },
      (t) =>
        t.quotation.update({
          where: { id: quotationId },
          data: { clientStatus: 'asked_for_changes' },
        })
    )
    // The "virtual reply" in the client's thread: the Mail reading pane shows it under the thread.
    if (thread?.source?.threadId)
      await tx.activityEvent.create({
        data: {
          actorKind: 'system',
          enquiryId,
          subjectType: 'mail_thread',
          subjectId: thread.source.threadId,
          kind: 'contact',
          field: 'client_portal_reply',
          after: {
            submissionId: s.id,
            quotation: q.number,
            lines,
            message: message.slice(0, 600),
            files: files.map((f) => f.filename),
          } as Prisma.InputJsonValue,
          note: 'Change request from the online quotation',
        },
      })
    return s
  }, TX_OPTIONS)
  await afterCommit(
    {
      actionKey: 'recognise_client_po',
      subjectType: 'quotation',
      subjectId: quotationId,
      enquiryId,
      trigger: 'client_portal.changes',
      origin: 'live',
      sourceVersion: `portal-changes:${sub.id}`,
    },
    {
      event: 'client_replied',
      severity: 'info',
      title: `Change request on ${q.number ?? 'a quotation'} from the online page`,
      body: lines.length ? `Lines ${lines.join(', ')}` : 'No lines chosen',
      dedupeKey: `portal-changes:${sub.id}`,
      actionUrl: '/review',
      subjectType: 'quotation',
      subjectId: quotationId,
      ...(enquiryId ? { enquiryId } : {}),
    }
  )
  return { submissionId: sub.id }
}

// ── Payment advice (S18-T04, proforma pages only) ────────────────────────────────────────────

/**
 * A client's payment advice from a proforma page: an UNVERIFIED received document and a task for the Owner to check
 * it against Zoho (ADR-17: payments are recorded from Zoho, never from an upload). It never creates or changes a
 * payment, an invoice or an order's advance.
 */
export async function uploadPaymentAdvice(
  input: { key: string; filename: string },
  ctx: ClientCallContext,
  now = new Date()
): Promise<{ submissionId: string }> {
  const d = ctx.link.document
  if (!d || d.kind !== 'proforma_invoice')
    throw new SafeError('A payment advice goes with a proforma invoice.')
  const [file] = await verified(ctx, [input])
  const owner = await opsDb.user.findFirst({
    where: { role: 'owner', status: 'active' },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  const sub = await opsDb.$transaction(async (tx) => {
    const fileId = await recordSupplierFile(tx, file!.v, file!.filename, 'client_portal', null)
    const doc = await tx.document.create({
      data: {
        kind: 'payment_advice',
        direction: 'received',
        status: 'received',
        enquiryId: d.enquiryId,
        orderId: d.orderId,
        companyId: d.companyId,
        subjectType: 'document',
        subjectId: d.id,
        currentVersion: 1,
        extractedFields: {
          unverified: true,
          proforma: d.number,
          source: 'client_portal',
        } as Prisma.InputJsonValue,
        versions: { create: { version: 1, fileId, createdByKind: 'system' } },
      },
      select: { id: true },
    })
    const s = await tx.clientPortalSubmission.create({
      data: {
        shareLinkId: ctx.link.link.id,
        kind: 'upload_payment_advice',
        fileIds: [fileId],
        documentId: doc.id,
        ipHash: ctx.ipHash,
        enquiryId: d.enquiryId,
        createdAt: now,
      },
      select: { id: true },
    })
    await tx.shareLinkEvent.create({
      data: { linkId: ctx.link.link.id, kind: 'payment_advice_uploaded', at: now },
    })
    await tx.task.create({
      data: {
        title: `Check the payment advice for ${d.number ?? 'the proforma'} against Zoho`,
        kind: 'confirm_with_bank',
        source: 'system',
        status: 'open',
        assigneeId: owner?.id ?? null,
        enquiryId: d.enquiryId,
        subjectType: 'document',
        subjectId: doc.id,
        notes:
          'Uploaded by the client on the online proforma. Unverified: record the payment from Zoho once it shows there.',
      },
    })
    return s
  }, TX_OPTIONS)
  await raiseNotification({
    event: 'payment_advice_uploaded',
    severity: 'info',
    title: `Payment advice uploaded for ${d.number ?? 'a proforma'}`,
    body: 'Unverified: check it against Zoho.',
    dedupeKey: notifyKey('payment_advice_uploaded', sub.id),
    actionUrl: '/today',
    subjectType: 'document',
    subjectId: d.id,
    ...(d.enquiryId ? { enquiryId: d.enquiryId } : {}),
  })
  return { submissionId: sub.id }
}
