import 'server-only'
import {
  resourceOptions,
  workingDaysBetween,
  type OrderExceptionStatus,
  type ResourceAlternative,
  type ResourceOption,
  type ResourceOptionKey,
  type SupplierIssueTrigger,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../../../lib/access-core'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { requestAction } from '../../assistant/request'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { clientThread } from '../../enquiry/client-thread'
import { holidaysFor } from '../../mail-send/slot'
import { getSettings } from '../../settings/get'
import {
  decideInTx,
  draftExceptionEmail,
  openException,
  resolveException,
  type ExceptionEmailDraft,
} from './service'

/**
 * Board 197 · Supplier can't deliver (S28-T03). After a PO the supplier cancels a line, goes silent past the ready
 * date, or changes the price. The page ranks the ways out (ops-core `resourceOptions`: wait, re-source, partial,
 * accept the new price), each with its margin and client-date effect, from alternatives already captured and landed
 * (S15/S16: confirmed quote lines for the same enquiry line, their current landed cost at the FX locked at capture;
 * FX is never re-fetched here). Choosing an option drafts what it sets in motion:
 *
 *   re-source / partial   the replacement supplier PO (#28, locked Draft and ask, Owner approval), the cancellation
 *                         of the failing lines ("<PO>-C", a produced supplier_po document, no new sequence number;
 *                         the PO stays for its other lines), and an advance refund request when an advance was paid
 *   wait                  the PO's ready date moved to the replacement's
 *   accept new price      the Owner alone: an agreed surcharge on the PO
 *
 * and the client notice (sales@, no supplier named, old or new, no costs, no margin) when the client's date moves.
 * Margins are masked in this mapper for a Helper without canSeeMargins.
 */
type By = { id: string }
type Actor = { kind: 'user'; id: string } | { kind: 'assistant' } | { kind: 'system' }
type Viewer = Pick<OpsUser, 'id' | 'role' | 'canSeeMargins'>

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)
const today = () => new Date().toISOString().slice(0, 10)
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const long = (key: string) =>
  `${Number(key.slice(8, 10))} ${MONTHS_LONG[Number(key.slice(5, 7)) - 1]}`
const toCalendar = (key: string) => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return { year: y, month: m, day: d }
}
const list = (xs: readonly string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`
const PO_TIERS = ['approved', 'principal']

interface IssueEffects {
  what?: {
    trigger: SupplierIssueTrigger
    quote: string | null
    at: string
    orderLineIds: string[]
  }
  offer?: { replacementLeadWeeks: number | null; newUnitPrice: string | null }
  documents?: {
    cancellationDocumentId?: string | null
    replacementPoId?: string | null
    refundAdjustmentId?: string | null
  }
  emails?: ExceptionEmailDraft[]
}

export interface SupplierIssueView {
  orderRef: string
  exceptionId: string | null
  status: OrderExceptionStatus | null
  title: string
  /** Active PO lines on the order, to open the exception from the page. */
  poLines: Array<{
    supplierPoId: string
    poNumber: string | null
    supplierName: string
    orderLineId: string
    lineNo: number
    description: string
  }>
  supplierPo: {
    id: string
    number: string | null
    supplierName: string
    contactName: string | null
    contactEmail: string | null
    currency: string
  } | null
  what: {
    trigger: SupplierIssueTrigger
    quote: string | null
    at: string
  } | null
  offer: { replacementLeadWeeks: number | null; newUnitPrice: string | null }
  lines: Array<{
    orderLineId: string
    lineNo: number
    clientPartNo: string | null
    description: string
    qty: string
  }>
  options: ResourceOption[]
  marginsMasked: boolean
  decision: {
    optionKey: string
    inputs: Record<string, unknown>
  } | null
  documents: Array<{
    key: 'cancellation' | 'replacement' | 'refund'
    label: string
    sub: string
    status: string
  }>
  client: { contactName: string | null; contactEmail: string | null; clientPo: string }
  emails: Array<ExceptionEmailDraft & { state: string | null }>
}

/* ------------------------------------------------------------------ open ------------------------------------- */

export async function openSupplierIssue(
  actor: Actor,
  i: {
    supplierPoId: string
    orderLineIds: string[]
    trigger: SupplierIssueTrigger
    quote: string | null
    sourceMessageId?: string | null
  }
): Promise<string> {
  const po = await opsDb.supplierPo.findUnique({
    where: { id: i.supplierPoId },
    select: {
      orderId: true,
      status: true,
      supplier: { select: { name: true } },
      lines: { select: { orderLineId: true, orderLine: { select: { lineNo: true } } } },
    },
  })
  if (!po) throw new SafeError('That supplier PO was not found.')
  if (['draft', 'cancelled', 'closed'].includes(po.status))
    throw new SafeError('Only a PO that has gone to the supplier can fail to deliver.')
  const onPo = po.lines.filter((l) => i.orderLineIds.includes(l.orderLineId))
  if (!onPo.length || onPo.length !== i.orderLineIds.length)
    throw new SafeError('Pick the lines on this PO that cannot be delivered.')
  const shortName = po.supplier.name.split(/\s+/)[0] ?? po.supplier.name
  const nos = onPo.map((l) => l.orderLine.lineNo).sort((a, b) => a - b)
  const title =
    i.trigger === 'price_change'
      ? `${shortName} changed the price of line${nos.length === 1 ? '' : 's'} ${nos.join(', ')}`
      : `${shortName} can’t deliver line${nos.length === 1 ? '' : 's'} ${nos.join(', ')}`
  // One exception per failing line: an open one that already covers a line is returned.
  const live = await opsDb.orderException.findMany({
    where: {
      kind: 'supplier_issue',
      subjectId: i.supplierPoId,
      status: { in: ['open', 'decided'] },
    },
    select: { id: true, effects: true },
  })
  const covering = live.find((x) =>
    ((x.effects ?? {}) as IssueEffects).what?.orderLineIds.some((id) => i.orderLineIds.includes(id))
  )
  if (covering) return covering.id
  // One live exception per PO (index order_exception_open_key): the next line waits for this one to be resolved.
  if (live.length) throw new SafeError('Resolve the open issue on this PO first.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, actor.kind === 'user' ? { kind: 'user', id: actor.id } : actor)
    const id = await openException(tx, {
      orderId: po.orderId,
      kind: 'supplier_issue',
      subjectType: 'supplier_po',
      subjectId: i.supplierPoId,
      trigger: i.trigger === 'silent' ? 'slip' : 'mail',
      sourceMessageId: i.sourceMessageId ?? null,
      title,
      actor,
    })
    const cur = await tx.orderException.findUniqueOrThrow({
      where: { id },
      select: { effects: true },
    })
    const effects = (cur.effects ?? {}) as IssueEffects
    if (!effects.what)
      await tx.orderException.update({
        where: { id },
        data: {
          effects: {
            ...effects,
            what: {
              trigger: i.trigger,
              quote: i.quote?.trim() || null,
              at: new Date().toISOString(),
              orderLineIds: onPo.map((l) => l.orderLineId),
            },
          } as unknown as Prisma.InputJsonValue,
        },
      })
    return id
  }, TX_OPTIONS)
}

async function loadIssue(exceptionId: string) {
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
  if (!e || e.kind !== 'supplier_issue' || !e.subjectId)
    throw new SafeError('That exception was not found.')
  return { ...e, supplierPoId: e.subjectId, fx: (e.effects ?? {}) as IssueEffects }
}

async function patchEffects(
  tx: Prisma.TransactionClient | typeof opsDb,
  exceptionId: string,
  patch: Partial<IssueEffects>
) {
  const cur = await tx.orderException.findUniqueOrThrow({
    where: { id: exceptionId },
    select: { effects: true },
  })
  const prev = (cur.effects ?? {}) as IssueEffects
  await tx.orderException.update({
    where: { id: exceptionId },
    data: {
      effects: {
        ...prev,
        ...patch,
        ...(patch.documents ? { documents: { ...prev.documents, ...patch.documents } } : {}),
      } as unknown as Prisma.InputJsonValue,
    },
  })
}

/** What the failing supplier offers instead: a replacement with its lead, or (price change) the new unit price. */
export async function recordSupplierOffer(
  by: By,
  i: { exceptionId: string; replacementLeadWeeks: number | null; newUnitPrice: string | null }
): Promise<void> {
  const e = await loadIssue(i.exceptionId)
  if (e.status !== 'open') throw new SafeError('The decision is already taken.')
  if (i.newUnitPrice != null && !/^\d+(?:\.\d{1,4})?$/.test(i.newUnitPrice))
    throw new SafeError('Enter the new price as a number.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await patchEffects(tx, e.id, {
      offer: { replacementLeadWeeks: i.replacementLeadWeeks, newUnitPrice: i.newUnitPrice },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: e.enquiryId,
        subjectType: 'order_exception',
        subjectId: e.id,
        changes: [
          {
            field: 'supplier_offer',
            before: null,
            after: [
              i.replacementLeadWeeks != null
                ? `replacement in ${i.replacementLeadWeeks} weeks`
                : null,
              i.newUnitPrice ? `new price ${i.newUnitPrice}` : null,
            ]
              .filter(Boolean)
              .join('; '),
            kind: 'other',
          },
        ],
      },
      async () => undefined
    )
  }, TX_OPTIONS)
}

/* ------------------------------------------------------------------ options ---------------------------------- */

interface Gathered {
  po: {
    id: string
    number: string | null
    currency: string
    total: Prisma.Decimal
    supplierId: string
    supplierName: string
    contactName: string | null
    contactEmail: string | null
    readyDate: string | null
  }
  order: {
    id: string
    ref: string
    currency: string
    clientPoNumber: string
    enquiryId: string
    requiredDeliveryDate: string | null
  }
  lines: Array<{
    orderLineId: string
    lineNo: number
    clientPartNo: string | null
    description: string
    qty: Prisma.Decimal
    amount: Prisma.Decimal
    enquiryLineId: string | null
    promised: string | null
    poLine: {
      id: string
      position: number
      description: string
      qty: Prisma.Decimal
      unitPrice: Prisma.Decimal
      amount: Prisma.Decimal
    }
  }>
  alternatives: Array<
    ResourceAlternative & {
      quoteId: string
      supplierId: string
      quoteLines: Array<{ enquiryLineId: string; quoteLineId: string }>
    }
  >
  currentLandedTotal: string | null
  advancePaid: Prisma.Decimal
}

async function gather(e: Awaited<ReturnType<typeof loadIssue>>): Promise<Gathered> {
  const ids = e.fx.what?.orderLineIds ?? []
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: e.supplierPoId },
    select: {
      id: true,
      number: true,
      currency: true,
      total: true,
      supplierId: true,
      readyDateCurrent: true,
      readyDatePromised: true,
      readyDateRequested: true,
      supplier: { select: { name: true } },
      contact: { select: { firstName: true, email: true } },
      payments: {
        where: { kind: 'advance', status: 'paid' },
        select: { amount: true },
      },
      lines: {
        where: { orderLineId: { in: ids } },
        select: {
          id: true,
          position: true,
          description: true,
          qty: true,
          unitPrice: true,
          amount: true,
          orderLine: {
            select: {
              id: true,
              lineNo: true,
              clientPartNo: true,
              description: true,
              qty: true,
              amount: true,
              enquiryLineId: true,
              promisedDeliveryDate: true,
              enquiryLine: { select: { selectedQuoteLineId: true } },
            },
          },
        },
      },
      order: {
        select: {
          id: true,
          ref: true,
          currency: true,
          clientPoNumber: true,
          enquiryId: true,
          requiredDeliveryDate: true,
        },
      },
    },
  })
  const lines = po.lines
    .map((l) => ({
      orderLineId: l.orderLine.id,
      lineNo: l.orderLine.lineNo,
      clientPartNo: l.orderLine.clientPartNo,
      description: l.orderLine.description,
      qty: l.orderLine.qty,
      amount: l.orderLine.amount,
      enquiryLineId: l.orderLine.enquiryLineId,
      promised: day(l.orderLine.promisedDeliveryDate),
      poLine: {
        id: l.id,
        position: l.position,
        description: l.description,
        qty: l.qty,
        unitPrice: l.unitPrice,
        amount: l.amount,
      },
    }))
    .sort((a, b) => a.lineNo - b.lineNo)
  const enquiryLineIds = lines.flatMap((l) => (l.enquiryLineId ? [l.enquiryLineId] : []))
  const selected = po.lines.flatMap((l) =>
    l.orderLine.enquiryLine?.selectedQuoteLineId
      ? [l.orderLine.enquiryLine.selectedQuoteLineId]
      : []
  )
  const orderCurrency = po.order.currency
  // Landed cost in the order's currency: the quotation-currency figure when it matches, else AED for an AED order.
  const unitIn = (lc: {
    landedUnitAed: Prisma.Decimal
    landedUnitQuote: Prisma.Decimal | null
    quotationCurrency: string | null
  }) =>
    lc.landedUnitQuote && lc.quotationCurrency === orderCurrency
      ? lc.landedUnitQuote
      : orderCurrency === 'AED'
        ? lc.landedUnitAed
        : null
  const landed = enquiryLineIds.length
    ? await opsDb.landedCost.findMany({
        where: { enquiryLineId: { in: enquiryLineIds }, isCurrent: true },
        select: {
          enquiryLineId: true,
          supplierQuoteLineId: true,
          landedUnitAed: true,
          landedUnitQuote: true,
          quotationCurrency: true,
          supplierQuoteLine: {
            select: {
              leadTimeDays: true,
              qtyOffered: true,
              quote: {
                select: {
                  id: true,
                  status: true,
                  validUntil: true,
                  supplierId: true,
                  supplier: {
                    select: { name: true, supplierProfile: { select: { tier: true } } },
                  },
                },
              },
            },
          },
        },
      })
    : []
  let current: Prisma.Decimal | null = new Prisma.Decimal(0)
  for (const l of lines) {
    const lc = landed.find(
      (x) => x.enquiryLineId === l.enquiryLineId && selected.includes(x.supplierQuoteLineId)
    )
    const u = lc ? unitIn(lc) : null
    current = current && u ? current.add(u.mul(l.qty)) : null
  }
  // Alternatives: confirmed quotes from other suppliers covering every affected line.
  const byQuote = new Map<string, typeof landed>()
  for (const x of landed) {
    const q = x.supplierQuoteLine.quote
    if (q.status !== 'confirmed' || q.supplierId === po.supplierId) continue
    byQuote.set(q.id, [...(byQuote.get(q.id) ?? []), x])
  }
  const alternatives: Gathered['alternatives'] = []
  for (const [quoteId, rows] of byQuote) {
    let total: Prisma.Decimal | null = new Prisma.Decimal(0)
    let lead = 0
    let available: number | null = null
    const quoteLines: Array<{ enquiryLineId: string; quoteLineId: string }> = []
    for (const l of lines) {
      const r = rows.find((x) => x.enquiryLineId === l.enquiryLineId)
      const u = r ? unitIn(r) : null
      if (!r || !u) {
        total = null
        break
      }
      total = total!.add(u.mul(l.qty))
      lead = Math.max(lead, r.supplierQuoteLine.leadTimeDays ?? 0)
      quoteLines.push({ enquiryLineId: l.enquiryLineId!, quoteLineId: r.supplierQuoteLineId })
      if (lines.length === 1 && r.supplierQuoteLine.qtyOffered?.lt(l.qty))
        available = Number(r.supplierQuoteLine.qtyOffered.toFixed(0))
    }
    if (!total) continue
    const q = rows[0]!.supplierQuoteLine.quote
    alternatives.push({
      key: quoteId,
      quoteId,
      supplierId: q.supplierId,
      label: q.supplier.name,
      landedTotal: total.toFixed(4),
      leadWeeks: Math.max(1, Math.ceil(lead / 7)),
      qtyAvailable: available,
      quoteValidUntil: day(q.validUntil),
      approved: PO_TIERS.includes(q.supplier.supplierProfile?.tier ?? ''),
      quoteLines,
    })
  }
  return {
    po: {
      id: po.id,
      number: po.number,
      currency: po.currency,
      total: po.total,
      supplierId: po.supplierId,
      supplierName: po.supplier.name,
      contactName: po.contact?.firstName ?? null,
      contactEmail: po.contact?.email ?? null,
      readyDate: day(po.readyDateCurrent ?? po.readyDatePromised ?? po.readyDateRequested),
    },
    order: {
      id: po.order.id,
      ref: po.order.ref,
      currency: orderCurrency,
      clientPoNumber: po.order.clientPoNumber,
      enquiryId: po.order.enquiryId,
      requiredDeliveryDate: day(po.order.requiredDeliveryDate),
    },
    lines,
    alternatives,
    currentLandedTotal: current?.toFixed(4) ?? null,
    advancePaid: po.payments.reduce((n, p) => n.add(p.amount), new Prisma.Decimal(0)),
  }
}

async function computeOptions(
  e: Awaited<ReturnType<typeof loadIssue>>,
  g: Gathered
): Promise<ResourceOption[]> {
  const clientDate = g.lines[0]?.promised ?? g.order.requiredDeliveryDate
  if (!clientDate || !g.lines.length) return []
  const [[pricing, weekends], holidays] = await Promise.all([
    getSettings(['pricing.defaults', 'calendar.country_weekends'] as const),
    holidaysFor(['AE'], new Date()),
  ])
  const calendar = { country: 'AE', holidays, weekends }
  const freightLeadDays = g.po.readyDate
    ? workingDaysBetween(
        toCalendar(g.po.readyDate),
        toCalendar(clientDate),
        'AE',
        holidays,
        weekends
      )
    : 0
  const sell = g.lines.reduce((n, l) => n.add(l.amount), new Prisma.Decimal(0)).toFixed(4)
  const current = g.currentLandedTotal
  const offer = e.fx.offer
  const priceRatio =
    offer?.newUnitPrice && g.lines.length === 1 && g.lines[0]!.poLine.unitPrice.gt(0)
      ? new Prisma.Decimal(offer.newUnitPrice).div(g.lines[0]!.poLine.unitPrice)
      : null
  return resourceOptions({
    trigger: e.fx.what?.trigger ?? 'cancelled',
    qty: Number(g.lines.reduce((n, l) => n.add(l.qty), new Prisma.Decimal(0)).toFixed(0)),
    sellTotal: sell,
    currentLandedTotal: current,
    today: today(),
    clientDate,
    freightLeadDays,
    sameSupplier:
      offer?.replacementLeadWeeks != null
        ? { leadWeeks: offer.replacementLeadWeeks, landedTotal: current }
        : null,
    newPrice: priceRatio
      ? { landedTotal: current ? new Prisma.Decimal(current).mul(priceRatio).toFixed(4) : null }
      : null,
    alternatives: g.alternatives,
    advancePaid: g.advancePaid.gt(0),
    floorPct: pricing.floorPct,
    hardMinPct: pricing.hardMinPct,
    calendar,
  })
}

/* ------------------------------------------------------------------ view ------------------------------------- */

export async function supplierIssueView(
  orderRef: string,
  viewer: Viewer
): Promise<SupplierIssueView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: {
      id: true,
      ref: true,
      clientPoNumber: true,
      enquiryId: true,
      supplierPos: {
        where: { status: { notIn: ['draft', 'cancelled', 'closed'] } },
        select: {
          id: true,
          number: true,
          supplier: { select: { name: true } },
          lines: {
            where: { cancelledAt: null },
            orderBy: { position: 'asc' },
            select: { orderLine: { select: { id: true, lineNo: true, description: true } } },
          },
        },
      },
    },
  })
  if (!o) return null
  const ex = await opsDb.orderException.findMany({
    where: { orderId: o.id, kind: 'supplier_issue' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, status: true },
  })
  const pick = ex.find((x) => ['open', 'decided'].includes(x.status)) ?? ex[0] ?? null
  const thread = await clientThread(o.enquiryId)
  const masked = viewer.role !== 'owner' && !viewer.canSeeMargins
  const view: SupplierIssueView = {
    orderRef: o.ref,
    exceptionId: null,
    status: null,
    title: 'Supplier can’t deliver',
    poLines: o.supplierPos.flatMap((p) =>
      p.lines.map((l) => ({
        supplierPoId: p.id,
        poNumber: p.number,
        supplierName: p.supplier.name,
        orderLineId: l.orderLine.id,
        lineNo: l.orderLine.lineNo,
        description: l.orderLine.description,
      }))
    ),
    supplierPo: null,
    what: null,
    offer: { replacementLeadWeeks: null, newUnitPrice: null },
    lines: [],
    options: [],
    marginsMasked: masked,
    decision: null,
    documents: [],
    client: {
      contactName: thread.contact?.firstName ?? null,
      contactEmail: thread.contact?.email ?? null,
      clientPo: o.clientPoNumber,
    },
    emails: [],
  }
  if (!pick) return view
  const e = await loadIssue(pick.id)
  const full = await opsDb.orderException.findUniqueOrThrow({
    where: { id: e.id },
    select: { title: true, decision: true },
  })
  const g = await gather(e)
  const options = (await computeOptions(e, g)).map((x) =>
    masked ? { ...x, marginBeforePct: null, marginAfterPct: null } : x
  )
  const docs = e.fx.documents ?? {}
  const [cancel, replacement, refund, actions] = await Promise.all([
    docs.cancellationDocumentId
      ? opsDb.document.findUnique({
          where: { id: docs.cancellationDocumentId },
          select: { number: true, status: true },
        })
      : null,
    docs.replacementPoId
      ? opsDb.supplierPo.findUnique({
          where: { id: docs.replacementPoId },
          select: { number: true, status: true, supplier: { select: { name: true } } },
        })
      : null,
    docs.refundAdjustmentId
      ? opsDb.supplierPoAdjustment.findUnique({
          where: { id: docs.refundAdjustmentId },
          select: { amount: true, currency: true, status: true },
        })
      : null,
    opsDb.assistantAction.findMany({
      where: { actionKey: 'order_exception_email', subjectId: e.id },
      orderBy: { createdAt: 'desc' },
      select: { state: true, inputs: true },
    }),
  ])
  const lineWord = `line${g.lines.length === 1 ? '' : 's'} ${g.lines.map((l) => l.lineNo).join(', ')}`
  const documents: SupplierIssueView['documents'] = []
  if (replacement)
    documents.push({
      key: 'replacement',
      label: `Replacement PO · ${replacement.supplier.name}`,
      sub: `${replacement.number ?? 'Number on approval'} · ${lineWord}; the Owner approves`,
      status: replacement.status,
    })
  if (cancel)
    documents.push({
      key: 'cancellation',
      label: `Supplier PO cancellation · ${cancel.number ?? ''}`,
      sub: `${lineWord[0]!.toUpperCase()}${lineWord.slice(1)} only; the other lines stay`,
      status: cancel.status,
    })
  if (refund)
    documents.push({
      key: 'refund',
      label: `Advance refund request · ${refund.currency} ${refund.amount.toFixed(2)}`,
      sub: `Advance paid on ${lineWord}`,
      status: refund.status === 'proposed' ? 'draft' : refund.status,
    })
  const emails = e.fx.emails ?? []
  const state = (purpose: string) =>
    actions.find((a) => (a.inputs as { purpose?: string } | null)?.purpose === purpose)?.state ??
    null
  return {
    ...view,
    exceptionId: e.id,
    status: e.status as OrderExceptionStatus,
    title: full.title,
    supplierPo: {
      id: g.po.id,
      number: g.po.number,
      supplierName: g.po.supplierName,
      contactName: g.po.contactName,
      contactEmail: g.po.contactEmail,
      currency: g.po.currency,
    },
    what: e.fx.what
      ? { trigger: e.fx.what.trigger, quote: e.fx.what.quote, at: e.fx.what.at }
      : null,
    offer: e.fx.offer ?? { replacementLeadWeeks: null, newUnitPrice: null },
    lines: g.lines.map((l) => ({
      orderLineId: l.orderLineId,
      lineNo: l.lineNo,
      clientPartNo: l.clientPartNo,
      description: l.description,
      qty: l.qty.toFixed(0),
    })),
    options,
    decision: (full.decision ?? null) as SupplierIssueView['decision'],
    documents,
    emails: emails.map((d) => ({ ...d, state: state(d.purpose) })),
  }
}

/* ------------------------------------------------------------------ decide ----------------------------------- */

export async function chooseSupplierIssueOption(
  by: Pick<OpsUser, 'id' | 'role'>,
  i: { exceptionId: string; optionKey: ResourceOptionKey; reason: string | null }
): Promise<void> {
  const e = await loadIssue(i.exceptionId)
  if (e.status !== 'open') throw new SafeError('The decision is already taken.')
  const g = await gather(e)
  const options = await computeOptions(e, g)
  const o = options.find((x) => x.key === i.optionKey)
  if (!o) throw new SafeError('That option is not available.')
  if (o.flags.includes('below_minimum'))
    throw new SafeError('Below the hard minimum margin: this option cannot be taken.')
  if (o.flags.includes('below_floor') && (by.role !== 'owner' || !i.reason?.trim()))
    throw new SafeError('Below the floor: the Owner takes it, with a reason.')
  if (o.key === 'accept_new_price' && by.role !== 'owner')
    throw new SafeError('Only the Owner accepts a new supplier price.')
  if (o.flags.includes('supplier_not_approved'))
    throw new SafeError('That supplier has not passed the new-supplier checks yet.')
  if (o.flags.includes('quote_lapsed'))
    throw new SafeError('That quote has lapsed: ask the supplier to hold the price first.')
  const alt = o.alternativeKey ? g.alternatives.find((a) => a.key === o.alternativeKey) : null
  const moved = o.key === 'resource' || o.key === 'partial'
  const nowQty = o.key === 'partial' ? (alt?.qtyAvailable ?? 0) : null
  let replacementPoId: string | null = null
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const docs: NonNullable<IssueEffects['documents']> = {}
    if (moved && alt) {
      // 1. The failing lines are cancelled on the PO (all, or the share a partial moves).
      let cancelledValue = new Prisma.Decimal(0)
      for (const l of g.lines) {
        const qty = nowQty != null ? new Prisma.Decimal(nowQty) : l.poLine.qty
        cancelledValue = cancelledValue.add(l.poLine.unitPrice.mul(qty))
        await writeTracked(
          tx,
          {
            actor: { kind: 'user', id: by.id },
            enquiryId: e.enquiryId,
            subjectType: 'supplier_po',
            subjectId: g.po.id,
            changes: [
              {
                field: `line.${l.poLine.position}.cancelledQty`,
                before: '0',
                after: qty.toFixed(0),
                kind: 'decision',
              },
            ],
            note: 'Cancelled: the supplier cannot deliver',
          },
          (t) =>
            t.supplierPoLine.update({
              where: { id: l.poLine.id },
              data: { cancelledQty: qty, cancelledAt: new Date() },
            })
        )
      }
      // 2. The cancellation document: the PO number + "-C" (no new sequence number), a draft.
      const number = `${g.po.number ?? 'PO'}-C`
      const prior = await tx.document.count({ where: { kind: 'supplier_po', number } })
      docs.cancellationDocumentId = (
        await tx.document.create({
          data: {
            kind: 'supplier_po',
            direction: 'produced',
            number,
            revision: prior + 1,
            orderId: g.order.id,
            enquiryId: g.order.enquiryId,
            subjectType: 'supplier_po',
            subjectId: g.po.id,
            companyId: g.po.supplierId,
            status: 'draft',
          },
          select: { id: true },
        })
      ).id
      await tx.supplierPoAdjustment.create({
        data: {
          supplierPoId: g.po.id,
          kind: 'cancellation_credit',
          status: 'proposed',
          amount: cancelledValue,
          currency: g.po.currency,
          reason: `Cancelled: ${list(g.lines.map((l) => `line ${l.poLine.position}`))}`,
          orderExceptionId: e.id,
          createdById: by.id,
        },
      })
      // 3. The advance paid on the cancelled lines, asked back (re-source only).
      if (o.key === 'resource' && g.advancePaid.gt(0) && g.po.total.gt(0))
        docs.refundAdjustmentId = (
          await tx.supplierPoAdjustment.create({
            data: {
              supplierPoId: g.po.id,
              kind: 'refund_request',
              status: 'proposed',
              amount: g.advancePaid.mul(cancelledValue).div(g.po.total).toDecimalPlaces(2),
              currency: g.po.currency,
              reason: 'Advance paid on cancelled lines',
              orderExceptionId: e.id,
              createdById: by.id,
            },
            select: { id: true },
          })
        ).id
      // 4. The replacement PO (draft; #28 asks the Owner).
      const q = await tx.supplierQuote.findUniqueOrThrow({
        where: { id: alt.quoteId },
        select: {
          id: true,
          supplierId: true,
          currency: true,
          incoterm: true,
          incotermPlace: true,
          paymentTerms: true,
          rfqId: true,
          recipient: { select: { contactId: true } },
          lines: {
            where: { id: { in: alt.quoteLines.map((x) => x.quoteLineId) } },
            select: {
              id: true,
              enquiryLineId: true,
              unitPrice: true,
              offeredPartNo: true,
              supplierItemNo: true,
              offeredDescription: true,
            },
          },
        },
      })
      const sent = q.rfqId
        ? await tx.supplierRfqLine.findMany({
            where: { rfqId: q.rfqId, lineId: { in: alt.quoteLines.map((x) => x.enquiryLineId) } },
            select: { lineId: true, sentDescription: true },
          })
        : []
      const rows = g.lines.map((l, k) => {
        const ql = q.lines.find((x) => x.enquiryLineId === l.enquiryLineId)!
        const qty = nowQty != null ? new Prisma.Decimal(nowQty) : l.qty
        const unit = ql.unitPrice ?? new Prisma.Decimal(0)
        return {
          orderLineId: l.orderLineId,
          position: k + 1,
          description:
            sent.find((s) => s.lineId === l.enquiryLineId)?.sentDescription ??
            ql.offeredDescription ??
            'As per your offer',
          partNo: ql.offeredPartNo ?? ql.supplierItemNo ?? null,
          qty,
          unitPrice: unit,
          amount: unit.mul(qty),
        }
      })
      replacementPoId = (
        await tx.supplierPo.create({
          data: {
            orderId: g.order.id,
            supplierId: q.supplierId,
            contactId: q.recipient?.contactId ?? null,
            supplierQuoteId: q.id,
            currency: q.currency ?? g.po.currency,
            incoterm: q.incoterm,
            incotermPlace: q.incotermPlace,
            paymentTerms: q.paymentTerms,
            total: rows.reduce((n, r) => n.add(r.amount), new Prisma.Decimal(0)),
            holdUntilClientAdvance: false,
            readyDateRequested: g.order.requiredDeliveryDate
              ? new Date(`${g.order.requiredDeliveryDate}T00:00:00Z`)
              : null,
            lines: { create: rows },
          },
          select: { id: true },
        })
      ).id
      docs.replacementPoId = replacementPoId
    }
    if (o.key === 'wait')
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          enquiryId: e.enquiryId,
          subjectType: 'supplier_po',
          subjectId: g.po.id,
          changes: [
            {
              field: 'readyDateCurrent',
              before: g.po.readyDate,
              after: o.clientDateAfter,
              kind: 'other',
            },
          ],
          note: 'Waiting for the supplier’s replacement',
        },
        async () => undefined
      )
    if (o.key === 'accept_new_price' && e.fx.offer?.newUnitPrice && g.lines.length === 1) {
      const l = g.lines[0]!
      const diff = new Prisma.Decimal(e.fx.offer.newUnitPrice)
        .sub(l.poLine.unitPrice)
        .mul(l.poLine.qty)
      await tx.supplierPoAdjustment.create({
        data: {
          supplierPoId: g.po.id,
          kind: diff.isNegative() ? 'deduction' : 'surcharge',
          status: 'agreed',
          agreedAt: new Date(),
          amount: diff.abs(),
          currency: g.po.currency,
          reason: 'New supplier price accepted',
          orderExceptionId: e.id,
          createdById: by.id,
        },
      })
    }
    await patchEffects(tx, e.id, { documents: docs })
    await decideInTx(tx, by, {
      exceptionId: e.id,
      optionKey: o.key,
      inputs: {
        alternativeKey: o.alternativeKey,
        reason: i.reason?.trim() || null,
        marginAfterPct: o.marginAfterPct,
        clientDateAfter: o.clientDateAfter,
        slipWeeks: o.slipWeeks,
        nowQty,
      },
      effects: null,
    })
  }, TX_OPTIONS)
  if (replacementPoId)
    await requestAction({
      actionKey: 'supplier_pos',
      subjectType: 'supplier_po',
      subjectId: replacementPoId,
      enquiryId: e.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion: 'po:v0',
      requestedById: by.id,
    })
}

/* ------------------------------------------------------------------ drafts ----------------------------------- */

type IssuePurpose = 'client_notice' | 'supplier_cancellation' | 'refund_request'

/** Draft one of the decision's emails into Review (order_exception_email, Draft and ask). */
export async function draftSupplierIssueEmail(
  by: By,
  i: { exceptionId: string; purpose: IssuePurpose }
): Promise<void> {
  const e = await loadIssue(i.exceptionId)
  if (e.status !== 'decided') throw new SafeError('Choose an option first.')
  const full = await opsDb.orderException.findUniqueOrThrow({
    where: { id: e.id },
    select: { decision: true },
  })
  const decision = full.decision as {
    optionKey: ResourceOptionKey
    inputs: { clientDateAfter: string; slipWeeks: number; nowQty: number | null }
  }
  const g = await gather(e)
  const lineWord = `line${g.lines.length === 1 ? '' : 's'} ${g.lines.map((l) => l.lineNo).join(', ')}`
  if (i.purpose === 'client_notice') {
    const thread = await clientThread(g.order.enquiryId)
    if (!thread.contact?.email) throw new SafeError('The client has no email on file.')
    const before = g.lines[0]?.promised ?? g.order.requiredDeliveryDate
    const after = decision.inputs.clientDateAfter
    if (!before || after <= before)
      throw new SafeError('The client date does not move: no notice is needed.')
    const what = list(
      g.lines.map(
        (l) =>
          `the ${l.description.toLowerCase()} on line ${l.lineNo}${l.clientPartNo ? ` (${l.clientPartNo})` : ''}`
      )
    )
    const sentence =
      decision.optionKey === 'partial' && decision.inputs.nowQty != null
        ? `For ${what}, ${decision.inputs.nowQty} will arrive on schedule and the remaining ${Number(g.lines[0]!.qty.toFixed(0)) - decision.inputs.nowQty} on ${long(after)}.`
        : `${what[0]!.toUpperCase()}${what.slice(1)} will now arrive ${decision.inputs.slipWeeks ? `${decision.inputs.slipWeeks === 1 ? 'one week' : `${decision.inputs.slipWeeks} weeks`} later, on ${long(after)}` : `on ${long(after)}`}${decision.optionKey === 'resource' ? ', from an alternative source with the same specification' : ''}.`
    await draftExceptionEmail(
      e.id,
      {
        purpose: 'client_notice',
        mailbox: 'sales',
        supplierPoId: null,
        to: [thread.contact.email],
        subject: `Revised delivery · your order ${g.order.clientPoNumber}`,
        body: [
          `Dear ${thread.contact.firstName ?? 'Sir or Madam'},`,
          `${sentence} All other lines are on schedule.`,
          'Kind regards,',
        ].join('\n\n'),
        kind: 'delivery_update',
        statesClientAmount: false,
      },
      by.id
    )
    return
  }
  if (!g.po.contactEmail) throw new SafeError('The supplier PO has no contact email.')
  const positions = list(g.lines.map((l) => `line ${l.poLine.position} (${l.poLine.description})`))
  if (i.purpose === 'supplier_cancellation') {
    if (!['resource', 'partial'].includes(decision.optionKey))
      throw new SafeError('Nothing is cancelled with this option.')
    const qtyText =
      decision.inputs.nowQty != null
        ? `${decision.inputs.nowQty} of the quantity on ${positions}`
        : positions
    await draftExceptionEmail(
      e.id,
      {
        purpose: 'supplier_cancellation',
        mailbox: 'purchase',
        supplierPoId: g.po.id,
        to: [g.po.contactEmail],
        subject: `Cancellation · PO ${g.po.number ?? ''}`.trim(),
        body: [
          `Dear ${g.po.contactName ?? 'Sir or Madam'},`,
          `As you cannot supply it, please cancel ${qtyText} of our PO ${g.po.number ?? ''}. The other lines of the PO stay as ordered. Our cancellation ${g.po.number ?? ''}-C confirms it.`,
          'Kind regards,',
        ]
          .join('\n\n')
          .replace(/ {2,}/g, ' '),
        kind: 'supplier_po_cancellation',
        statesClientAmount: false,
      },
      by.id
    )
    return
  }
  const refundId = e.fx.documents?.refundAdjustmentId
  const refund = refundId
    ? await opsDb.supplierPoAdjustment.findUnique({
        where: { id: refundId },
        select: { amount: true, currency: true },
      })
    : null
  if (!refund) throw new SafeError('No advance was paid on these lines.')
  await draftExceptionEmail(
    e.id,
    {
      purpose: 'refund_request',
      mailbox: 'purchase',
      supplierPoId: g.po.id,
      to: [g.po.contactEmail],
      subject: `Advance refund · PO ${g.po.number ?? ''}`.trim(),
      body: [
        `Dear ${g.po.contactName ?? 'Sir or Madam'},`,
        `Following the cancellation of ${positions} on our PO ${g.po.number ?? ''}, please refund the advance paid on it: ${refund.currency} ${refund.amount.toFixed(2)}, to the account it came from. Please confirm the date of the transfer.`,
        'Kind regards,',
      ].join('\n\n'),
      kind: 'supplier_refund_request',
      statesClientAmount: false,
    },
    by.id
  )
}

/** What the decision set in motion is done (the replacement PO approved, the emails sent): the exception resolves. */
export async function resolveSupplierIssue(by: By, exceptionId: string): Promise<void> {
  const e = await loadIssue(exceptionId)
  if (e.status !== 'decided') throw new SafeError('Choose an option first.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await resolveException(tx, e.id, { kind: 'user', id: by.id })
  }, TX_OPTIONS)
}
