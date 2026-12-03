import 'server-only'
import { canTransition, lossGap, LOST_REASON_LABEL, type LostReasonKey } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEvents } from '../../inngest/emit-batch'
import { SafeError } from '../../lib/safe-message'
import { actionRequestEvent } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { stopFollowUps } from '../followup/pause'
import { changeEnquiryStage } from './transition'

/**
 * Closing an enquiry (S22-T05, board 29). Won goes through the PO check (a won enquiry needs the client's PO and
 * becomes an order: createOrderFromPo). Lost, in one transaction: the stage with its reason, the winning price and
 * who won, the quotation Lost, follow-ups stopped, the lessons (a supplier's prices flagged for review, what to do
 * differently); after the commit, a not-chosen note (Draft and ask) to each supplier asked, when chosen.
 */
export type CloseForm = {
  enquiryId: string
  enquiryRef: string
  stage: string
  quotation: {
    id: string
    number: string
    currency: string
    total: number
    landedTotal: number | null
  } | null
  poCheck: {
    id: string
    clientPoNumber: string | null
    poTotal: number
    lines: number
    orderRef: string | null
  } | null
  suppliers: Array<{
    companyId: string
    name: string
    tradeId: string | null
    trade: string | null
  }>
  canSeeMargins: boolean
}

export async function closeForm(
  enquiryRef: string,
  viewer: { canSeeMargins: boolean }
): Promise<CloseForm | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: {
      id: true,
      ref: true,
      stage: true,
      quotations: {
        where: { sentAt: { not: null }, supersededBy: null },
        orderBy: { sentAt: 'desc' },
        take: 1,
        select: {
          id: true,
          number: true,
          currency: true,
          total: true,
          landedTotalAed: true,
          fxRateToAed: true,
        },
      },
      poChecks: {
        where: { status: { not: 'abandoned' } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          clientPoNumber: true,
          extracted: true,
          order: { select: { ref: true } },
        },
      },
    },
  })
  if (!e) return null
  const q = e.quotations[0] ?? null
  const fx = q?.fxRateToAed ? Number(q.fxRateToAed) : q?.currency === 'AED' ? 1 : null
  const selected = await opsDb.lineSelection.findMany({
    where: { isCurrent: true, enquiryLine: { enquiryId: e.id } },
    select: {
      enquiryLine: {
        select: { tradeGroup: { select: { tradeId: true, trade: { select: { name: true } } } } },
      },
      supplierQuoteLine: {
        select: { quote: { select: { supplierId: true, supplier: { select: { name: true } } } } },
      },
    },
    take: 200,
  })
  const seen = new Map<string, CloseForm['suppliers'][number]>()
  for (const s of selected) {
    const c = s.supplierQuoteLine.quote
    if (seen.has(c.supplierId)) continue
    const t = s.enquiryLine.tradeGroup
    seen.set(c.supplierId, {
      companyId: c.supplierId,
      name: c.supplier.name,
      tradeId: t?.tradeId ?? null,
      trade: t?.trade?.name ?? null,
    })
  }
  const po = e.poChecks[0] ?? null
  const poLines =
    ((po?.extracted ?? {}) as { lines?: Array<{ qty: number; rate: number | null }> }).lines ?? []
  return {
    enquiryId: e.id,
    enquiryRef: e.ref,
    stage: e.stage,
    quotation: q
      ? {
          id: q.id,
          number: q.number ?? '',
          currency: q.currency,
          total: Number(q.total),
          landedTotal:
            viewer.canSeeMargins && q.landedTotalAed !== null && fx
              ? Number(q.landedTotalAed) / fx
              : null,
        }
      : null,
    poCheck: po
      ? {
          id: po.id,
          clientPoNumber: po.clientPoNumber,
          poTotal: poLines.reduce((n, l) => n + l.qty * (l.rate ?? 0), 0),
          lines: poLines.length,
          orderRef: po.order?.ref ?? null,
        }
      : null,
    suppliers: [...seen.values()],
    canSeeMargins: viewer.canSeeMargins,
  }
}

export type CloseLostInput = {
  enquiryId: string
  reason: LostReasonKey
  note: string | null
  winningPrice: number | null
  winningCcy: string | null
  lostToName: string | null
  supplierFlags: Array<{
    companyId: string
    tradeId: string | null
    name: string
    trade: string | null
  }>
  lesson: string | null
  notifySuppliers: boolean
}

export async function closeEnquiryLost(
  actor: { id: string; role: string },
  i: CloseLostInput,
  now = new Date()
): Promise<{ stage: 'lost'; gap: string | null }> {
  if (i.reason === 'other' && !(i.note && i.note.trim().length >= 3))
    throw new SafeError('Say why it was lost.')
  const e = await opsDb.enquiry.findUniqueOrThrow({
    where: { id: i.enquiryId },
    select: {
      ref: true,
      stage: true,
      clientId: true,
      quotations: {
        where: { status: { in: ['sent', 'viewed', 'evaluating'] } },
        select: { id: true, total: true, currency: true, landedTotalAed: true, fxRateToAed: true },
      },
    },
  })
  const check = canTransition(e.stage as never, 'lost', { lostReason: i.reason })
  if (!check.ok) throw new SafeError(check.reason)
  const q = e.quotations[0] ?? null
  const fx = q?.fxRateToAed ? Number(q.fxRateToAed) : q?.currency === 'AED' ? 1 : null
  const gap = q
    ? lossGap({
        winning: i.winningPrice,
        ourTotal: Number(q.total),
        landedTotal: q.landedTotalAed !== null && fx ? Number(q.landedTotalAed) / fx : null,
      })
    : null
  const quotesAsked = i.notifySuppliers
    ? await opsDb.supplierQuote.findMany({
        where: {
          enquiryId: i.enquiryId,
          status: { in: ['confirmed', 'needs_review'] },
          recipientId: { not: null },
        },
        select: { id: true },
      })
    : []
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    await changeEnquiryStage(tx, {
      enquiryId: i.enquiryId,
      to: 'lost',
      ctx: { lostReason: i.reason },
      actor: { kind: 'user', id: actor.id },
      note: `Lost · ${LOST_REASON_LABEL[i.reason]}${i.note ? ` · ${i.note.slice(0, 200)}` : ''}`,
      data: {
        lostReason: i.reason,
        lostWinningPrice: i.winningPrice !== null ? new Prisma.Decimal(i.winningPrice) : null,
        lostWinningCcy: i.winningPrice !== null ? (i.winningCcy ?? q?.currency ?? null) : null,
        lostToName: i.lostToName?.trim() || null,
        closedAt: now,
      },
    })
    for (const qq of e.quotations) {
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: actor.id },
          enquiryId: i.enquiryId,
          subjectType: 'quotation',
          subjectId: qq.id,
          changes: [{ field: 'status', before: 'sent', after: 'lost', kind: 'status' }],
          note: `Lost · ${LOST_REASON_LABEL[i.reason]}${gap?.sentence ? ` · ${gap.sentence}` : ''}`,
        },
        (t) =>
          t.quotation.update({
            where: { id: qq.id },
            data: { status: 'lost', lostAt: now, nextTouchAt: null },
          })
      )
      await stopFollowUps(tx, qq.id, `Lost · ${LOST_REASON_LABEL[i.reason]}`)
    }
    for (const f of i.supplierFlags)
      await tx.lesson.create({
        data: {
          scope: 'supplier',
          companyId: f.companyId,
          tradeId: f.tradeId,
          text: `${f.name}'s ${f.trade ?? ''} prices flagged for review after ${e.ref} was lost on ${LOST_REASON_LABEL[i.reason].toLowerCase()}`.replace(
            /\s+/g,
            ' '
          ),
          effect: { priceReview: true } as Prisma.InputJsonValue,
          sourceType: 'enquiry',
          sourceId: i.enquiryId,
          savedById: actor.id,
        },
      })
    if (i.lesson?.trim())
      await tx.lesson.create({
        data: {
          scope: e.clientId ? 'client' : 'general',
          companyId: e.clientId,
          text: i.lesson.trim().slice(0, 1000),
          sourceType: 'enquiry',
          sourceId: i.enquiryId,
          savedById: actor.id,
        },
      })
  })
  if (quotesAsked.length)
    await emitEvents(
      quotesAsked.map((x) => {
        const ev = actionRequestEvent({
          actionKey: 'supplier_not_chosen_notice',
          subjectType: 'supplier_quote',
          subjectId: x.id,
          enquiryId: i.enquiryId,
          trigger: 'enquiry.lost',
          origin: 'live',
          sourceVersion: `lost:${e.ref}`,
        })
        return { name: ev.name, id: ev.id, data: JSON.parse(JSON.stringify(ev.data)) }
      })
    ).catch((err) => console.error('[close] not-chosen notes were not requested', err))
  return { stage: 'lost', gap: gap?.sentence ?? null }
}
