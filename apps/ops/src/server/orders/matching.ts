import 'server-only'
import {
  matchLine,
  matchTerms,
  paymentGate,
  type ChainIssue,
  type CellTone,
  type GateState,
  type IssueStatus,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEventOrThrow } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { changeSupplierPoStatus } from './supplier-pos'

/**
 * Board 71 · supplier order matching (S24-T05). A person records what the supplier's acknowledgement (or proforma)
 * says, line by line with its terms and charges; the chain is matched against our PO cell by cell; each difference
 * is an order_match_issue the Owner accepts, or puts in query with the supplier or the client. The balance goes to
 * Supplier payments (S27) only when the gate is open.
 *
 * (decision) The model extraction of acknowledgements (capture_supplier_ack_proforma) is not built in this sprint: the
 * values are entered from the document, and the same matching runs on them.
 */
export const GATE_OPENED = 'ops/supplier.payment.gate.opened' as const

export interface AckEntry {
  poId: string
  kind: 'acknowledgement' | 'proforma'
  ref: string
  date: string | null
  incoterm: string | null
  charges: Record<string, number>
  lines: Array<{
    position: number
    description: string | null
    qty: number | null
    unitPrice: number | null
    readyDate: string | null
  }>
}

const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)

/** Record the supplier's document and match it. */
export async function recordSupplierAck(by: { id: string }, e: AckEntry): Promise<GateState> {
  const po = await opsDb.supplierPo.findUnique({
    where: { id: e.poId },
    select: {
      status: true,
      orderId: true,
      order: { select: { enquiryId: true } },
      lines: { select: { id: true, position: true } },
    },
  })
  if (!po) throw new SafeError('That PO was not found.')
  if (!['sent', 'acknowledged', 'in_production'].includes(po.status))
    throw new SafeError('Only a PO that has been sent is matched against the supplier’s documents.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const doc = await tx.document.create({
      data: {
        kind: e.kind === 'proforma' ? 'supplier_proforma' : 'supplier_acknowledgement',
        direction: 'received',
        number: e.ref.trim().slice(0, 120),
        revision: 1,
        status: 'received',
        subjectType: 'supplier_po',
        subjectId: e.poId,
        orderId: po.orderId,
        enquiryId: po.order.enquiryId,
        currentVersion: 0,
        extractedFields: {
          incoterm: e.incoterm,
          charges: e.charges,
          date: e.date,
          enteredById: by.id,
        } as Prisma.InputJsonValue,
      },
      select: { id: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: po.order.enquiryId,
        subjectType: 'supplier_po',
        subjectId: e.poId,
        changes: [{ field: e.kind, before: null, after: e.ref, kind: 'documents' }],
        note: `Supplier ${e.kind} ${e.ref} recorded`,
      },
      async (t) => {
        for (const l of e.lines) {
          const row = po.lines.find((x) => x.position === l.position)
          if (!row) continue
          await t.supplierPoLine.update({
            where: { id: row.id },
            data: {
              ackQty: l.qty === null ? null : new Prisma.Decimal(l.qty),
              ackUnitPrice: l.unitPrice === null ? null : new Prisma.Decimal(l.unitPrice),
              ackDescription: l.description,
              ...(l.readyDate ? { readyDate: new Date(`${l.readyDate}T00:00:00Z`) } : {}),
            },
          })
        }
        await t.supplierPo.update({
          where: { id: e.poId },
          data:
            e.kind === 'proforma'
              ? { proformaDocumentId: doc.id }
              : { ackDocumentId: doc.id, acknowledgedAt: new Date() },
        })
      }
    )
    if (e.kind === 'acknowledgement' && po.status === 'sent')
      await changeSupplierPoStatus(tx, {
        poId: e.poId,
        to: 'acknowledged',
        actor: { kind: 'user', id: by.id, role: 'helper' },
        ctx: { matchedDocument: true },
        note: `Acknowledged · ${e.ref}`,
      })
  }, TX_OPTIONS)
  return matchSupplierChain(e.poId)
}

export interface ChainView {
  poId: string
  number: string | null
  currency: string
  lines: Array<{
    position: number
    po: { description: string; qty: string; unitPrice: string; readyDate: string | null }
    ack: {
      description: string | null
      qty: string | null
      unitPrice: string | null
      readyDate: string | null
    } | null
    tone: CellTone
  }>
  terms: {
    ours: { incoterm: string | null }
    theirs: { incoterm: string | null; charges: Record<string, number> } | null
  }
  issues: Array<{
    id: string
    field: string
    chainCell: string
    expected: string | null
    found: string | null
    amountDelta: string | null
    status: string
    resolution: string | null
  }>
  gate: GateState
  /** S28 (board 200): the supplier's commercial invoice against this PO. */
  supplierInvoice: 'matched' | 'mismatch' | 'awaited'
}

/** Match the PO against the latest acknowledgement and proforma; upsert the issues; return the grid. */
export async function matchSupplierChain(poId: string): Promise<GateState> {
  const v = await computeChain(poId)
  const existing = await opsDb.orderMatchIssue.findMany({
    where: { supplierPoId: poId },
    select: { id: true, chainCell: true, field: true, status: true },
  })
  const found = new Set(v.found.map((i) => `${i.chainCell}|${i.field}`))
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    for (const i of v.found) {
      if (i.tone === 'known_change') continue
      const prior = existing.find((x) => x.chainCell === i.chainCell && x.field === i.field)
      const data = {
        expected: i.expected,
        found: i.found,
        amountDelta: i.amountDelta === null ? null : new Prisma.Decimal(i.amountDelta),
        options: [
          'ask_supplier_to_correct',
          'ask_client_to_accept',
          'accept',
        ] as Prisma.InputJsonValue,
      }
      if (prior) await tx.orderMatchIssue.update({ where: { id: prior.id }, data })
      else
        await tx.orderMatchIssue.create({
          data: {
            supplierPoId: poId,
            field: i.field,
            chainCell: i.chainCell,
            status: 'open',
            ...data,
          },
        })
    }
    // A difference the corrected document no longer shows is resolved.
    for (const x of existing)
      if (!found.has(`${x.chainCell}|${x.field}`) && ['open', 'in_query'].includes(x.status))
        await tx.orderMatchIssue.update({
          where: { id: x.id },
          data: { status: 'resolved', resolution: 'Matched on the corrected document' },
        })
    for (const l of v.lineTones)
      await tx.supplierPoLine.updateMany({
        where: { supplierPoId: poId, position: l.position },
        data: {
          matchStatus:
            l.tone === 'in_balance' || l.tone === 'known_change'
              ? 'in_balance'
              : l.tone === 'missing'
                ? 'pending'
                : 'mismatch',
        },
      })
  }, TX_OPTIONS)
  const gate = await gateFor(poId)
  if (gate.open)
    await emitEventOrThrow({ name: GATE_OPENED, id: `gate:${poId}`, data: { supplierPoId: poId } })
  return gate
}

async function computeChain(poId: string) {
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: poId },
    select: {
      incoterm: true,
      incotermPlace: true,
      readyDateRequested: true,
      ackDocumentId: true,
      proformaDocumentId: true,
      lines: {
        orderBy: { position: 'asc' },
        select: {
          position: true,
          description: true,
          qty: true,
          unitPrice: true,
          readyDate: true,
          ackQty: true,
          ackUnitPrice: true,
          ackDescription: true,
        },
      },
    },
  })
  const docId = po.proformaDocumentId ?? po.ackDocumentId
  const doc = docId
    ? await opsDb.document.findUnique({ where: { id: docId }, select: { extractedFields: true } })
    : null
  const theirs = (doc?.extractedFields ?? null) as {
    incoterm?: string | null
    charges?: Record<string, number>
  } | null
  const found: ChainIssue[] = []
  const lineTones: Array<{ position: number; tone: CellTone; issues: ChainIssue[] }> = []
  for (const l of po.lines) {
    const acked = docId && (l.ackQty !== null || l.ackUnitPrice !== null || l.ackDescription)
    const r = matchLine(
      {
        position: l.position,
        description: l.description,
        qty: Number(l.qty),
        unitPrice: Number(l.unitPrice),
        readyDate: key(po.readyDateRequested),
      },
      acked
        ? {
            position: l.position,
            description: l.ackDescription,
            qty: l.ackQty === null ? null : Number(l.ackQty),
            unitPrice: l.ackUnitPrice === null ? null : Number(l.ackUnitPrice),
            readyDate: key(l.readyDate),
          }
        : null
    )
    lineTones.push({ position: l.position, tone: r.tone, issues: r.issues })
    if (docId) found.push(...r.issues.filter((i) => i.tone !== 'missing'))
  }
  const terms = theirs
    ? matchTerms(
        {
          incoterm: [po.incoterm, po.incotermPlace].filter(Boolean).join(' ') || null,
          charges: {},
        },
        { incoterm: theirs.incoterm ?? null, charges: theirs.charges ?? {} }
      )
    : []
  found.push(...terms)
  return { po, theirs, found, lineTones, terms }
}

async function gateFor(poId: string): Promise<GateState> {
  const v = await computeChain(poId)
  const issues = await opsDb.orderMatchIssue.findMany({
    where: { supplierPoId: poId },
    select: { chainCell: true, status: true },
  })
  const status = new Map(issues.map((i) => [i.chainCell ?? '', i.status as IssueStatus]))
  return paymentGate(
    v.lineTones.map((l) => ({
      position: l.position,
      issues:
        l.tone === 'missing'
          ? [{ chainCell: `line:${l.position}:qty`, tone: 'missing' as const }]
          : l.issues,
    })),
    v.terms.filter((t) => t.field === 'charge' || t.field === 'incoterm'),
    status
  )
}

/** S27-T04: whether the payment gate of a PO is open now (the supplier's documents match it). */
export async function paymentGateOpen(poId: string): Promise<boolean> {
  return (await gateFor(poId)).open
}

export async function chainView(poId: string): Promise<ChainView> {
  const [v, issues, po] = await Promise.all([
    computeChain(poId),
    opsDb.orderMatchIssue.findMany({
      where: { supplierPoId: poId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        field: true,
        chainCell: true,
        expected: true,
        found: true,
        amountDelta: true,
        status: true,
        resolution: true,
      },
    }),
    opsDb.supplierPo.findUniqueOrThrow({
      where: { id: poId },
      select: { number: true, currency: true, invoices: { select: { status: true } } },
    }),
  ])
  const gate = await gateFor(poId)
  const invoice: ChainView['supplierInvoice'] = po.invoices.some((i) => i.status === 'mismatch')
    ? 'mismatch'
    : po.invoices.some((i) => i.status === 'matched' || i.status === 'accepted')
      ? 'matched'
      : 'awaited'
  const s = (n: Prisma.Decimal | null) => (n === null ? null : n.toDecimalPlaces(2).toString())
  return {
    poId,
    number: po.number,
    currency: po.currency,
    lines: v.po.lines.map((l) => ({
      position: l.position,
      po: {
        description: l.description,
        qty: l.qty.toString(),
        unitPrice: l.unitPrice.toDecimalPlaces(2).toString(),
        readyDate: key(v.po.readyDateRequested),
      },
      ack:
        l.ackQty !== null || l.ackUnitPrice !== null || l.ackDescription
          ? {
              description: l.ackDescription,
              qty: s(l.ackQty),
              unitPrice: s(l.ackUnitPrice),
              readyDate: key(l.readyDate),
            }
          : null,
      tone: v.lineTones.find((t) => t.position === l.position)?.tone ?? 'missing',
    })),
    terms: {
      ours: { incoterm: [v.po.incoterm, v.po.incotermPlace].filter(Boolean).join(' ') || null },
      theirs: v.theirs
        ? { incoterm: v.theirs.incoterm ?? null, charges: v.theirs.charges ?? {} }
        : null,
    },
    issues: issues.map((i) => ({
      id: i.id,
      field: i.field,
      chainCell: i.chainCell ?? '',
      expected: i.expected,
      found: i.found,
      amountDelta: s(i.amountDelta),
      status: i.status,
      resolution: i.resolution,
    })),
    gate,
    supplierInvoice: invoice,
  }
}

/**
 * A difference decided: accept it (the Owner, with a reason), or put it in query with the supplier (purchase@) or
 * the client (sales@). (decision) The query is a task for the person to write in the thread in this sprint; the
 * drafted supplier_query / client_deviation_request emails follow with the capture action.
 */
export async function resolveMatchIssue(
  by: { id: string; role: 'owner' | 'helper' },
  i: {
    issueId: string
    option: 'accept' | 'ask_supplier_to_correct' | 'ask_client_to_accept'
    reason: string | null
  }
): Promise<GateState> {
  const issue = await opsDb.orderMatchIssue.findUnique({
    where: { id: i.issueId },
    select: {
      id: true,
      field: true,
      found: true,
      expected: true,
      status: true,
      supplierPoId: true,
      supplierPo: { select: { number: true, order: { select: { enquiryId: true } } } },
    },
  })
  if (!issue) throw new SafeError('That difference was not found.')
  if (i.option === 'accept' && by.role !== 'owner')
    throw new SafeError('Only the Owner accepts a difference.')
  if (i.option === 'accept' && !i.reason?.trim())
    throw new SafeError('Say why the difference is accepted.')
  const to = i.option === 'accept' ? 'accepted' : 'in_query'
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: issue.supplierPo.order.enquiryId,
        subjectType: 'supplier_po',
        subjectId: issue.supplierPoId,
        changes: [
          { field: `match.${issue.field}`, before: issue.status, after: to, kind: 'decision' },
        ],
        note: i.reason ?? null,
      },
      (t) =>
        t.orderMatchIssue.update({
          where: { id: issue.id },
          data: {
            status: to,
            resolution: i.reason ?? i.option.replace(/_/g, ' '),
            decidedById: by.id,
            decidedAt: new Date(),
          },
        })
    )
    if (i.option !== 'accept')
      await tx.task.create({
        data: {
          title:
            i.option === 'ask_supplier_to_correct'
              ? `Ask the supplier to correct ${issue.supplierPo.number ?? 'the PO'}: ${issue.field.replace('_', ' ')} (${issue.found ?? '—'})`
              : `Ask the client to accept ${issue.found ?? 'the change'} on ${issue.field.replace('_', ' ')}`,
          kind: 'general',
          source: 'manual',
          dueAt: new Date(),
          assigneeId: by.id,
          enquiryId: issue.supplierPo.order.enquiryId,
          subjectType: 'supplier_po',
          subjectId: issue.supplierPoId,
          createdById: by.id,
        },
      })
  }, TX_OPTIONS)
  const gate = await gateFor(issue.supplierPoId)
  if (gate.open)
    await emitEventOrThrow({
      name: GATE_OPENED,
      id: `gate:${issue.supplierPoId}`,
      data: { supplierPoId: issue.supplierPoId },
    })
  return gate
}
