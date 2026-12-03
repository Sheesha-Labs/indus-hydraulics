import 'server-only'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { confirmUpload, createUpload } from '../storage/uploads'
import { generateShippingDoc } from './shipping-docs'
import { syncOrderStageFromShipments } from './stage'

/**
 * Board 45 · delivery and proof of delivery (S26-T02). Tracking events move a shipment forward (collected, in
 * transit, arrived, customs cleared, out for delivery); the order follows its least advanced open shipment. Delivery
 * closes only on the signed copy: a photo of the signed delivery note is uploaded (magic bytes checked), recorded as a
 * proof_of_delivery document with who received it, when, and whether it is stamped; then the condition is recorded —
 * in full, with remarks (a claim task for the Owner), or partial (a balance shipment with the undelivered
 * quantities and its own -0n delivery note).
 *
 * (decision) The model readings (tracking mail, the POD photo) are not built in this sprint: a person enters the
 * event and the signer as written; nothing closes delivery without the uploaded copy (service and database CHECK).
 */
type Actor = { id: string; role: 'owner' | 'helper' }
const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)

export const TRACKING_KINDS = [
  'collected',
  'departed',
  'arrived',
  'customs_cleared',
  'out_for_delivery',
  'note',
] as const
export type TrackingKind = (typeof TRACKING_KINDS)[number]
const STATUS_AFTER: Partial<Record<TrackingKind, $Enums.ShipmentStatus>> = {
  collected: 'collected',
  departed: 'in_transit',
  arrived: 'arrived',
  customs_cleared: 'customs_cleared',
  out_for_delivery: 'out_for_delivery',
}
const ORDER: $Enums.ShipmentStatus[] = [
  'planned',
  'booked',
  'ready_for_collection',
  'collected',
  'in_transit',
  'arrived',
  'customs_cleared',
  'out_for_delivery',
]

export interface DeliveryShipment {
  id: string
  label: string
  status: $Enums.ShipmentStatus
  eta: string | null
  events: Array<{
    at: string
    kind: string
    location: string | null
    text: string | null
    clientVisible: boolean
  }>
  dn: { id: string; number: string | null } | null
  pod: {
    receivedBy: string | null
    signedAt: string | null
    stamp: boolean | null
    photos: number
  } | null
  condition: $Enums.DeliveryCondition | null
  lines: Array<{ orderLineId: string; lineNo: number; description: string; qty: number }>
}
export interface DeliveryView {
  ref: string
  orderId: string
  stage: string
  clientDate: string | null
  shipments: DeliveryShipment[]
}

export async function deliveryView(ref: string): Promise<DeliveryView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      stage: true,
      requiredDeliveryDate: true,
      shipments: {
        where: { status: { not: 'cancelled' } },
        orderBy: { seq: 'asc' },
        select: {
          id: true,
          label: true,
          status: true,
          eta: true,
          podReceivedBy: true,
          podSignedAt: true,
          podStampPresent: true,
          podPhotoFileIds: true,
          podDocumentId: true,
          deliveryCondition: true,
          events: {
            orderBy: { at: 'asc' },
            select: { at: true, kind: true, location: true, text: true, clientVisible: true },
          },
          lines: {
            select: {
              qty: true,
              orderLine: { select: { id: true, lineNo: true, description: true } },
            },
          },
        },
      },
    },
  })
  if (!o) return null
  const dns = await opsDb.document.findMany({
    where: {
      orderId: o.id,
      kind: 'delivery_note',
      subjectType: 'shipment',
      status: { in: ['approved', 'sent'] },
    },
    select: { id: true, number: true, subjectId: true },
  })
  return {
    ref: o.ref,
    orderId: o.id,
    stage: o.stage,
    clientDate: key(o.requiredDeliveryDate),
    shipments: o.shipments.map((s) => ({
      id: s.id,
      label: s.label,
      status: s.status,
      eta: key(s.eta),
      events: s.events.map((e) => ({ ...e, at: e.at.toISOString() })),
      dn: dns.find((d) => d.subjectId === s.id) ?? null,
      pod: s.podDocumentId
        ? {
            receivedBy: s.podReceivedBy,
            signedAt: s.podSignedAt?.toISOString() ?? null,
            stamp: s.podStampPresent,
            photos: s.podPhotoFileIds.length,
          }
        : null,
      condition: s.deliveryCondition,
      lines: s.lines
        .map((l) => ({
          orderLineId: l.orderLine.id,
          lineNo: l.orderLine.lineNo,
          description: l.orderLine.description,
          qty: Number(l.qty),
        }))
        .sort((a, b) => a.lineNo - b.lineNo),
    })),
  }
}

/** A tracking event (a person's entry); the shipment moves forward with it, and the order follows its shipments. */
export async function recordTrackingEvent(
  by: Actor,
  i: {
    shipmentId: string
    at: string
    kind: TrackingKind
    location: string | null
    text: string | null
    clientVisible: boolean
  }
): Promise<void> {
  const at = new Date(i.at)
  if (Number.isNaN(at.getTime())) throw new SafeError('Give the date and time of the event.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const s = await tx.shipment.findUnique({
      where: { id: i.shipmentId },
      select: { status: true, orderId: true, order: { select: { enquiryId: true } } },
    })
    if (!s) throw new SafeError('That shipment was not found.')
    await tx.shipmentEvent.create({
      data: {
        shipmentId: i.shipmentId,
        at,
        kind: i.kind,
        location: i.location?.trim() || null,
        text: i.text?.trim() || null,
        clientVisible: i.clientVisible,
      },
    })
    const to = STATUS_AFTER[i.kind]
    if (to && ORDER.indexOf(to) > ORDER.indexOf(s.status))
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          enquiryId: s.order.enquiryId,
          subjectType: 'shipment',
          subjectId: i.shipmentId,
          changes: [{ field: 'status', before: s.status, after: to, kind: 'status' }],
        },
        (t) =>
          t.shipment.update({
            where: { id: i.shipmentId },
            data: { status: to, ...(to === 'collected' ? { collectedAt: at } : {}) },
          })
      )
    await syncOrderStageFromShipments(tx, s.orderId, { kind: 'user', id: by.id })
  }, TX_OPTIONS)
}

/** Board 45: the delivery note of a shipment (approved, shown on the well). */
export async function generateDeliveryNote(
  by: Actor,
  orderRef: string,
  shipmentId: string
): Promise<string> {
  return generateShippingDoc(by, orderRef, shipmentId, 'dn')
}

/** "Upload signed copy", step 1: a signed upload URL for a photo of the signed DN. */
export async function startPodUpload(i: {
  shipmentId: string
  filename: string
  size: number
  mime: string
}) {
  return createUpload({
    kind: 'pod',
    recordType: 'shipment',
    recordId: i.shipmentId,
    filename: i.filename,
    size: i.size,
    mime: i.mime,
  })
}

/**
 * Step 2: the uploaded photo verified (magic bytes, size) and recorded as the proof of delivery, with who signed it,
 * when, and whether it is stamped, as a person read them from the copy.
 */
export async function confirmPod(
  by: Actor,
  i: {
    shipmentId: string
    key: string
    filename: string
    receivedBy: string
    signedAt: string
    stampPresent: boolean
  }
): Promise<string> {
  const signedAt = new Date(i.signedAt)
  if (Number.isNaN(signedAt.getTime())) throw new SafeError('Give the date and time it was signed.')
  if (!i.receivedBy.trim()) throw new SafeError('Write the name as it is on the copy.')
  const s = await opsDb.shipment.findUnique({
    where: { id: i.shipmentId },
    select: {
      orderId: true,
      podPhotoFileIds: true,
      order: { select: { enquiryId: true, clientId: true } },
    },
  })
  if (!s) throw new SafeError('That shipment was not found.')
  const file = await confirmUpload(
    { kind: 'pod', recordType: 'shipment', recordId: i.shipmentId },
    i.key,
    i.filename,
    by.id
  )
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const doc = await tx.document.create({
      data: {
        kind: 'proof_of_delivery',
        direction: 'received',
        status: 'received',
        orderId: s.orderId,
        enquiryId: s.order.enquiryId,
        companyId: s.order.clientId,
        subjectType: 'shipment',
        subjectId: i.shipmentId,
      },
      select: { id: true },
    })
    await tx.documentVersion.create({
      data: {
        documentId: doc.id,
        version: 1,
        fileId: file.fileId,
        sha256: (
          await tx.storedFile.findUniqueOrThrow({
            where: { id: file.fileId },
            select: { sha256: true },
          })
        ).sha256,
        renderedAt: new Date(),
        createdByKind: 'user',
        createdById: by.id,
      },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: s.order.enquiryId,
        subjectType: 'shipment',
        subjectId: i.shipmentId,
        changes: [
          {
            field: 'pod',
            before: null,
            after: `${i.receivedBy.trim()} · ${i.signedAt}`,
            kind: 'other',
          },
        ],
        note: 'Signed copy uploaded',
      },
      (t) =>
        t.shipment.update({
          where: { id: i.shipmentId },
          data: {
            podDocumentId: doc.id,
            podReceivedBy: i.receivedBy.trim(),
            podSignedAt: signedAt,
            podStampPresent: i.stampPresent,
            podPhotoFileIds: [...s.podPhotoFileIds, file.fileId],
          },
        })
    )
    return doc.id
  }, TX_OPTIONS)
}

export interface Remark {
  orderLineId: string
  kind: 'damage' | 'shortage' | 'other'
  qty: number | null
  note: string
}

/**
 * Board 45 "condition": refused without the signed copy (and by the database CHECK). In full → delivered; with
 * remarks → delivered_with_remarks and one claim task for the Owner; partial → partially_delivered and a balance
 * shipment (next label) with the undelivered quantities. The order follows its least advanced open shipment.
 */
export async function recordDeliveryCondition(
  by: Actor,
  i: { shipmentId: string; condition: $Enums.DeliveryCondition; remarks: Remark[] }
): Promise<{ balanceShipmentId: string | null }> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const s = await tx.shipment.findUnique({
      where: { id: i.shipmentId },
      select: {
        orderId: true,
        status: true,
        podDocumentId: true,
        podSignedAt: true,
        seq: true,
        order: { select: { ref: true, enquiryId: true } },
        lines: { select: { orderLineId: true, qty: true } },
      },
    })
    if (!s) throw new SafeError('That shipment was not found.')
    if (!s.podDocumentId) throw new SafeError('Delivery closes when the signed copy is uploaded.')
    if (['delivered', 'delivered_with_remarks', 'partially_delivered'].includes(s.status))
      throw new SafeError('This shipment is already delivered.')
    if (i.condition !== 'accepted_in_full' && !i.remarks.length)
      throw new SafeError('Add what was wrong, line by line.')
    const to: $Enums.ShipmentStatus =
      i.condition === 'accepted_in_full'
        ? 'delivered'
        : i.condition === 'accepted_with_remarks'
          ? 'delivered_with_remarks'
          : 'partially_delivered'
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: s.order.enquiryId,
        subjectType: 'shipment',
        subjectId: i.shipmentId,
        changes: [{ field: 'status', before: s.status, after: to, kind: 'status' }],
        note: i.remarks.length
          ? `${i.remarks.length} remark${i.remarks.length === 1 ? '' : 's'}`
          : 'Accepted in full',
      },
      (t) =>
        t.shipment.update({
          where: { id: i.shipmentId },
          data: {
            status: to,
            deliveryCondition: i.condition,
            deliveredAt: s.podSignedAt ?? new Date(),
            deliveryRemarks: i.remarks.length
              ? (i.remarks as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
          },
        })
    )
    let balanceShipmentId: string | null = null
    if (i.condition === 'accepted_with_remarks') {
      const owner = await tx.user.findFirst({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
      await tx.task.create({
        data: {
          title: `Open a claim for ${s.order.ref} (${i.remarks.length} remark${i.remarks.length === 1 ? '' : 's'})`,
          kind: 'general',
          source: 'assistant',
          dueAt: new Date(),
          assigneeId: owner?.id ?? null,
          enquiryId: s.order.enquiryId,
          subjectType: 'shipment',
          subjectId: i.shipmentId,
          notes: i.remarks.map((r) => `${r.kind}${r.qty ? ` ${r.qty}` : ''}: ${r.note}`).join('\n'),
        },
      })
    }
    if (i.condition === 'partial') {
      const short = new Map<string, number>()
      for (const r of i.remarks)
        if (r.kind === 'shortage' && r.qty)
          short.set(r.orderLineId, (short.get(r.orderLineId) ?? 0) + r.qty)
      const rows = s.lines.flatMap((l) => {
        const q = Math.min(short.get(l.orderLineId) ?? 0, Number(l.qty))
        return q > 0 ? [{ orderLineId: l.orderLineId, qty: new Prisma.Decimal(q) }] : []
      })
      if (!rows.length)
        throw new SafeError('Give the quantity short on each line that did not arrive.')
      const last = await tx.shipment.findFirst({
        where: { orderId: s.orderId },
        orderBy: { seq: 'desc' },
        select: { seq: true },
      })
      const seq = (last?.seq ?? s.seq) + 1
      balanceShipmentId = (
        await tx.shipment.create({
          data: {
            orderId: s.orderId,
            label: String.fromCharCode(64 + seq),
            seq,
            status: 'planned',
            lines: { create: rows },
          },
          select: { id: true },
        })
      ).id
    }
    await syncOrderStageFromShipments(tx, s.orderId, { kind: 'user', id: by.id })
    return { balanceShipmentId }
  }, TX_OPTIONS)
}
