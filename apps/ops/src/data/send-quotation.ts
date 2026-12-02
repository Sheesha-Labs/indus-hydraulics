import 'server-only'
import { formatDecimal, pctLabel, type DocumentData, type Letterhead } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { quotationDocument } from '../server/quotation/document'
import { fileNameFor } from '../server/quotation/send'
import { REVIEW_SELECT, reviewCardOf, type ReviewCard } from './review'

/**
 * Board 106 · Send client quotation (S17-T05; T4 single approver). What the client will receive — the A4 from the
 * same DocumentData as the PDF, and the cover email in their thread — beside the #20 card. The A4 and the email are
 * built from ClientSafe input only (getSendQuotation). The internal panel ("never sent": landed, sell, gross profit,
 * margin, markup, cash need, sources by supplier count, below-floor lines and who approved them) comes from a
 * SEPARATE reader, getInternalEconomics, which a Helper without "can see margins" never calls; its data cannot reach
 * the client-facing parts because they are built before it and from other columns.
 */
export interface SendQuotationView {
  enquiryRef: string
  clientName: string
  quotationId: string
  card: ReviewCard | null
  doc: { data: DocumentData; letterhead: Letterhead }
  email: {
    subject: string
    from: { name: string; address: string }
    to: string
    cc: string
    body: string
    attachments: { name: string; fileType: 'PDF' | 'XLS' }[]
  } | null
  state: {
    stale: boolean
    unseeded: boolean
    salesDown: boolean
    renderFailed: boolean
    sendFailed: { reason: string } | null
  }
}

export interface InternalEconomicsDTO {
  currency: string
  grossProfit: string
  grossProfitAed: string
  marginPct: string
  markupPct: string
  landedAed: string
  sellAed: string
  cashNeedAed: string | null
  sources: string
  belowFloor: { lineNo: number; marginPct: string; by: string; reason: string }[]
}

export async function getSendQuotation(
  enquiryRef: string,
  user: Pick<OpsUser, 'id' | 'role' | 'canSeeMargins'>,
  now = new Date()
): Promise<SendQuotationView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: { id: true, client: { select: { name: true } } },
  })
  if (!e) return null
  const row = await opsDb.assistantAction.findFirst({
    where: {
      actionKey: 'send_quotation',
      enquiryId: e.id,
      state: { in: ['proposed', 'later', 'queued', 'failed', 'done'] },
    },
    orderBy: { createdAt: 'desc' },
    ...REVIEW_SELECT,
  })
  const quotationId =
    row?.subjectId ??
    (
      await opsDb.quotation.findFirst({
        where: { enquiryId: e.id, status: { notIn: ['cancelled', 'superseded'] } },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      })
    )?.id
  if (!quotationId) return null
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: { number: true, sentOutboundId: true },
  })
  const doc = await quotationDocument(quotationId)
  const card = row ? reviewCardOf(row, user, now) : null
  const outbound = row
    ? await opsDb.outboundEmail.findFirst({
        where: { actionId: row.id, kind: 'quotation' },
        orderBy: { createdAt: 'desc' },
        select: { status: true, failureReason: true, mailbox: { select: { address: true } } },
      })
    : null
  const sales = await opsDb.mailbox.findFirst({
    where: { role: 'client' },
    orderBy: { createdAt: 'asc' },
    select: { address: true, status: true, owner: { select: { name: true } } },
  })
  const fileName = fileNameFor(q.number ?? doc.numberShown?.replace(' · next free', '') ?? null)
  return {
    enquiryRef,
    clientName: e.client?.name ?? 'Client',
    quotationId,
    card,
    doc: { data: doc.data, letterhead: doc.letterhead },
    email: card?.email
      ? {
          subject: card.email.subject,
          from: { name: sales?.owner?.name ?? 'Sales', address: card.email.mailbox ?? sales?.address ?? '' },
          to: card.email.to.join(', '),
          cc: card.email.cc.join(', '),
          body: card.email.body,
          attachments: [{ name: fileName, fileType: 'PDF' }],
        }
      : null,
    state: {
      stale: !!card?.stale,
      unseeded: !doc.seeded,
      salesDown: sales?.status !== 'live',
      renderFailed: outbound?.status === 'held' && outbound.failureReason === 'render_failed',
      sendFailed:
        outbound?.status === 'failed' ? { reason: outbound.failureReason ?? 'Gmail refused the email' } : null,
    },
  }
}

const money = (v: { toString(): string } | null | undefined, dp = 0) =>
  v === null || v === undefined ? '—' : formatDecimal(v.toString(), dp).digits

/** The Owner's internal view (or a Helper's with "can see margins", read-only). Never passed to client parts. */
export async function getInternalEconomics(
  quotationId: string,
  user: Pick<OpsUser, 'role' | 'canSeeMargins'>
): Promise<InternalEconomicsDTO | null> {
  if (user.role !== 'owner' && !user.canSeeMargins) return null
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      currency: true,
      fxRateToAed: true,
      landedTotalAed: true,
      sellTotalAed: true,
      grossProfitAed: true,
      marginPct: true,
      markupPct: true,
      cashNeedAed: true,
      lines: {
        where: { status: 'priced' },
        orderBy: { position: 'asc' },
        select: {
          lineNo: true,
          marginPct: true,
          floorException: true,
          floorReason: true,
          floorApprovedById: true,
          sourceQuoteLine: { select: { quote: { select: { supplier: { select: { name: true } } } } } },
        },
      },
    },
  })
  const users = await opsDb.user.findMany({ select: { id: true, initials: true } })
  const bySupplier = new Map<string, number>()
  for (const l of q.lines) {
    const n = l.sourceQuoteLine?.quote.supplier.name
    if (n) bySupplier.set(n, (bySupplier.get(n) ?? 0) + 1)
  }
  const rate = q.fxRateToAed && !q.fxRateToAed.isZero() ? q.fxRateToAed : null
  const gp = q.grossProfitAed && rate && q.currency !== 'AED' ? q.grossProfitAed.div(rate) : q.grossProfitAed
  return {
    currency: q.currency,
    grossProfit: `${q.currency} ${money(gp)}`,
    grossProfitAed: `AED ${money(q.grossProfitAed)}`,
    marginPct: q.marginPct ? `${pctLabel(q.marginPct.toString())}%` : '—',
    markupPct: q.markupPct ? `${pctLabel(q.markupPct.toString())}%` : '—',
    landedAed: `AED ${money(q.landedTotalAed)}`,
    sellAed: `AED ${money(q.sellTotalAed)}`,
    cashNeedAed: q.cashNeedAed && !q.cashNeedAed.isZero() ? `AED ${money(q.cashNeedAed)}` : null,
    sources: [...bySupplier.entries()].map(([n, c]) => `${n} ${c}`).join(' · ') || '—',
    belowFloor: q.lines
      .filter((l) => l.floorException)
      .map((l) => ({
        lineNo: l.lineNo,
        marginPct: l.marginPct ? `${pctLabel(l.marginPct.toString())}%` : '—',
        by: users.find((u) => u.id === l.floorApprovedById)?.initials ?? '—',
        reason: l.floorReason ?? '',
      })),
  }
}
