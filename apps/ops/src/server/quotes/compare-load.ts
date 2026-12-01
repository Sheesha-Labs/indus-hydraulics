import 'server-only'
import { createHash } from 'node:crypto'
import {
  buildCompareMatrix,
  scenarios,
  type CellWord,
  type CompareMatrix,
  type CompareQuote,
  type Scenario,
} from '@indus/ops-core'
import { opsDb, type $Enums } from '@indus/ops-db'
import { getSetting } from '../settings/get'

/**
 * Everything Compare needs for one enquiry in one statement (S16-T02, ADR-04): live lines, confirmed quotes with
 * their mapped lines and current landed rows, current selections, and the RFQ recipients that explain an empty
 * cell. The matrix and scenarios are computed in ops-core. Used by the page's data mapper and by the selection
 * service (applying a scenario), so both see the same picks.
 */
const ISO = (d: Date) => d.toISOString().slice(0, 10)
const WAITING: $Enums.RecipientStatus[] = ['sent', 'opened', 'auto_reply', 'replied_question']

export async function loadCompare(ref: string, now = new Date()) {
  const [e, staleness] = await Promise.all([
    opsDb.enquiry.findUnique({
      where: { ref },
      select: {
        id: true,
        ref: true,
        stage: true,
        requiredBy: true,
        deliveryPoint: true,
        client: { select: { clientProfile: { select: { quotingCurrency: true } } } },
        lines: {
          where: { status: { not: 'cancelled' }, cancelledAt: null },
          orderBy: { no: 'asc' },
          select: {
            id: true,
            no: true,
            description: true,
            qty: true,
            uom: true,
            status: true,
            notQuotedReason: true,
            marketAcceptedAt: true,
            tradeGroup: { select: { tradeId: true } },
            selections: {
              where: { isCurrent: true },
              select: {
                id: true,
                supplierQuoteLineId: true,
                selectedBy: true,
                scenario: true,
                reason: true,
                userId: true,
                sourceSupersededAt: true,
                supplierQuoteLine: { select: { quote: { select: { supplierId: true } } } },
              },
            },
          },
        },
        supplierQuotes: {
          where: { status: { in: ['confirmed', 'superseded'] } },
          select: {
            id: true,
            status: true,
            supplierId: true,
            currency: true,
            incoterm: true,
            incotermPlace: true,
            validUntil: true,
            quoteDate: true,
            receivedAt: true,
            fxRateToAed: true,
            fxLockedAt: true,
            fxRateDate: true,
            priceAskOutcome: true,
            supersedesId: true,
            supplier: {
              select: { id: true, name: true, supplierProfile: { select: { blockedAt: true } } },
            },
            lines: {
              where: { enquiryLineId: { not: null } },
              select: {
                id: true,
                enquiryLineId: true,
                unitPrice: true,
                leadTimeDays: true,
                kind: true,
                isAlternativeMake: true,
                landedCosts: {
                  where: { isCurrent: true },
                  select: {
                    id: true,
                    landedUnitAed: true,
                    landedUnitQuote: true,
                    warnings: true,
                    components: {
                      where: { lessonId: { not: null } },
                      select: { id: true },
                      take: 1,
                    },
                  },
                },
              },
            },
          },
        },
        rfqs: {
          where: { status: { not: 'withdrawn' } },
          select: {
            replyBy: true,
            lines: { where: { droppedAt: null }, select: { lineId: true } },
            recipients: {
              select: {
                supplierId: true,
                status: true,
                replyBy: true,
                sentAt: true,
                repliedAt: true,
                supplier: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    getSetting('compare.staleness'),
  ])
  if (!e) return null
  // Board 152: lessons on a supplier in the matrix (any of its lines, or one trade) and on a line's trade.
  const supplierIdsAll = [
    ...new Set([
      ...e.supplierQuotes.map((q) => q.supplierId),
      ...e.rfqs.flatMap((r) => r.recipients.map((x) => x.supplierId)),
    ]),
  ]
  const tradeIds = [
    ...new Set(e.lines.map((l) => l.tradeGroup?.tradeId).filter((t): t is string => !!t)),
  ]
  const lessons = await opsDb.lesson.findMany({
    where: {
      active: true,
      OR: [
        { scope: 'supplier', companyId: { in: supplierIdsAll } },
        ...(tradeIds.length ? [{ scope: 'trade' as const, tradeId: { in: tradeIds } }] : []),
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      scope: true,
      text: true,
      companyId: true,
      tradeId: true,
      createdAt: true,
      savedById: true,
      company: { select: { name: true } },
      trade: { select: { name: true } },
    },
  })
  // The cell chip: a lesson on that supplier, for any trade or this line's trade (board 152 "Cell chip").
  const lessonFor = (supplierId: string, tradeId: string | null | undefined) =>
    lessons.filter(
      (l) =>
        l.scope === 'supplier' &&
        l.companyId === supplierId &&
        (!l.tradeId || l.tradeId === tradeId)
    )
  const today = ISO(now)
  const deadline = e.requiredBy ? ISO(e.requiredBy) : null
  const live = e.supplierQuotes.filter((q) => q.status === 'confirmed')
  const staleBefore = new Date(now.getTime() - staleness.staleQuoteDays * 86_400_000)

  // Suppliers: anyone asked on a live RFQ, then anyone who quoted; in that order.
  const supplierOrder = new Map<string, { id: string; name: string; currency: string | null }>()
  for (const r of e.rfqs)
    for (const x of r.recipients)
      if (
        !['draft', 'awaiting_approval', 'withdrawn'].includes(x.status) &&
        !supplierOrder.has(x.supplierId)
      )
        supplierOrder.set(x.supplierId, { id: x.supplierId, name: x.supplier.name, currency: null })
  for (const q of live)
    if (!supplierOrder.has(q.supplierId))
      supplierOrder.set(q.supplierId, { id: q.supplierId, name: q.supplier.name, currency: null })
  for (const q of live) {
    const s = supplierOrder.get(q.supplierId)
    if (s && !s.currency) s.currency = q.currency
  }

  const quotes: CompareQuote[] = live.flatMap((q) =>
    q.lines
      .filter((l) => l.unitPrice)
      .map((l) => {
        const lc = l.landedCosts[0]
        return {
          quoteLineId: l.id,
          quoteId: q.id,
          enquiryLineId: l.enquiryLineId!,
          supplierId: q.supplierId,
          landedUnitAed: lc ? lc.landedUnitAed.toFixed(2) : null,
          landedUnitQuote: lc?.landedUnitQuote ? lc.landedUnitQuote.toFixed(2) : null,
          supplierUnitPrice: l.unitPrice!.toString(),
          currency: q.currency,
          incoterm: q.incoterm,
          incotermPlace: q.incotermPlace,
          leadWeeks: l.leadTimeDays != null ? Math.ceil(l.leadTimeDays / 7) : null,
          kind: l.kind,
          isAlternativeMake: l.isAlternativeMake,
          validUntil: q.validUntil ? ISO(q.validUntil) : null,
          stale:
            (q.validUntil != null && ISO(q.validUntil) < today) ||
            (q.quoteDate ?? q.receivedAt) < staleBefore,
          supplierRevised: !!q.supersedesId,
          lesson:
            !!lc?.components.length ||
            lessonFor(
              q.supplierId,
              e.lines.find((x) => x.id === l.enquiryLineId)?.tradeGroup?.tradeId
            ).length > 0,
          blocked: !!q.supplier.supplierProfile?.blockedAt,
          askedNoChange: q.priceAskOutcome === 'no_change',
        }
      })
  )

  // Why a supplier asked for a line has no quote for it.
  const words: { enquiryLineId: string; supplierId: string; word: CellWord }[] = []
  for (const r of e.rfqs)
    for (const x of r.recipients)
      for (const l of r.lines) {
        const word: CellWord | null =
          x.status === 'regretted'
            ? 'regretted'
            : x.status === 'no_reply'
              ? 'no_reply'
              : WAITING.includes(x.status)
                ? (x.replyBy ?? r.replyBy) && ISO((x.replyBy ?? r.replyBy)!) < today
                  ? 'no_reply'
                  : 'awaiting'
                : x.status === 'quoted' || x.status === 'partial_quote'
                  ? 'none'
                  : null
        if (word) words.push({ enquiryLineId: l.lineId, supplierId: x.supplierId, word })
      }

  const matrix: CompareMatrix = buildCompareMatrix({
    lines: e.lines.map((l) => ({
      id: l.id,
      no: l.no,
      description: l.description,
      qty: l.qty.toString(),
      status: l.status,
    })),
    suppliers: [...supplierOrder.values()],
    quotes,
    words,
    deadline,
    today,
  })
  const scen: Scenario[] = scenarios(matrix)
  const current = new Map(
    e.lines.flatMap((l) => {
      const s = l.selections[0]
      return s
        ? [
            [
              l.id,
              {
                selectionId: s.id,
                quoteLineId: s.supplierQuoteLineId,
                supplierId: s.supplierQuoteLine.quote.supplierId,
                by: s.selectedBy,
                scenario: s.scenario,
                reason: s.reason,
                superseded: !!s.sourceSupersededAt,
              },
            ] as const,
          ]
        : []
    })
  )
  return { e, today, deadline, live, matrix, scenarios: scen, current, staleness, lessons }
}

export type CompareLoad = NonNullable<Awaited<ReturnType<typeof loadCompare>>>

/** A short stable version of a set of strings (#18's source version: the landed figures or rows behind it). */
export function versionOf(parts: readonly string[]): string {
  return createHash('sha256')
    .update([...parts].sort().join('|'))
    .digest('hex')
    .slice(0, 16)
}
