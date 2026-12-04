import 'server-only'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { clientThread } from '../../enquiry/client-thread'
import { syncOrderStageFromShipments } from '../stage'
import { draftExceptionEmail, openException, resolveException } from './service'

/**
 * Board 195 · Ex-Dubai collection (S28-T01): an EXW or FCA Dubai order the client's own carrier collects from the
 * warehouse. The receiving check counts what arrived (a short line: split the collection or wait for the balance);
 * the carrier booking is recorded; the client is told it is ready (sales@, the warehouse address, window, pieces and
 * weight — never a supplier name or a price); the collection is recorded on the signed copy (uploaded on the
 * Delivery tab), which delivers the shipment and resolves the exception.
 *
 * (decision) The collection note is the shipment's delivery note (same numbering); a separate collection variant of
 * the DN template is not built.
 */
type By = { id: string }

export interface CollectionView {
  exceptionId: string | null
  orderRef: string
  shipment: {
    id: string
    label: string
    status: string
    carrier: {
      carrierName: string | null
      driverName: string | null
      driverPhone: string | null
      vehicleNo: string | null
      collectionWindow: string | null
    }
    collectedAt: string | null
    podOnFile: boolean
    cases: number | null
    grossKg: string | null
  } | null
  receiving: Array<{
    orderLineId: string
    lineNo: number
    description: string
    poQty: string
    counted: string | null
    short: string | null
  }>
  isCollection: boolean
}

export async function collectionView(orderRef: string): Promise<CollectionView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: {
      id: true,
      ref: true,
      incoterm: true,
      deliveryPoint: true,
      lines: {
        orderBy: { lineNo: 'asc' },
        select: { id: true, lineNo: true, description: true, qty: true },
      },
      shipments: {
        where: { status: { not: 'cancelled' } },
        orderBy: { seq: 'asc' },
        take: 1,
        select: {
          id: true,
          label: true,
          status: true,
          carrierName: true,
          driverName: true,
          driverPhone: true,
          vehicleNo: true,
          collectionWindow: true,
          collectedAt: true,
          podDocumentId: true,
          cases: true,
          grossKg: true,
          receivingCounts: {
            orderBy: { countedAt: 'desc' },
            select: { orderLineId: true, poQty: true, countedQty: true },
          },
        },
      },
    },
  })
  if (!o) return null
  const ex = await opsDb.orderException.findFirst({
    where: { orderId: o.id, kind: 'collection', status: { in: ['open', 'decided'] } },
    select: { id: true },
  })
  const s = o.shipments[0] ?? null
  const counted = new Map<string, { poQty: Prisma.Decimal; countedQty: Prisma.Decimal }>()
  for (const r of s?.receivingCounts ?? [])
    if (!counted.has(r.orderLineId)) counted.set(r.orderLineId, r)
  return {
    exceptionId: ex?.id ?? null,
    orderRef: o.ref,
    isCollection: /^(EXW|FCA)$/i.test(o.incoterm ?? ''),
    shipment: s
      ? {
          id: s.id,
          label: s.label,
          status: s.status,
          carrier: {
            carrierName: s.carrierName,
            driverName: s.driverName,
            driverPhone: s.driverPhone,
            vehicleNo: s.vehicleNo,
            collectionWindow: s.collectionWindow,
          },
          collectedAt: s.collectedAt?.toISOString() ?? null,
          podOnFile: !!s.podDocumentId,
          cases: s.cases,
          grossKg: s.grossKg?.toFixed(1) ?? null,
        }
      : null,
    receiving: o.lines.map((l) => {
      const c = counted.get(l.id)
      const short = c && c.countedQty.lt(l.qty) ? l.qty.sub(c.countedQty).toFixed(0) : null
      return {
        orderLineId: l.id,
        lineNo: l.lineNo,
        description: l.description,
        poQty: l.qty.toFixed(0),
        counted: c?.countedQty.toFixed(0) ?? null,
        short,
      }
    }),
  }
}

/** "Open" from the order's Exceptions menu (or the shipment going ready for collection). */
export async function openCollection(by: By, orderRef: string): Promise<string> {
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: {
      id: true,
      incoterm: true,
      shipments: {
        where: { status: { not: 'cancelled' } },
        orderBy: { seq: 'asc' },
        take: 1,
        select: { id: true },
      },
    },
  })
  if (!o) throw new SafeError('That order was not found.')
  if (!/^(EXW|FCA)$/i.test(o.incoterm ?? ''))
    throw new SafeError('Only an EXW or FCA order is collected by the client.')
  let shipmentId = o.shipments[0]?.id
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    if (!shipmentId)
      shipmentId = (
        await tx.shipment.create({
          data: { orderId: o.id, label: 'A', seq: 1, status: 'planned', mode: 'client_collection' },
          select: { id: true },
        })
      ).id
    return openException(tx, {
      orderId: o.id,
      kind: 'collection',
      subjectType: 'shipment',
      subjectId: shipmentId,
      trigger: 'manual',
      actor: { kind: 'user', id: by.id },
    })
  }, TX_OPTIONS)
}

/** The receiving check: what arrived at the warehouse, line by line. */
export async function recordReceivingCheck(
  by: By,
  i: { shipmentId: string; rows: Array<{ orderLineId: string; countedQty: number }> }
): Promise<{ short: number }> {
  const s = await opsDb.shipment.findUnique({
    where: { id: i.shipmentId },
    select: {
      orderId: true,
      order: { select: { enquiryId: true, lines: { select: { id: true, qty: true } } } },
    },
  })
  if (!s) throw new SafeError('That shipment was not found.')
  let short = 0
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    for (const r of i.rows) {
      const line = s.order.lines.find((l) => l.id === r.orderLineId)
      if (!line) throw new SafeError('That line is not on this order.')
      if (new Prisma.Decimal(r.countedQty).lt(line.qty)) short++
      await tx.receivingCount.create({
        data: {
          shipmentId: i.shipmentId,
          orderLineId: r.orderLineId,
          poQty: line.qty,
          countedQty: new Prisma.Decimal(r.countedQty),
        },
      })
    }
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: s.order.enquiryId,
        subjectType: 'shipment',
        subjectId: i.shipmentId,
        changes: [
          {
            field: 'receiving_check',
            before: null,
            after: short ? `${short} short` : 'complete',
            kind: 'other',
          },
        ],
      },
      async () => undefined
    )
  }, TX_OPTIONS)
  return { short }
}

/** The client's carrier booking for the collection. */
export async function recordCarrierBooking(
  by: By,
  i: {
    shipmentId: string
    carrierName: string
    driverName: string | null
    driverPhone: string | null
    vehicleNo: string | null
    collectionWindow: string
  }
): Promise<void> {
  if (!i.carrierName.trim() || !i.collectionWindow.trim())
    throw new SafeError('Give the carrier and the collection window.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const s = await tx.shipment.findUniqueOrThrow({
      where: { id: i.shipmentId },
      select: { order: { select: { enquiryId: true } } },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: s.order.enquiryId,
        subjectType: 'shipment',
        subjectId: i.shipmentId,
        changes: [{ field: 'carrier', before: null, after: i.carrierName.trim(), kind: 'other' }],
      },
      (t) =>
        t.shipment.update({
          where: { id: i.shipmentId },
          data: {
            carrierName: i.carrierName.trim(),
            driverName: i.driverName?.trim() || null,
            driverPhone: i.driverPhone?.trim() || null,
            vehicleNo: i.vehicleNo?.trim() || null,
            collectionWindow: i.collectionWindow.trim(),
            status: 'ready_for_collection',
          },
        })
    )
  }, TX_OPTIONS)
}

/** Draft "ready for collection" to the client (sales@): warehouse, window, pieces, weight. No supplier, no price. */
export async function draftReadyForCollection(by: By, exceptionId: string): Promise<void> {
  const e = await opsDb.orderException.findUniqueOrThrow({
    where: { id: exceptionId },
    select: { subjectId: true, enquiryId: true, orderId: true },
  })
  const [o, s, t] = await Promise.all([
    opsDb.order.findUniqueOrThrow({
      where: { id: e.orderId },
      select: { clientPoNumber: true, deliveryPoint: true },
    }),
    e.subjectId
      ? opsDb.shipment.findUnique({
          where: { id: e.subjectId },
          select: { collectionWindow: true, cases: true, grossKg: true },
        })
      : null,
    clientThread(e.enquiryId),
  ])
  if (!t.contact?.email) throw new SafeError('The client has no email on file.')
  const pieces = s?.cases ? `${s.cases} package${s.cases === 1 ? '' : 's'}` : 'the packages'
  const weight = s?.grossKg ? `, about ${s.grossKg.toFixed(0)} kg gross` : ''
  await draftExceptionEmail(
    exceptionId,
    {
      purpose: 'ready_for_collection',
      mailbox: 'sales',
      supplierPoId: null,
      to: [t.contact.email],
      subject: `Ready for collection · your order ${o.clientPoNumber}`,
      body: [
        `Dear ${t.contact.firstName ?? 'Sir or Madam'},`,
        `Your order ${o.clientPoNumber} is ready for collection from our warehouse${o.deliveryPoint ? ` (${o.deliveryPoint})` : ''}: ${pieces}${weight}.`,
        s?.collectionWindow
          ? `Collection window: ${s.collectionWindow}. Please send the driver’s name and the vehicle number before collection.`
          : 'Please let us know your carrier, the driver’s name, the vehicle number and when they will come.',
        'Kind regards,',
      ].join('\n\n'),
      kind: 'client_order_change',
      statesClientAmount: false,
    },
    by.id
  )
}

/** The signed collection copy is on file (Delivery tab): the shipment is collected and delivered; the exception resolves. */
export async function recordCollection(
  by: By,
  i: { shipmentId: string; collectedAt: string }
): Promise<void> {
  const at = new Date(i.collectedAt)
  if (Number.isNaN(at.getTime())) throw new SafeError('Give the date and time it was collected.')
  const s = await opsDb.shipment.findUnique({
    where: { id: i.shipmentId },
    select: {
      orderId: true,
      podDocumentId: true,
      status: true,
      receivingCounts: { select: { poQty: true, countedQty: true } },
      order: { select: { enquiryId: true } },
    },
  })
  if (!s) throw new SafeError('That shipment was not found.')
  if (!s.podDocumentId)
    throw new SafeError('Upload the signed collection copy first (Delivery tab).')
  const short = s.receivingCounts.some((r) => r.countedQty.lt(r.poQty))
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: s.order.enquiryId,
        subjectType: 'shipment',
        subjectId: i.shipmentId,
        changes: [
          {
            field: 'status',
            before: s.status,
            after: short ? 'partially_delivered' : 'delivered',
            kind: 'status',
          },
        ],
        note: 'Collected by the client’s carrier',
      },
      (t) =>
        t.shipment.update({
          where: { id: i.shipmentId },
          data: {
            collectedAt: at,
            deliveredAt: at,
            status: short ? 'partially_delivered' : 'delivered',
            deliveryCondition: short ? 'partial' : 'accepted_in_full',
          },
        })
    )
    const ex = await tx.orderException.findFirst({
      where: { orderId: s.orderId, kind: 'collection', status: { in: ['open', 'decided'] } },
      select: { id: true },
    })
    if (ex) await resolveException(tx, ex.id, { kind: 'user', id: by.id })
    const stage = (
      await tx.order.findUniqueOrThrow({ where: { id: s.orderId }, select: { stage: true } })
    ).stage
    if (['freight', 'shipped'].includes(stage))
      await syncOrderStageFromShipments(tx, s.orderId, { kind: 'user', id: by.id })
  }, TX_OPTIONS)
}
