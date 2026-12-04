import 'server-only'
import { matchSupplierInvoice, type OrderExceptionStatus } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { refreshChecks } from '../../money/payments'
import {
  decideInTx,
  draftExceptionEmail,
  openException,
  resolveException,
  type ExceptionEmailDraft,
} from './service'

/**
 * Board 200 · Supplier documents after dispatch (S28-T06). The supplier's commercial invoice, packing list and
 * certificates arrive on purchase@ after dispatch. The invoice is matched to the PO in ops-core
 * (`matchSupplierInvoice`: lines, unagreed charges, total, currency); a mismatch opens the exception and holds every
 * payment on the PO (S27 check "Supplier invoice mismatch · +EUR 1,100 not on the PO") until the variance is queried
 * away (the supplier reissues; the corrected invoice matches) or accepted by the Owner (an agreed surcharge on the
 * PO and an order cost). The packing list's gross weight is compared with the freight booking (more than 5% is
 * flagged) and the certificates received with what the inspection plan asks for.
 *
 * (decision) The model capture of the documents (capture_supplier_documents through ops.capture.document) is not in
 * this task, as with the S24-S26 document readings: a person enters what the invoice, packing list or certificate
 * says, and the code decides. A Zoho bill with the same invoice number links to the row (no second row).
 */
type By = { id: string; role: 'owner' | 'helper' }
type Tx = Prisma.TransactionClient

export interface InvoiceEntry {
  supplierPoId: string
  number: string
  currency: string
  total: string
  charges: Array<{ label: string; amount: string }>
  /** Omitted: the invoice repeats the PO's lines. */
  lines?: Array<{ poLineRef: number | null; qty: string; unitPrice: string }>
  zohoBillId?: string | null
}

const money = (v: string) => /^\d+(?:\.\d{1,4})?$/.test(v)

/** Record a supplier invoice and match it; the same number on the same PO updates the row it already has. */
export async function recordSupplierInvoice(by: By, i: InvoiceEntry): Promise<string> {
  if (!i.number.trim()) throw new SafeError('Give the invoice number.')
  if (!money(i.total) || i.charges.some((c) => !money(c.amount) || !c.label.trim()))
    throw new SafeError('Enter the amounts as numbers.')
  const po = await opsDb.supplierPo.findUnique({
    where: { id: i.supplierPoId },
    select: {
      id: true,
      supplierId: true,
      orderId: true,
      order: { select: { enquiryId: true } },
    },
  })
  if (!po) throw new SafeError('That supplier PO was not found.')
  const id = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const existing = await tx.supplierInvoice.findFirst({
      where: { supplierPoId: po.id, number: i.number.trim() },
      select: { id: true },
    })
    const data = {
      amount: new Prisma.Decimal(i.total),
      currency: i.currency.toUpperCase(),
      receivedAt: new Date(),
      status: 'received' as const,
      ...(i.zohoBillId ? { zohoBillId: i.zohoBillId } : {}),
    }
    const row = existing
      ? await tx.supplierInvoice.update({ where: { id: existing.id }, data, select: { id: true } })
      : await tx.supplierInvoice.create({
          data: {
            ...data,
            supplierPoId: po.id,
            supplierId: po.supplierId,
            number: i.number.trim(),
          },
          select: { id: true },
        })
    const doc = await tx.document.create({
      data: {
        kind: 'supplier_invoice',
        direction: 'received',
        number: i.number.trim(),
        revision:
          (await tx.document.count({
            where: { kind: 'supplier_invoice', number: i.number.trim() },
          })) + 1,
        orderId: po.orderId,
        subjectType: 'supplier_po',
        subjectId: po.id,
        companyId: po.supplierId,
        status: 'received',
        extractedFields: {
          currency: i.currency.toUpperCase(),
          total: i.total,
          charges: i.charges,
          lines: i.lines ?? null,
        } as Prisma.InputJsonValue,
      },
      select: { id: true },
    })
    await tx.supplierInvoice.update({ where: { id: row.id }, data: { documentId: doc.id } })
    await matchInTx(tx, row.id, by, i)
    return row.id
  }, TX_OPTIONS)
  await refreshPoPayments(by, po.id)
  return id
}

async function matchInTx(tx: Tx, invoiceId: string, by: By, entry: InvoiceEntry) {
  const inv = await tx.supplierInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      id: true,
      status: true,
      supplierPo: {
        select: {
          id: true,
          orderId: true,
          total: true,
          currency: true,
          number: true,
          order: { select: { enquiryId: true } },
          lines: {
            orderBy: { position: 'asc' },
            select: { position: true, qty: true, unitPrice: true, cancelledQty: true },
          },
        },
      },
    },
  })
  const po = inv.supplierPo
  const agreed = await tx.supplierPoAdjustment.findMany({
    where: { supplierPoId: po.id, kind: 'surcharge', status: { in: ['agreed', 'applied'] } },
    select: { reason: true, amount: true },
  })
  const poLines = po.lines
    .map((l) => ({
      position: l.position,
      qty: l.qty.sub(l.cancelledQty).toFixed(4),
      unitPrice: l.unitPrice.toFixed(4),
    }))
    .filter((l) => Number(l.qty) > 0)
  const poTotal = poLines
    .reduce((n, l) => n.add(new Prisma.Decimal(l.qty).mul(l.unitPrice)), new Prisma.Decimal(0))
    .add(agreed.reduce((n, a) => n.add(a.amount), new Prisma.Decimal(0)))
  const m = matchSupplierInvoice({
    poLines,
    poTotal: poTotal.toFixed(4),
    poCurrency: po.currency,
    agreedCharges: agreed.map((a) => a.reason),
    invoice: {
      currency: entry.currency.toUpperCase(),
      lines:
        entry.lines ??
        poLines.map((l) => ({ poLineRef: l.position, qty: l.qty, unitPrice: l.unitPrice })),
      charges: entry.charges,
      total: entry.total,
    },
  })
  const note = m.unagreedCharges.length
    ? `${m.sentence} · ${m.unagreedCharges.map((c) => c.label).join(', ')} not on the PO`
    : m.currencyMismatch
      ? `Invoiced in ${entry.currency.toUpperCase()}, the PO is in ${po.currency}`
      : m.lineDeltas.length
        ? `${m.sentence} · ${m.lineDeltas.length} line${m.lineDeltas.length === 1 ? '' : 's'} differ from the PO`
        : null
  await writeTracked(
    tx,
    {
      actor: { kind: 'user', id: by.id },
      enquiryId: po.order.enquiryId,
      subjectType: 'supplier_po',
      subjectId: po.id,
      changes: [{ field: 'supplier_invoice', before: inv.status, after: m.status, kind: 'status' }],
      note,
    },
    (t) =>
      t.supplierInvoice.update({
        where: { id: inv.id },
        data: {
          status: m.status,
          mismatchAmount: m.status === 'mismatch' ? new Prisma.Decimal(m.totalDelta) : null,
          mismatchNote: note,
        },
      })
  )
  const live = await tx.orderException.findFirst({
    where: { kind: 'supplier_documents', subjectId: po.id, status: { in: ['open', 'decided'] } },
    select: { id: true },
  })
  if (m.status === 'mismatch') {
    const id =
      live?.id ??
      (await openException(tx, {
        orderId: po.orderId,
        kind: 'supplier_documents',
        subjectType: 'supplier_po',
        subjectId: po.id,
        trigger: 'invoice_mismatch',
        title: `Supplier documents · ${po.number ?? 'PO'}`,
        actor: { kind: 'user', id: by.id },
      }))
    const cur = await tx.orderException.findUniqueOrThrow({
      where: { id },
      select: { effects: true },
    })
    await tx.orderException.update({
      where: { id },
      data: {
        effects: {
          ...((cur.effects ?? {}) as Record<string, unknown>),
          invoiceId: inv.id,
          match: m,
        } as unknown as Prisma.InputJsonValue,
      },
    })
  } else if (live) await resolveException(tx, live.id, { kind: 'user', id: by.id })
}

async function refreshPoPayments(by: By, supplierPoId: string) {
  const open = await opsDb.supplierPayment.findMany({
    where: { supplierPoId, status: { notIn: ['paid', 'cancelled'] } },
    select: { id: true },
  })
  for (const p of open) await refreshChecks({ kind: 'user', id: by.id, role: by.role }, p.id)
}

/** The packing list: its gross weight against the freight booking (more than 5% apart is flagged). */
export async function recordPackingList(
  by: By,
  i: { supplierPoId: string; number: string; cases: number | null; grossKg: string }
): Promise<{ deltaPct: number | null }> {
  if (!money(i.grossKg)) throw new SafeError('Give the gross weight in kg.')
  const po = await opsDb.supplierPo.findUnique({
    where: { id: i.supplierPoId },
    select: { id: true, orderId: true, supplierId: true },
  })
  if (!po) throw new SafeError('That supplier PO was not found.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await tx.document.create({
      data: {
        kind: 'supplier_packing_list',
        direction: 'received',
        number: i.number.trim() || null,
        revision:
          (await tx.document.count({
            where: { kind: 'supplier_packing_list', number: i.number.trim() || null },
          })) + 1,
        orderId: po.orderId,
        subjectType: 'supplier_po',
        subjectId: po.id,
        companyId: po.supplierId,
        status: 'received',
        extractedFields: { cases: i.cases, grossKg: i.grossKg } as Prisma.InputJsonValue,
      },
    })
  }, TX_OPTIONS)
  const v = await supplierDocumentsFor(po.id)
  return { deltaPct: v.packing?.deltaPct ?? null }
}

/* ------------------------------------------------------------------ view ------------------------------------- */

export interface SupplierDocumentsView {
  orderRef: string
  exceptionId: string | null
  status: OrderExceptionStatus | null
  pos: Array<{
    id: string
    number: string | null
    supplierName: string
    currency: string
    invoice: 'matched' | 'mismatch' | 'awaited' | 'received'
  }>
  po: {
    id: string
    number: string | null
    supplierName: string
    contactName: string | null
    contactEmail: string | null
    currency: string
  } | null
  invoice: {
    id: string
    number: string | null
    status: string
    amount: string | null
    currency: string | null
    mismatchNote: string | null
    mismatchAmount: string | null
  } | null
  packing: {
    number: string | null
    grossKg: string
    bookedKg: string | null
    deltaPct: number | null
  } | null
  certificates: { received: number; required: number }
  marginsMasked: boolean
  emails: Array<ExceptionEmailDraft & { state: string | null }>
}

async function supplierDocumentsFor(poId: string) {
  const [docs, checks, shipment] = await Promise.all([
    opsDb.document.findMany({
      where: { subjectType: 'supplier_po', subjectId: poId, direction: 'received' },
      orderBy: { createdAt: 'desc' },
      select: { kind: true, number: true, extractedFields: true },
    }),
    opsDb.inspectionDocumentCheck.count({
      where: { inspection: { supplierPoId: poId }, status: { not: 'not_applicable' } },
    }),
    opsDb.supplierPo.findUnique({
      where: { id: poId },
      select: {
        order: {
          select: {
            shipments: {
              where: { status: { not: 'cancelled' } },
              orderBy: { seq: 'asc' },
              take: 1,
              select: { grossKg: true },
            },
          },
        },
      },
    }),
  ])
  const pl = docs.find((d) => d.kind === 'supplier_packing_list') ?? null
  const booked = shipment?.order.shipments[0]?.grossKg ?? null
  const gross = pl ? String((pl.extractedFields as { grossKg?: string } | null)?.grossKg ?? '') : ''
  const deltaPct =
    pl && booked && booked.gt(0) && money(gross)
      ? Math.round(new Prisma.Decimal(gross).sub(booked).div(booked).mul(1000).abs().toNumber()) /
        10
      : null
  const certKinds = ['mill_test_certificate', 'certificate_of_conformity', 'certificate_of_origin']
  return {
    packing: pl
      ? { number: pl.number, grossKg: gross, bookedKg: booked?.toFixed(1) ?? null, deltaPct }
      : null,
    certificates: {
      received: docs.filter((d) => certKinds.includes(d.kind)).length,
      required: checks,
    },
  }
}

export async function supplierDocumentsView(
  orderRef: string,
  viewer: { role: 'owner' | 'helper'; canSeeMargins: boolean },
  pickPoId: string | null = null
): Promise<SupplierDocumentsView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: {
      id: true,
      ref: true,
      supplierPos: {
        where: { status: { notIn: ['draft', 'cancelled'] } },
        select: {
          id: true,
          number: true,
          currency: true,
          supplier: { select: { name: true } },
          invoices: { select: { status: true } },
        },
      },
    },
  })
  if (!o) return null
  const ex = await opsDb.orderException.findMany({
    where: { orderId: o.id, kind: 'supplier_documents' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, status: true, subjectId: true, effects: true },
  })
  const chosen = o.supplierPos.find((p) => p.id === pickPoId)?.id ?? null
  const pick =
    (chosen
      ? ex.find((x) => x.subjectId === chosen && ['open', 'decided'].includes(x.status))
      : (ex.find((x) => ['open', 'decided'].includes(x.status)) ?? ex[0])) ?? null
  const poId = chosen ?? pick?.subjectId ?? o.supplierPos[0]?.id ?? null
  const base: SupplierDocumentsView = {
    orderRef: o.ref,
    exceptionId: pick?.id ?? null,
    status: (pick?.status as OrderExceptionStatus | undefined) ?? null,
    pos: o.supplierPos.map((p) => ({
      id: p.id,
      number: p.number,
      supplierName: p.supplier.name,
      currency: p.currency,
      invoice: p.invoices.some((v) => v.status === 'mismatch')
        ? 'mismatch'
        : p.invoices.some((v) => v.status === 'matched' || v.status === 'accepted')
          ? 'matched'
          : p.invoices.length
            ? 'received'
            : 'awaited',
    })),
    po: null,
    invoice: null,
    packing: null,
    certificates: { received: 0, required: 0 },
    marginsMasked: viewer.role !== 'owner' && !viewer.canSeeMargins,
    emails: [],
  }
  if (!poId) return base
  const [po, inv, docs, actions] = await Promise.all([
    opsDb.supplierPo.findUniqueOrThrow({
      where: { id: poId },
      select: {
        id: true,
        number: true,
        currency: true,
        supplier: { select: { name: true } },
        contact: { select: { firstName: true, email: true } },
      },
    }),
    opsDb.supplierInvoice.findFirst({
      where: { supplierPoId: poId },
      orderBy: [{ receivedAt: { sort: 'desc', nulls: 'last' } }],
      select: {
        id: true,
        number: true,
        status: true,
        amount: true,
        currency: true,
        mismatchNote: true,
        mismatchAmount: true,
      },
    }),
    supplierDocumentsFor(poId),
    pick
      ? opsDb.assistantAction.findMany({
          where: { actionKey: 'order_exception_email', subjectId: pick.id },
          orderBy: { createdAt: 'desc' },
          select: { state: true, inputs: true },
        })
      : [],
  ])
  const emails = ((pick?.effects ?? {}) as { emails?: ExceptionEmailDraft[] }).emails ?? []
  return {
    ...base,
    po: {
      id: po.id,
      number: po.number,
      supplierName: po.supplier.name,
      contactName: po.contact?.firstName ?? null,
      contactEmail: po.contact?.email ?? null,
      currency: po.currency,
    },
    invoice: inv
      ? {
          id: inv.id,
          number: inv.number,
          status: inv.status,
          amount: inv.amount?.toFixed(2) ?? null,
          currency: inv.currency,
          mismatchNote: inv.mismatchNote,
          mismatchAmount: inv.mismatchAmount?.toFixed(2) ?? null,
        }
      : null,
    ...docs,
    emails: emails.map((d) => ({
      ...d,
      state:
        actions.find((a) => (a.inputs as { purpose?: string } | null)?.purpose === d.purpose)
          ?.state ?? null,
    })),
  }
}

/* ------------------------------------------------------------------ decide ----------------------------------- */

async function loadDocsException(exceptionId: string) {
  const e = await opsDb.orderException.findUnique({
    where: { id: exceptionId },
    select: {
      id: true,
      kind: true,
      status: true,
      subjectId: true,
      orderId: true,
      enquiryId: true,
      effects: true,
    },
  })
  if (!e || e.kind !== 'supplier_documents' || !e.subjectId)
    throw new SafeError('That exception was not found.')
  const inv = await opsDb.supplierInvoice.findFirst({
    where: { supplierPoId: e.subjectId, status: 'mismatch' },
    select: { id: true, number: true, mismatchAmount: true, mismatchNote: true, currency: true },
  })
  return { e, inv, supplierPoId: e.subjectId }
}

/** Query the variance with the supplier: purchase@ in the PO thread, quoting the unagreed charge. Payment stays held. */
export async function queryInvoiceMismatch(by: By, exceptionId: string): Promise<void> {
  const { e, inv, supplierPoId } = await loadDocsException(exceptionId)
  if (!inv) throw new SafeError('No invoice on this PO is out of line.')
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: supplierPoId },
    select: { number: true, contact: { select: { firstName: true, email: true } } },
  })
  if (!po.contact?.email) throw new SafeError('The supplier PO has no contact email.')
  await draftExceptionEmail(
    e.id,
    {
      purpose: 'invoice_query',
      mailbox: 'purchase',
      supplierPoId,
      to: [po.contact.email],
      subject: `Invoice ${inv.number ?? ''} · PO ${po.number ?? ''}`.replace(/ {2,}/g, ' ').trim(),
      body: [
        `Dear ${po.contact.firstName ?? 'Sir or Madam'},`,
        `Your invoice ${inv.number ?? ''} does not match our PO ${po.number ?? ''}: ${inv.mismatchNote ?? 'the amount differs'}. Nothing beyond the PO was agreed. Please send a corrected invoice, or the basis for the charge so we can review it.`,
        'Kind regards,',
      ]
        .join('\n\n')
        .replace(/ {2,}/g, ' '),
      kind: 'supplier_invoice_query',
      statesClientAmount: false,
    },
    by.id
  )
}

/** The Owner accepts the variance: an agreed surcharge on the PO, an order cost, the invoice accepted, the hold lifted. */
export async function acceptInvoiceVariance(by: By, exceptionId: string): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Only the Owner accepts a supplier surcharge.')
  const { e, inv, supplierPoId } = await loadDocsException(exceptionId)
  if (!inv || !inv.mismatchAmount) throw new SafeError('No invoice on this PO is out of line.')
  if (inv.mismatchAmount.lte(0))
    throw new SafeError('Only an amount above the PO is accepted here.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await tx.supplierPoAdjustment.create({
      data: {
        supplierPoId,
        kind: 'surcharge',
        status: 'agreed',
        agreedAt: new Date(),
        amount: inv.mismatchAmount!,
        currency: inv.currency ?? 'AED',
        reason: inv.mismatchNote ?? 'Invoice variance accepted',
        orderExceptionId: e.id,
        createdById: by.id,
      },
    })
    await tx.orderCost.create({
      data: {
        orderId: e.orderId,
        kind: 'supplier',
        label: `Supplier surcharge · invoice ${inv.number ?? ''}`.trim(),
        actualAmount: inv.mismatchAmount!,
        actualCurrency: inv.currency ?? 'AED',
        bookedAt: new Date(),
      },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: e.enquiryId,
        subjectType: 'supplier_po',
        subjectId: supplierPoId,
        changes: [
          { field: 'supplier_invoice', before: 'mismatch', after: 'accepted', kind: 'decision' },
        ],
        note: inv.mismatchNote,
      },
      (t) => t.supplierInvoice.update({ where: { id: inv.id }, data: { status: 'accepted' } })
    )
    await decideInTx(tx, by, {
      exceptionId: e.id,
      optionKey: 'accept_surcharge',
      inputs: { amount: inv.mismatchAmount!.toFixed(4), currency: inv.currency },
      effects: null,
    })
    await resolveException(tx, e.id, { kind: 'user', id: by.id })
  }, TX_OPTIONS)
  await refreshPoPayments(by, supplierPoId)
}
