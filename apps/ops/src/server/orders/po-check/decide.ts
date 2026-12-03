import 'server-only'
import { draftSupplierPos } from '../supplier-po-flow'
import { canTransitionLine } from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { changeEnquiryStage, changeLineStatus } from '../../enquiry/transition'
import { stopFollowUps } from '../../followup/pause'
import { raiseNotification } from '../../notify/raise'
import { actionRequestEvent } from '../../assistant/request'
import { emitEvents } from '../../../inngest/emit-batch'
import { lineField, loadPoCheck, type PoCheckState } from './load'
import { resolveByKey } from '../../notify/resolve'
import { notifyKey } from '../../notify/resolvers'

/**
 * Deciding the PO check's differences and creating the order (S22-T04, board 69).
 *
 *   decidePoDifference   one decision per difference (accept, ask the client, owner decision, ours applies),
 *                        upserted as a po_check_item; an owner decision tells the Owner, who decides it on the same
 *                        screen (a Helper cannot accept it).
 *   createOrderFromPo    one transaction: refused while a difference waits (an owner decision may still be pending:
 *                        the order is created and its acknowledgement waits), refused above the value guardrail for
 *                        a Helper; quotation Won, enquiry Won, Order SO-<enq4> with the ordered lines, the PO filed
 *                        on it, lines not ordered cancelled ("Not ordered"), follow-ups stopped. After commit:
 *                        ops/order.created for S24 and a not-chosen note (Draft and ask) per supplier not selected.
 */
export const GUARDRAIL_AED = 200_000

type Actor = { id: string; role: string; name?: string | null }

export async function decidePoDifference(
  actor: Actor,
  i: {
    poCheckId: string
    key: string
    decision: 'accept' | 'ask_client' | 'owner_decision' | 'ours_applies' | 'reject'
    note?: string | null
  }
): Promise<{ decision: string }> {
  const state = await loadPoCheck(i.poCheckId)
  if (!state) throw new SafeError('That PO check no longer exists.')
  if (state.status === 'order_created') throw new SafeError('The order is already created.')
  const line = state.lines.find((l) => l.key === i.key)
  const term = state.terms.find((t) => t.key === i.key)
  if (!line && !term) throw new SafeError('That difference is not on this PO check.')
  const current = line?.decision ?? term?.decision ?? null
  if (current === 'owner_decision' && actor.role !== 'owner' && i.decision !== 'owner_decision')
    throw new SafeError('This difference waits for the Owner’s decision.')
  if (current === 'owner_decision' && i.decision === 'owner_decision')
    return { decision: 'owner_decision' }
  const field: $Enums.PoCheckField = line ? lineField(line).field : term!.field
  const lineNo = line ? lineField(line).lineNo : null
  const quotationValue = line
    ? `${line.quotedQty ?? '—'} @ ${line.quotedRate ?? '—'}`
    : (term!.ours ?? null)
  const poValue = line ? `${line.poQty ?? '—'} @ ${line.poRate ?? '—'}` : (term!.theirs ?? null)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const existing = await tx.poCheckItem.findFirst({
      where: { poCheckId: i.poCheckId, field, lineNo },
      select: { id: true, decision: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: actor.id },
        enquiryId: state.enquiryId,
        subjectType: 'enquiry',
        subjectId: state.enquiryId,
        changes: [
          {
            field: `poCheck.${i.key}`,
            before: existing?.decision ?? null,
            after: i.decision,
            kind: 'decision',
          },
        ],
        note: `PO check · ${i.key.replace(':', ' ')}: ${i.decision.replace('_', ' ')}`,
      },
      async (t) => {
        const data = {
          decision: i.decision as $Enums.PoCheckDecision,
          note: i.note ?? null,
          decidedById: i.decision === 'owner_decision' ? null : actor.id,
          decidedAt: i.decision === 'owner_decision' ? null : new Date(),
        }
        if (existing) await t.poCheckItem.update({ where: { id: existing.id }, data })
        else
          await t.poCheckItem.create({
            data: { poCheckId: i.poCheckId, field, lineNo, quotationValue, poValue, ...data },
          })
        await t.poCheck.update({ where: { id: i.poCheckId }, data: { version: { increment: 1 } } })
      }
    )
  })
  if (i.decision === 'owner_decision')
    await raiseNotification({
      event: 'other',
      severity: 'warning',
      title: `A PO difference needs your decision · ${state.enquiryRef}`,
      body: `${(term?.term ?? 'line').replace('_', ' ')} on ${state.clientPoNumber ?? 'the PO'}: ${(poValue ?? '').slice(0, 160)}`,
      dedupeKey: `po-owner:${i.poCheckId}:${i.key}`,
      actionUrl: `/enquiries/${state.enquiryRef}/quotation?po=${i.poCheckId}`,
    })
  return { decision: i.decision }
}

/** "SO-" and the 4-digit part of the ENQ ref (C11). */
export function orderRefFor(enquiryRef: string): string {
  const m = /^ENQ-\d{4}-(\d{4,})$/.exec(enquiryRef)
  if (!m) throw new SafeError(`The order number cannot be formed from ${enquiryRef}.`)
  return `SO-${m[1]}`
}

export async function createOrderFromPo(
  actor: Actor,
  poCheckId: string,
  now = new Date()
): Promise<{ orderRef: string; created: boolean }> {
  const s = await loadPoCheck(poCheckId)
  if (!s) throw new SafeError('That PO check no longer exists.')
  if (s.orderRef) return { orderRef: s.orderRef, created: false }
  if (s.undecided.length)
    throw new SafeError(`Decide every difference first (${s.undecided.length} waiting).`)
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: s.quotationId },
    select: {
      status: true,
      clientId: true,
      fxRateToAed: true,
      incoterm: true,
      incotermPlace: true,
      vatTreatment: true,
      enquiry: { select: { contactId: true, stage: true, clientId: true } },
      lines: {
        select: { id: true, lineNo: true, enquiryLineId: true, uom: true, clientPartNo: true },
      },
    },
  })
  const fx = q.fxRateToAed ? Number(q.fxRateToAed) : s.currency === 'AED' ? 1 : 0
  const ordered = s.lines.filter((l) => l.check !== 'not_ordered' && l.check !== 'added')
  const value = ordered.reduce((n, l) => n + (l.poQty ?? 0) * (l.poRate ?? l.quotedRate ?? 0), 0)
  if (fx && value * fx > GUARDRAIL_AED && actor.role !== 'owner')
    throw new SafeError(
      `Orders above AED ${GUARDRAIL_AED.toLocaleString('en-US')} are created by the Owner.`
    )
  // A quotation carries its client; an older one may not, and the enquiry's client is the same company.
  const clientId = q.clientId ?? q.enquiry.clientId
  if (!clientId) throw new SafeError('The enquiry has no client.')
  const ref = orderRefFor(s.enquiryRef)
  const advance = Number(/(\d{1,3})\s*%\s*advance/i.exec(s.po.terms?.payment ?? '')?.[1] ?? 0)
  // Suppliers with a captured quote and nothing selected: each gets a not-chosen note (Draft and ask).
  const suppliersNotChosen = await opsDb.supplierQuote.findMany({
    where: {
      enquiryId: s.enquiryId,
      status: { in: ['confirmed', 'needs_review'] },
      recipientId: { not: null },
      lines: { none: { selections: { some: { isCurrent: true } } } },
    },
    select: { id: true },
  })

  const created = await opsDb.$transaction(
    async (tx) => {
      await setActor(tx, { kind: 'user', id: actor.id })
      const lock = await tx.$queryRaw<Array<{ status: string; orderId: string | null }>>`
      SELECT status, "orderId"::text AS "orderId" FROM ops.po_check WHERE id = ${poCheckId}::uuid FOR UPDATE`
      if (lock[0]?.orderId) {
        const o = await tx.order.findUniqueOrThrow({
          where: { id: lock[0].orderId },
          select: { ref: true },
        })
        return { orderRef: o.ref, created: false, orderId: lock[0].orderId }
      }
      if (await tx.order.findUnique({ where: { ref }, select: { id: true } }))
        throw new SafeError(
          `${ref} already exists. The order number comes from the enquiry; check for a duplicate order.`
        )
      const order = await tx.order.create({
        data: {
          ref,
          enquiryId: s.enquiryId,
          quotationId: s.quotationId,
          clientId,
          contactId: q.enquiry.contactId,
          clientPoNumber: s.clientPoNumber ?? 'Not stated',
          clientPoDate: s.clientPoDate ? new Date(`${s.clientPoDate}T00:00:00Z`) : null,
          clientPoDocumentId: (
            await tx.poCheck.findUniqueOrThrow({
              where: { id: poCheckId },
              select: { clientPoDocumentId: true },
            })
          ).clientPoDocumentId,
          poCheckDoneAt: now,
          currency: s.currency,
          incoterm:
            s.po.terms?.incoterm ??
            ([q.incoterm, q.incotermPlace].filter(Boolean).join(' ') || null),
          deliveryPoint: q.incotermPlace,
          requiredDeliveryDate: s.po.terms?.deliveryDate
            ? new Date(`${s.po.terms.deliveryDate}T00:00:00Z`)
            : null,
          paymentTermsText: s.po.terms?.payment ?? null,
          orderValue: new Prisma.Decimal(value.toFixed(4)),
          total: new Prisma.Decimal(value.toFixed(4)),
          advancePct: advance ? new Prisma.Decimal(advance) : null,
          advanceAmount: advance ? new Prisma.Decimal(((value * advance) / 100).toFixed(4)) : null,
          estimateAed: {
            marginPct: s.margins.asOrdered,
            marginAsQuotedPct: s.margins.asQuoted,
            marginWorstPct: s.margins.worstCase,
            orderValueAed: fx ? Math.round(value * fx * 100) / 100 : null,
            ownerDecisionPending: s.ownerPending > 0,
          } as Prisma.InputJsonValue,
          lines: {
            create: ordered.map((l) => {
              const ql = q.lines.find((x) => x.lineNo === l.lineNo)
              const qty = l.poQty ?? l.quotedQty ?? 0
              const rate = l.poRate ?? l.quotedRate ?? 0
              return {
                lineNo: l.lineNo!,
                quotationLineId: ql?.id ?? null,
                enquiryLineId: ql?.enquiryLineId ?? null,
                clientPartNo: ql?.clientPartNo ?? null,
                description: l.description,
                qty: new Prisma.Decimal(qty),
                uom: ql?.uom ?? 'EA',
                rate: new Prisma.Decimal(rate),
                amount: new Prisma.Decimal((qty * rate).toFixed(4)),
              }
            }),
          },
        },
        select: { id: true },
      })
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: actor.id },
          enquiryId: s.enquiryId,
          subjectType: 'quotation',
          subjectId: s.quotationId,
          changes: [{ field: 'status', before: q.status, after: 'won', kind: 'status' }],
          note: `${s.quotationNumber} won · ${ref} created from ${s.clientPoNumber ?? 'the PO'}`,
        },
        async (t) => {
          await t.quotation.update({
            where: { id: s.quotationId },
            data: { status: 'won', wonAt: now, nextTouchAt: null },
          })
          await t.poCheck.update({
            where: { id: poCheckId },
            data: {
              status: 'order_created',
              orderId: order.id,
              marginAsQuotedPct: s.margins.asQuoted,
              marginAsOrderedPct: s.margins.asOrdered,
              marginWorstPct: s.margins.worstCase,
              ...(s.cash ? { cashEffect: { text: s.cash } } : {}),
            },
          })
          await t.poCheckItem.updateMany({ where: { poCheckId }, data: { orderId: order.id } })
          await resolveByKey(notifyKey('po_received', poCheckId), undefined, t, now)
          await resolveByKey(notifyKey('fx_moved', s.quotationId), undefined, t, now)
          await resolveByKey(notifyKey('quotation_viewed', s.quotationId), undefined, t, now)
          const doc = await t.poCheck.findUniqueOrThrow({
            where: { id: poCheckId },
            select: { clientPoDocumentId: true },
          })
          if (doc.clientPoDocumentId)
            await t.document.update({
              where: { id: doc.clientPoDocumentId },
              data: { orderId: order.id },
            })
        }
      )
      if (!['won'].includes(q.enquiry.stage))
        await changeEnquiryStage(tx, {
          enquiryId: s.enquiryId,
          to: 'won',
          ctx: { hasSentQuotation: true, orderCreated: true },
          actor: { kind: 'user', id: actor.id },
          note: `Won · ${ref}`,
        })
      // Quoted lines the client did not order are cancelled with the reason.
      for (const l of s.lines.filter((x) => x.check === 'not_ordered')) {
        const ql = q.lines.find((x) => x.lineNo === l.lineNo)
        if (!ql?.enquiryLineId) continue
        const el = await tx.enquiryLine.findUnique({
          where: { id: ql.enquiryLineId },
          select: { status: true },
        })
        if (el && canTransitionLine(el.status, 'cancelled', {}).ok)
          await changeLineStatus(tx, {
            lineId: ql.enquiryLineId,
            to: 'cancelled',
            actor: { kind: 'user', id: actor.id },
            note: 'Not ordered',
            data: { statusReason: 'Not ordered' },
          })
      }
      await stopFollowUps(tx, s.quotationId, `Won · ${ref}`)
      return { orderRef: ref, created: true, orderId: order.id }
    },
    { timeout: 30_000 }
  )

  if (created.created) {
    const notices = suppliersNotChosen.map((x) =>
      actionRequestEvent({
        actionKey: 'supplier_not_chosen_notice',
        subjectType: 'supplier_quote',
        subjectId: x.id,
        enquiryId: s.enquiryId,
        trigger: 'order.created',
        origin: 'live',
        sourceVersion: created.orderRef,
      })
    )
    // S24-T02: #26 drafts the order acknowledgement (and the advance proforma) at once.
    const ack = actionRequestEvent({
      actionKey: 'order_ack_proforma',
      subjectType: 'order',
      subjectId: created.orderId,
      enquiryId: s.enquiryId,
      trigger: 'order.created',
      origin: 'live',
      sourceVersion: 'ack:v0',
    })
    await emitEvents([
      { name: ack.name, id: ack.id, data: JSON.parse(JSON.stringify(ack.data)) },
      {
        name: 'ops/order.created',
        id: `order-created:${created.orderId}`,
        data: { orderId: created.orderId },
      },
      ...notices.map((e) => ({ name: e.name, id: e.id, data: JSON.parse(JSON.stringify(e.data)) })),
    ]).catch((e) => console.error('[po-check] events after the order were not sent', e))
  }
  // S24-T04: one draft PO per selected supplier quote, each with its #28 card (the Owner approves each).
  if (created.created)
    await draftSupplierPos(created.orderId).catch((e) =>
      console.error('[po-check] supplier PO drafts were not made', e)
    )
  return { orderRef: created.orderRef, created: created.created }
}

export type { PoCheckState }
