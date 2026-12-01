import 'server-only'
import { localDateKey, splitQuoted, type RfqLineRef } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { rfqEmailLines } from '../sourcing/rfq-lines'
import { getSetting } from '../settings/get'
import { loadUnits, type UnitRow } from '../intake/units'

/**
 * Step 1 of ops.quote.capture (S15-T03): everything the capture needs, as plain JSON, in a few reads and no
 * connection held afterwards. A reply is tied to its RFQ by its thread first, then by an IH-RFQ reference in the
 * subject from a sender of that supplier's domain. A manual drop names its supplier and RFQ.
 */
export interface CaptureFile {
  storedFileId: string
  bucket: string
  path: string
  filename: string
  sha256: string | null
}

export interface CaptureRfq {
  rfqId: string
  rfqRef: string
  recipientId: string
  recipientStatus: string
  enquiryId: string
  enquiryRef: string
  supplierId: string
  supplierName: string
  supplierCountry: string | null
  matchedBy: 'thread' | 'reference' | 'manual'
}

export interface CaptureContext {
  messageId: string | null
  threadId: string | null
  subject: string
  bodyText: string | null
  bodyTextHash: string | null
  freshBody: string | null
  receivedAt: string
  mailbox: string | null
  files: CaptureFile[]
  rfq: CaptureRfq | null
  lines: RfqLineRef[]
  units: UnitRow[]
  rules: { autoConfirmRequireAllSure: boolean; escalatePages: number; escalateUnsurePct: number }
  today: string
  origin: 'mail' | 'manual'
}

const RFQ_REF = /\bIH-RFQ-\d{4}-[A-Z0-9]{2,}\b/i

async function rfqOf(
  recipientId: string,
  matchedBy: CaptureRfq['matchedBy']
): Promise<CaptureRfq | null> {
  const r = await opsDb.supplierRfqRecipient.findUnique({
    where: { id: recipientId },
    select: {
      id: true,
      status: true,
      supplier: { select: { id: true, name: true, country: true } },
      rfq: { select: { id: true, ref: true, enquiry: { select: { id: true, ref: true } } } },
    },
  })
  if (!r) return null
  return {
    rfqId: r.rfq.id,
    rfqRef: r.rfq.ref,
    recipientId: r.id,
    recipientStatus: r.status,
    enquiryId: r.rfq.enquiry.id,
    enquiryRef: r.rfq.enquiry.ref,
    supplierId: r.supplier.id,
    supplierName: r.supplier.name,
    supplierCountry: r.supplier.country,
    matchedBy,
  }
}

export async function rfqLinesFor(rfqId: string): Promise<RfqLineRef[]> {
  const [lines, certs] = await Promise.all([
    rfqEmailLines(rfqId),
    opsDb.supplierRfqLine.findMany({
      where: { rfqId, droppedAt: null },
      select: {
        lineId: true,
        line: { select: { requiredCertification: true, requestedMake: true } },
      },
    }),
  ])
  const by = new Map(certs.map((c) => [c.lineId, c.line]))
  return lines.map((l) => ({
    enquiryLineId: l.lineId,
    position: l.position,
    internalRef: l.internalRef,
    partNo: l.partNo,
    // "Any approved" on the RFQ means no make was asked.
    make: by.get(l.lineId)?.requestedMake?.trim() || null,
    description: l.description,
    qty: l.qty,
    uom: l.uom,
    certification: by.get(l.lineId)?.requiredCertification ?? null,
  }))
}

async function shared(now: Date) {
  const [units, rules] = await Promise.all([loadUnits(), getSetting('capture.rules')])
  return { units, rules, today: localDateKey(now, 'Asia/Dubai') }
}

export async function loadMessageCapture(
  messageId: string,
  now = new Date()
): Promise<CaptureContext | null> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: {
      id: true,
      threadId: true,
      subject: true,
      bodyText: true,
      bodyTextHash: true,
      receivedAt: true,
      fromAddress: true,
      direction: true,
      mailbox: { select: { address: true } },
      attachments: {
        where: { fileId: { not: null } },
        select: {
          filename: true,
          sha256: true,
          file: { select: { id: true, bucket: true, path: true } },
        },
      },
      thread: {
        select: { rfqRecipients: { take: 1, orderBy: { sentAt: 'desc' }, select: { id: true } } },
      },
    },
  })
  if (!m || m.direction !== 'inbound') return null
  let recipientId = m.thread.rfqRecipients[0]?.id ?? null
  let matchedBy: CaptureRfq['matchedBy'] = 'thread'
  if (!recipientId) {
    const ref = RFQ_REF.exec(m.subject ?? '')?.[0]?.toUpperCase()
    const domain = m.fromAddress.split('@')[1]?.toLowerCase() ?? ''
    if (ref && domain) {
      const r = await opsDb.supplierRfqRecipient.findFirst({
        where: {
          rfq: { ref },
          supplier: { OR: [{ primaryDomain: domain }, { domains: { has: domain } }] },
        },
        select: { id: true },
      })
      recipientId = r?.id ?? null
      matchedBy = 'reference'
    }
  }
  const rfq = recipientId ? await rfqOf(recipientId, matchedBy) : null
  return {
    messageId: m.id,
    threadId: m.threadId,
    subject: m.subject ?? '',
    bodyText: m.bodyText,
    bodyTextHash: m.bodyTextHash,
    freshBody: m.bodyText ? splitQuoted(m.bodyText).fresh : null,
    receivedAt: m.receivedAt.toISOString(),
    mailbox: m.mailbox.address,
    files: m.attachments.flatMap((a) =>
      a.file
        ? [
            {
              storedFileId: a.file.id,
              bucket: a.file.bucket,
              path: a.file.path,
              filename: a.filename,
              sha256: a.sha256,
            },
          ]
        : []
    ),
    rfq,
    lines: rfq ? await rfqLinesFor(rfq.rfqId) : [],
    ...(await shared(now)),
    origin: 'mail',
  }
}

/** A manual drop (board 147): a stored file (or pasted text stored as one) for a chosen supplier's RFQ. */
export async function loadManualCapture(
  args: { recipientId: string; storedFileId: string },
  now = new Date()
): Promise<CaptureContext | null> {
  const [rfq, f] = await Promise.all([
    rfqOf(args.recipientId, 'manual'),
    opsDb.storedFile.findUnique({
      where: { id: args.storedFileId },
      select: { id: true, bucket: true, path: true, filename: true, sha256: true },
    }),
  ])
  if (!rfq || !f) return null
  return {
    messageId: null,
    threadId: null,
    subject: `Manual drop for ${rfq.rfqRef}`,
    bodyText: null,
    bodyTextHash: null,
    freshBody: null,
    receivedAt: now.toISOString(),
    mailbox: null,
    files: [
      {
        storedFileId: f.id,
        bucket: f.bucket,
        path: f.path,
        filename: f.filename,
        sha256: f.sha256,
      },
    ],
    rfq,
    lines: await rfqLinesFor(rfq.rfqId),
    ...(await shared(now)),
    origin: 'manual',
  }
}
