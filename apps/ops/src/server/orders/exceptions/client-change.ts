import 'server-only'
import {
  cancellationCharge,
  changeImpact,
  clausePercent,
  type ChangeLineImpact,
  type ChargePolicy,
  type OrderExceptionStatus,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../../../lib/access-core'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { clientThread } from '../../enquiry/client-thread'
import {
  decideInTx,
  draftExceptionEmail,
  openException,
  resolveException,
  type ExceptionEmailDraft,
} from './service'

/**
 * Board 198 · Client changes or cancels (S28-T04). After the OA a client moves a date, changes a quantity or
 * cancels lines. The page shows what each supplier line allows (ops-core `changeImpact`: not yet ordered, a
 * restocking fee the supplier named, in production, not known yet so ask, shipped), Indus's cost, and the charge to
 * the client under the cancellation clause of the client's terms preset (`cancellationCharge`; the clause text and
 * percentage are database content; without a clause "per terms" is refused). Amounts in the order currency use the
 * order's locked FX (the quotation's snapshot).
 *
 * Deciding records the charge on the OrderChange, cancels the quantities on the order and the PO lines, books
 * restocking fees as order costs, and drafts the OA revision ("<OA>-R<n>", a draft document superseding the issued
 * one). Then the emails: the client reply (sales@, with the charge; the client mailbox is the Owner's alone), one PO
 * amendment per affected supplier (purchase@, nothing that identifies the client) and, while a supplier's answer is
 * missing, the question to them.
 *
 * (decision) PO amendments go through order_exception_email (Draft and ask, supplier mailbox), not a #28 card: the
 * amendment changes an issued PO's lines, it does not raise a new PO. The credit note on a refunded advance is listed
 * for the money flow (P21, board 203) and not drafted here.
 */
type By = Pick<OpsUser, 'id' | 'role'>
type Viewer = Pick<OpsUser, 'id' | 'role' | 'canSeeMargins'>
export type ClientChangeKind = 'date_change' | 'quantity_change' | 'cancellation'

interface ChangeEffects {
  change?: {
    kind: ClientChangeKind
    quote: string | null
    at: string
    orderLineIds: string[]
    newDate: string | null
    newQty: Record<string, number>
    /** The open quantity of each line when the change was opened (what a cancellation takes). */
    openQty?: Record<string, string>
  }
  answers?: Record<string, { canCancel: boolean; feePct: number | null; at: string }>
  asked?: Record<string, string>
  documents?: { oaRevisionId?: string | null }
  emails?: ExceptionEmailDraft[]
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]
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
const shortDay = (key: string) =>
  `${Number(key.slice(8, 10))} ${MONTHS_SHORT[Number(key.slice(5, 7)) - 1]}`
const list = (xs: readonly string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`
const whole = (v: string) => Math.round(Number(v)).toLocaleString('en-US')

export interface ClientChangeRow {
  supplierPoId: string
  supplierPoLineId: string
  poNumber: string | null
  supplierName: string
  orderLineId: string
  lineNo: number
  description: string
  cancelQty: string
  impact: ChangeLineImpact
  askedAt: string | null
}

export interface ClientChangeView {
  orderRef: string
  exceptionId: string | null
  status: OrderExceptionStatus | null
  changeId: string | null
  orderLines: Array<{ id: string; lineNo: number; description: string; qty: string }>
  change: ChangeEffects['change'] | null
  currency: string
  rows: ClientChangeRow[]
  clause: {
    code: string
    title: string
    body: string
    pct: number | null
    awaitingSignoff: boolean
  } | null
  cancelledValue: string
  costToIndusAed: string | null
  charge: {
    perTerms: string | null
    perTermsBlocked: string | null
    costOnly: string | null
    policy: ChargePolicy | null
    amount: string | null
  }
  shipped: boolean
  marginsMasked: boolean
  oaRevision: { number: string | null; status: string } | null
  advancePaid: boolean
  client: { contactName: string | null; contactEmail: string | null; clientPo: string }
  emails: Array<ExceptionEmailDraft & { state: string | null }>
}

/* ------------------------------------------------------------------ open ------------------------------------- */

export async function openClientChange(
  by: By,
  i: {
    orderRef: string
    kind: ClientChangeKind
    orderLineIds: string[]
    quote: string | null
    newDate: string | null
    newQty: Record<string, number>
    sourceMessageId?: string | null
  }
): Promise<string> {
  const o = await opsDb.order.findUnique({
    where: { ref: i.orderRef },
    select: {
      id: true,
      stage: true,
      lines: { select: { id: true, qty: true, cancelledQty: true } },
    },
  })
  if (!o) throw new SafeError('That order was not found.')
  if (['delivered', 'invoiced', 'paid', 'closed', 'cancelled'].includes(o.stage))
    throw new SafeError('The order is delivered: use a return and a claim instead.')
  const lines = o.lines.filter((l) => i.orderLineIds.includes(l.id))
  if (!lines.length || lines.length !== i.orderLineIds.length)
    throw new SafeError('Pick the lines the client wants to change.')
  if (i.kind === 'date_change' && !/^\d{4}-\d{2}-\d{2}$/.test(i.newDate ?? ''))
    throw new SafeError('Give the new date the client asks for.')
  if (i.kind === 'quantity_change')
    for (const l of lines)
      if (i.newQty[l.id] == null || i.newQty[l.id]! < 0)
        throw new SafeError('Give the new quantity for each line.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const change = await tx.orderChange.create({
      data: {
        orderId: o.id,
        kind: i.kind,
        status: 'assessing',
        requestedAt: new Date(),
        sourceMessageId: i.sourceMessageId ?? null,
        details: {
          orderLineIds: i.orderLineIds,
          quote: i.quote,
          newDate: i.newDate,
          newQty: i.newQty,
        } as Prisma.InputJsonValue,
      },
      select: { id: true },
    })
    const id = await openException(tx, {
      orderId: o.id,
      kind: 'client_change',
      subjectId: change.id,
      trigger: i.sourceMessageId ? 'mail' : 'manual',
      sourceMessageId: i.sourceMessageId ?? null,
      title: 'Client change',
      actor: { kind: 'user', id: by.id },
    })
    await tx.orderException.update({
      where: { id },
      data: {
        effects: {
          change: {
            kind: i.kind,
            quote: i.quote?.trim() || null,
            at: new Date().toISOString(),
            orderLineIds: i.orderLineIds,
            newDate: i.newDate,
            newQty: i.newQty,
            openQty: Object.fromEntries(
              lines.map((l) => [l.id, l.qty.sub(l.cancelledQty).toFixed(4)])
            ),
          },
        } as unknown as Prisma.InputJsonValue,
      },
    })
    return id
  }, TX_OPTIONS)
}

async function loadChange(exceptionId: string) {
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
  if (!e || e.kind !== 'client_change' || !e.subjectId)
    throw new SafeError('That exception was not found.')
  return { ...e, changeId: e.subjectId, fx: (e.effects ?? {}) as ChangeEffects }
}

async function patch(tx: Prisma.TransactionClient, id: string, p: Partial<ChangeEffects>) {
  const cur = await tx.orderException.findUniqueOrThrow({
    where: { id },
    select: { effects: true },
  })
  const prev = (cur.effects ?? {}) as ChangeEffects
  await tx.orderException.update({
    where: { id },
    data: {
      effects: {
        ...prev,
        ...p,
        ...(p.answers ? { answers: { ...prev.answers, ...p.answers } } : {}),
        ...(p.asked ? { asked: { ...prev.asked, ...p.asked } } : {}),
        ...(p.documents ? { documents: { ...prev.documents, ...p.documents } } : {}),
      } as unknown as Prisma.InputJsonValue,
    },
  })
}

/* ------------------------------------------------------------------ assess ----------------------------------- */

async function gather(e: Awaited<ReturnType<typeof loadChange>>) {
  const c = e.fx.change
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: e.orderId },
    select: {
      id: true,
      ref: true,
      currency: true,
      total: true,
      clientPoNumber: true,
      enquiryId: true,
      requiredDeliveryDate: true,
      quotation: { select: { fxSnapshot: true, fxRateToAed: true, currency: true } },
      termsPreset: {
        select: {
          clauses: {
            where: { clause: { category: 'cancellation', archivedAt: null } },
            orderBy: { position: 'asc' },
            take: 1,
            select: {
              variableValues: true,
              clause: {
                select: {
                  code: true,
                  title: true,
                  body: true,
                  variables: true,
                  signoffStatus: true,
                },
              },
            },
          },
        },
      },
      clientInvoices: {
        where: { kind: 'proforma_advance', status: { in: ['paid', 'part_paid'] } },
        select: { id: true },
      },
      lines: {
        orderBy: { lineNo: 'asc' },
        select: {
          id: true,
          lineNo: true,
          description: true,
          qty: true,
          rate: true,
          cancelledQty: true,
          supplierPoLines: {
            // Lines another change already cancelled drop out while this one is open.
            where: e.status === 'open' ? { cancelledAt: null } : {},
            select: {
              id: true,
              qty: true,
              unitPrice: true,
              supplierPo: {
                select: {
                  id: true,
                  number: true,
                  status: true,
                  currency: true,
                  supplier: { select: { name: true } },
                },
              },
            },
          },
        },
      },
    },
  })
  const rates = ((o.quotation?.fxSnapshot ?? {}) as { rates?: Record<string, number | string> })
    .rates
  const aedPer = (ccy: string): string | null => {
    if (ccy === 'AED') return '1'
    const r = rates?.[ccy]
    if (r != null) return String(r)
    if (o.quotation?.currency === ccy && o.quotation.fxRateToAed)
      return o.quotation.fxRateToAed.toFixed(10)
    return null
  }
  const affected = o.lines.filter((l) => c?.orderLineIds.includes(l.id))
  const cancelQty = (l: (typeof affected)[number]) =>
    c?.kind === 'cancellation'
      ? c.openQty?.[l.id] != null
        ? new Prisma.Decimal(c.openQty[l.id]!)
        : l.qty.sub(l.cancelledQty)
      : c?.kind === 'quantity_change' && c.newQty[l.id] != null && l.qty.gt(c.newQty[l.id]!)
        ? l.qty.sub(new Prisma.Decimal(c.newQty[l.id]!))
        : new Prisma.Decimal(0)
  const rows: ClientChangeRow[] = []
  const inputs = []
  let cancelledValue = new Prisma.Decimal(0)
  for (const l of affected) {
    const q = cancelQty(l)
    cancelledValue = cancelledValue.add(l.rate.mul(q))
    for (const pl of l.supplierPoLines) {
      const share = Prisma.Decimal.min(q, pl.qty)
      const fx = aedPer(pl.supplierPo.currency)
      const answer = e.fx.answers?.[pl.id] ?? null
      inputs.push({
        key: pl.id,
        poStatus: pl.supplierPo.status,
        answer: answer ? { canCancel: answer.canCancel, feePct: answer.feePct } : null,
        supplierAmount: pl.unitPrice.mul(share).toFixed(4),
        supplierCurrency: pl.supplierPo.currency,
        fxAedPerUnit: fx ?? '0',
      })
      rows.push({
        supplierPoId: pl.supplierPo.id,
        supplierPoLineId: pl.id,
        poNumber: pl.supplierPo.number,
        supplierName: pl.supplierPo.supplier.name,
        orderLineId: l.id,
        lineNo: l.lineNo,
        description: l.description,
        cancelQty: share.toFixed(0),
        impact: null as unknown as ChangeLineImpact,
        askedAt: e.fx.asked?.[pl.supplierPo.id] ?? null,
      })
    }
  }
  const impact = changeImpact(inputs)
  rows.forEach((r, k) => (r.impact = impact.lines[k]!))
  const pc = o.termsPreset?.clauses[0] ?? null
  const clause = pc
    ? {
        code: pc.clause.code,
        title: pc.clause.title,
        body: pc.clause.body,
        pct: clausePercent(
          pc.clause.body,
          (pc.clause.variables ?? {}) as Record<string, unknown>,
          (pc.variableValues ?? {}) as Record<string, unknown>
        ),
        awaitingSignoff: pc.clause.signoffStatus === 'awaiting',
      }
    : null
  return {
    o,
    rows,
    clause,
    cancelledValue: cancelledValue.toFixed(4),
    costToIndusAed: impact.costToIndusAed,
    orderFx: aedPer(o.currency),
    affected,
    cancelQty,
  }
}

function charges(g: Awaited<ReturnType<typeof gather>>) {
  const base = {
    cancelledValue: g.cancelledValue,
    currency: g.o.currency,
    clausePct: g.clause?.pct ?? null,
    costToIndusAed: g.costToIndusAed ?? '0',
    fxAedPerUnit: g.orderFx ?? '0',
  }
  const c = cancellationCharge({ ...base, policy: 'waive' })
  return {
    perTerms: c.perTermsAmount,
    perTermsBlocked: c.perTermsBlocked,
    costOnly: g.costToIndusAed != null && g.orderFx ? c.costInOrderCurrency : null,
    compute: (policy: ChargePolicy) => cancellationCharge({ ...base, policy }),
  }
}

/* ------------------------------------------------------------------ view ------------------------------------- */

export async function clientChangeView(
  orderRef: string,
  viewer: Viewer
): Promise<ClientChangeView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: {
      id: true,
      ref: true,
      currency: true,
      clientPoNumber: true,
      enquiryId: true,
      stage: true,
      lines: {
        orderBy: { lineNo: 'asc' },
        select: { id: true, lineNo: true, description: true, qty: true },
      },
    },
  })
  if (!o) return null
  const ex = await opsDb.orderException.findMany({
    where: { orderId: o.id, kind: 'client_change' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, status: true },
  })
  const pick = ex.find((x) => ['open', 'decided'].includes(x.status)) ?? ex[0] ?? null
  const thread = await clientThread(o.enquiryId)
  const masked = viewer.role !== 'owner' && !viewer.canSeeMargins
  const base: ClientChangeView = {
    orderRef: o.ref,
    exceptionId: null,
    status: null,
    changeId: null,
    orderLines: o.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      description: l.description,
      qty: l.qty.toFixed(0),
    })),
    change: null,
    currency: o.currency,
    rows: [],
    clause: null,
    cancelledValue: '0',
    costToIndusAed: null,
    charge: { perTerms: null, perTermsBlocked: null, costOnly: null, policy: null, amount: null },
    shipped: ['shipped', 'delivered', 'invoiced', 'paid', 'closed'].includes(o.stage),
    marginsMasked: masked,
    oaRevision: null,
    advancePaid: false,
    client: {
      contactName: thread.contact?.firstName ?? null,
      contactEmail: thread.contact?.email ?? null,
      clientPo: o.clientPoNumber,
    },
    emails: [],
  }
  if (!pick) return base
  const e = await loadChange(pick.id)
  const g = await gather(e)
  const ch = charges(g)
  const [change, oa, actions] = await Promise.all([
    opsDb.orderChange.findUnique({
      where: { id: e.changeId },
      select: { chargePolicy: true, chargeAmount: true },
    }),
    e.fx.documents?.oaRevisionId
      ? opsDb.document.findUnique({
          where: { id: e.fx.documents.oaRevisionId },
          select: { number: true, status: true },
        })
      : null,
    opsDb.assistantAction.findMany({
      where: { actionKey: 'order_exception_email', subjectId: e.id },
      orderBy: { createdAt: 'desc' },
      select: { state: true, inputs: true },
    }),
  ])
  const state = (purpose: string) =>
    actions.find((a) => (a.inputs as { purpose?: string } | null)?.purpose === purpose)?.state ??
    null
  return {
    ...base,
    exceptionId: e.id,
    status: e.status as OrderExceptionStatus,
    changeId: e.changeId,
    change: e.fx.change ?? null,
    rows: masked
      ? g.rows.map((r) => ({ ...r, impact: { ...r.impact, costToIndusAed: null } }))
      : g.rows,
    clause: g.clause,
    cancelledValue: g.cancelledValue,
    costToIndusAed: masked ? null : g.costToIndusAed,
    charge: {
      perTerms: ch.perTerms,
      perTermsBlocked: ch.perTermsBlocked,
      costOnly: masked ? null : ch.costOnly,
      policy: (change?.chargePolicy as ChargePolicy | null) ?? null,
      amount: change?.chargeAmount?.toFixed(4) ?? null,
    },
    oaRevision: oa ? { number: oa.number, status: oa.status } : null,
    advancePaid: g.o.clientInvoices.length > 0,
    emails: (e.fx.emails ?? []).map((d) => ({ ...d, state: state(d.purpose) })),
  }
}

/* ------------------------------------------------------------------ supplier answers ------------------------- */

/** What a supplier said about cancelling a line (from their reply). */
export async function recordSupplierAnswer(
  by: By,
  i: { exceptionId: string; supplierPoLineId: string; canCancel: boolean; feePct: number | null }
): Promise<void> {
  const e = await loadChange(i.exceptionId)
  if (e.status !== 'open') throw new SafeError('The decision is already taken.')
  if (i.feePct != null && (i.feePct < 0 || i.feePct > 100))
    throw new SafeError('Give the fee as a percentage.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await patch(tx, e.id, {
      answers: {
        [i.supplierPoLineId]: {
          canCancel: i.canCancel,
          feePct: i.canCancel ? i.feePct : null,
          at: new Date().toISOString(),
        },
      },
    })
  }, TX_OPTIONS)
}

/** Ask the supplier whether the line can still be cancelled (purchase@, the PO thread, no client identifiers). */
export async function askSupplier(
  by: By,
  i: { exceptionId: string; supplierPoId: string }
): Promise<void> {
  const e = await loadChange(i.exceptionId)
  const g = await gather(e)
  const rows = g.rows.filter((r) => r.supplierPoId === i.supplierPoId)
  if (!rows.length) throw new SafeError('That PO has no affected line.')
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: i.supplierPoId },
    select: { number: true, contact: { select: { firstName: true, email: true } } },
  })
  if (!po.contact?.email) throw new SafeError('The supplier PO has no contact email.')
  const what = list(rows.map((r) => `${r.cancelQty} of ${r.description.toLowerCase()}`))
  await draftExceptionEmail(
    e.id,
    {
      purpose: `ask:${i.supplierPoId}`,
      mailbox: 'purchase',
      supplierPoId: i.supplierPoId,
      to: [po.contact.email],
      subject: `Cancellation possible? · PO ${po.number ?? ''}`.trim(),
      body: [
        `Dear ${po.contact.firstName ?? 'Sir or Madam'},`,
        `Could we still cancel ${what} on our PO ${po.number ?? ''}? If so, please tell us any restocking or cancellation charge; if production has started, please say so.`,
        'Kind regards,',
      ]
        .join('\n\n')
        .replace(/ {2,}/g, ' '),
      kind: 'supplier_query',
      statesClientAmount: false,
    },
    by.id
  )
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await patch(tx, e.id, { asked: { [i.supplierPoId]: new Date().toISOString() } })
  }, TX_OPTIONS)
}

/* ------------------------------------------------------------------ decide ----------------------------------- */

/**
 * The charge to the client and everything it sets in motion. Only the Owner states a client amount.
 */
export async function chooseClientCharge(
  by: By,
  i: { exceptionId: string; policy: ChargePolicy }
): Promise<void> {
  const e = await loadChange(i.exceptionId)
  if (e.status !== 'open') throw new SafeError('The decision is already taken.')
  const c = e.fx.change
  if (!c) throw new SafeError('That change was not found.')
  const g = await gather(e)
  if (c.kind === 'quantity_change' && g.affected.every((l) => g.cancelQty(l).isZero()))
    throw new SafeError(
      'A larger quantity is priced as an addition from the enquiry, never from this page.'
    )
  if (g.rows.some((r) => r.impact.canChange === 'shipped'))
    throw new SafeError('Shipped · use a return and claim.')
  const ch = charges(g)
  if (i.policy === 'per_terms' && ch.perTermsBlocked) throw new SafeError(ch.perTermsBlocked)
  if (i.policy === 'cost_only' && ch.costOnly == null)
    throw new SafeError('Indus’s cost is not known yet: ask the suppliers first.')
  const charge = c.kind === 'date_change' ? null : ch.compute(i.policy)
  if (charge && Number(charge.chargeAmount) > 0 && by.role !== 'owner')
    throw new SafeError('Only the Owner states a charge to the client.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    // 1. Quantities off the order and the supplier PO lines that can still be cancelled.
    for (const l of g.affected) {
      const q = g.cancelQty(l)
      if (q.isZero()) continue
      const cur = await tx.orderLine.findUniqueOrThrow({
        where: { id: l.id },
        select: { cancelledQty: true },
      })
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          enquiryId: e.enquiryId,
          subjectType: 'order',
          subjectId: e.orderId,
          changes: [
            {
              field: `line.${l.lineNo}.cancelledQty`,
              before: cur.cancelledQty.toFixed(0),
              after: cur.cancelledQty.add(q).toFixed(0),
              kind: 'decision',
            },
          ],
          note:
            c.kind === 'cancellation'
              ? 'Cancelled by the client'
              : 'Quantity reduced by the client',
        },
        (t) =>
          t.orderLine.update({
            where: { id: l.id },
            data: { cancelledQty: cur.cancelledQty.add(q) },
          })
      )
    }
    for (const r of g.rows) {
      if (r.impact.canChange === 'no_in_production' || r.impact.canChange === 'unknown') continue
      if (Number(r.cancelQty) <= 0) continue
      await tx.supplierPoLine.update({
        where: { id: r.supplierPoLineId },
        data: { cancelledQty: new Prisma.Decimal(r.cancelQty), cancelledAt: new Date() },
      })
      if (r.impact.canChange === 'yes_with_fee' && r.impact.costToIndusAed)
        await tx.orderCost.create({
          data: {
            orderId: e.orderId,
            kind: 'restocking',
            label: `Restocking · line ${r.lineNo}`,
            estimateAed: new Prisma.Decimal(r.impact.costToIndusAed),
            actualAmount: r.impact.feeAmount ? new Prisma.Decimal(r.impact.feeAmount) : null,
            actualCurrency: r.impact.feeCurrency,
          },
        })
    }
    // 2. A date change: the lines' promised date.
    if (c.kind === 'date_change' && c.newDate)
      for (const l of g.affected)
        await tx.orderLine.update({
          where: { id: l.id },
          data: { promisedDeliveryDate: new Date(`${c.newDate}T00:00:00Z`) },
        })
    // 3. The OA revision: a draft "<OA>-R<n>" superseding the issued OA.
    let oaRevisionId: string | null = null
    const oa = await tx.document.findFirst({
      where: {
        orderId: e.orderId,
        kind: 'order_acknowledgement',
        status: { in: ['approved', 'sent'] },
        supersededBy: null,
      },
      orderBy: { revision: 'desc' },
      select: { id: true, number: true, revision: true, enquiryId: true, companyId: true },
    })
    if (oa?.number) {
      const base = oa.number.replace(/-R\d+$/, '')
      oaRevisionId = (
        await tx.document.create({
          data: {
            kind: 'order_acknowledgement',
            direction: 'produced',
            number: `${base}-R${oa.revision}`,
            revision: oa.revision + 1,
            orderId: e.orderId,
            enquiryId: oa.enquiryId,
            companyId: oa.companyId,
            subjectType: 'order',
            subjectId: e.orderId,
            status: 'draft',
            supersedesId: oa.id,
            reissueReason: 'client_request',
          },
          select: { id: true },
        })
      ).id
    }
    await tx.orderChange.update({
      where: { id: e.changeId },
      data: {
        status: 'decided',
        chargePolicy: charge ? i.policy : null,
        chargeAmount: charge ? new Prisma.Decimal(charge.chargeAmount) : null,
        chargeCurrency: charge ? charge.chargeCurrency : null,
        costToIndusAed: g.costToIndusAed ? new Prisma.Decimal(g.costToIndusAed) : null,
        oaRevisionDocumentId: oaRevisionId,
        decidedById: by.id,
        decidedAt: new Date(),
      },
    })
    await patch(tx, e.id, { documents: { oaRevisionId } })
    await decideInTx(tx, by, {
      exceptionId: e.id,
      optionKey: i.policy,
      inputs: {
        chargeAmount: charge?.chargeAmount ?? null,
        chargeCurrency: charge?.chargeCurrency ?? g.o.currency,
      },
      effects: null,
    })
  }, TX_OPTIONS)
}

/* ------------------------------------------------------------------ drafts ----------------------------------- */

export async function draftClientChangeReply(by: By, exceptionId: string): Promise<void> {
  const e = await loadChange(exceptionId)
  if (e.status !== 'decided') throw new SafeError('Choose the charge first.')
  const c = e.fx.change!
  const g = await gather(e)
  const change = await opsDb.orderChange.findUniqueOrThrow({
    where: { id: e.changeId },
    select: { chargeAmount: true, chargeCurrency: true, chargePolicy: true },
  })
  const thread = await clientThread(g.o.enquiryId)
  if (!thread.contact?.email) throw new SafeError('The client has no email on file.')
  const lines = list(g.affected.map((l) => String(l.lineNo)))
  const lineWord = `line${g.affected.length === 1 ? '' : 's'} ${lines}`
  const done =
    c.kind === 'cancellation'
      ? `We have cancelled ${lineWord} as requested.`
      : c.kind === 'quantity_change'
        ? `We have reduced the quantity on ${lineWord} as requested.`
        : `We have moved the delivery of ${lineWord} to ${long(c.newDate!)} as requested.`
  const amount = change.chargeAmount && change.chargeAmount.gt(0) ? change.chargeAmount : null
  const chargeText =
    c.kind === 'date_change'
      ? null
      : amount
        ? change.chargePolicy === 'per_terms' && g.clause
          ? `Under clause ${g.clause.code} of our terms, a cancellation charge of ${change.chargeCurrency} ${whole(amount.toFixed(4))} applies.`
          : `A charge of ${change.chargeCurrency} ${whole(amount.toFixed(4))} applies to cover the costs already incurred.`
        : 'There is no charge for this change.'
  const oa = e.fx.documents?.oaRevisionId
    ? await opsDb.document.findUnique({
        where: { id: e.fx.documents.oaRevisionId },
        select: { number: true },
      })
    : null
  await draftExceptionEmail(
    e.id,
    {
      purpose: 'client_reply',
      mailbox: 'sales',
      supplierPoId: null,
      to: [thread.contact.email],
      subject: `Your order ${g.o.clientPoNumber} · change confirmed`,
      body: [
        `Dear ${thread.contact.firstName ?? 'Sir or Madam'},`,
        [
          done,
          chargeText,
          oa?.number ? `A revised order acknowledgement ${oa.number} follows.` : null,
        ]
          .filter(Boolean)
          .join(' '),
        'Kind regards,',
      ].join('\n\n'),
      kind: 'client_order_change',
      statesClientAmount: !!amount,
    },
    by.id
  )
}

/** One amendment per affected supplier PO (purchase@, the PO thread): the lines cancelled, reduced or re-dated. */
export async function draftPoAmendments(by: By, exceptionId: string): Promise<number> {
  const e = await loadChange(exceptionId)
  if (e.status !== 'decided') throw new SafeError('Choose the charge first.')
  const c = e.fx.change!
  const g = await gather(e)
  const byPo = new Map<string, ClientChangeRow[]>()
  for (const r of g.rows) byPo.set(r.supplierPoId, [...(byPo.get(r.supplierPoId) ?? []), r])
  let n = 0
  for (const [poId, rows] of byPo) {
    const po = await opsDb.supplierPo.findUniqueOrThrow({
      where: { id: poId },
      select: {
        number: true,
        readyDateRequested: true,
        contact: { select: { firstName: true, email: true } },
        lines: {
          where: { id: { in: rows.map((r) => r.supplierPoLineId) } },
          select: { id: true, position: true, description: true },
        },
      },
    })
    if (!po.contact?.email) continue
    const pos = (id: string) => po.lines.find((l) => l.id === id)
    const what =
      c.kind === 'date_change'
        ? `Please plan ${list(rows.map((r) => `line ${pos(r.supplierPoLineId)?.position}`))} for a later dispatch; we will confirm the new ready date.`
        : `Please ${c.kind === 'cancellation' ? 'cancel' : 'reduce'} ${list(
            rows.map(
              (r) =>
                `line ${pos(r.supplierPoLineId)?.position} (${pos(r.supplierPoLineId)?.description}${c.kind === 'cancellation' ? '' : `, by ${r.cancelQty}`})`
            )
          )} on our PO ${po.number ?? ''}. The other lines stay as ordered.`
    await draftExceptionEmail(
      e.id,
      {
        purpose: `amend:${poId}`,
        mailbox: 'purchase',
        supplierPoId: poId,
        to: [po.contact.email],
        subject: `PO amendment · ${po.number ?? ''}`.trim(),
        body: [`Dear ${po.contact.firstName ?? 'Sir or Madam'},`, what, 'Kind regards,']
          .join('\n\n')
          .replace(/ {2,}/g, ' '),
        kind: 'supplier_po_amendment',
        statesClientAmount: false,
      },
      by.id
    )
    n++
  }
  return n
}

/** The change is applied (the OA revision issued, the emails gone): the exception resolves. */
export async function resolveClientChange(by: By, exceptionId: string): Promise<void> {
  const e = await loadChange(exceptionId)
  if (e.status !== 'decided') throw new SafeError('Choose the charge first.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await tx.orderChange.update({ where: { id: e.changeId }, data: { status: 'applied' } })
    await resolveException(tx, e.id, { kind: 'user', id: by.id })
  }, TX_OPTIONS)
}

export { shortDay }
