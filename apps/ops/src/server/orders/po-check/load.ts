import 'server-only'
import {
  cashEffect,
  computeLineDiffs,
  computeTermDiffs,
  orderMargins,
  type PoLineDiff,
  type PoTermDiff,
  type VerifiedPo,
} from '@indus/ops-core'
import { opsDb, type $Enums } from '@indus/ops-db'
import { quotationTerms } from '../../quotation/document'

/**
 * The PO check's computed state (S22-T04, board 69): the quotation and the PO side by side, the line and term
 * differences with their suggested resolutions, the decisions taken so far (po_check_item rows), the margins as
 * quoted / as ordered / worst case and the cash effect. Shared by the page and by createOrderFromPo, so what a person
 * sees is what the transaction checks.
 */

export type PoCheckState = {
  id: string
  status: string
  version: number
  flags: string[]
  enquiryId: string
  enquiryRef: string
  quotationId: string
  quotationNumber: string
  currency: string
  clientPoNumber: string | null
  clientPoDate: string | null
  po: VerifiedPo
  lines: Array<
    PoLineDiff & {
      decision: $Enums.PoCheckDecision | null
      field: $Enums.PoCheckField
      itemLineNo: number | null
    }
  >
  terms: Array<PoTermDiff & { decision: $Enums.PoCheckDecision | null; field: $Enums.PoCheckField }>
  quotedTotal: number
  poTotal: number
  margins: {
    asQuoted: number | null
    asOrdered: number | null
    worstCase: number | null
    maxPenalty: number | null
  }
  cash: string | null
  undecided: string[]
  ownerPending: number
  orderRef: string | null
}

const TERM_FIELD: Record<PoTermDiff['term'], $Enums.PoCheckField> = {
  payment: 'payment_terms',
  delivery: 'delivery_terms',
  late_delivery: 'late_delivery_clause',
  documents: 'documents',
  inspection: 'inspection',
  warranty: 'warranty',
}

export function lineField(d: PoLineDiff): { field: $Enums.PoCheckField; lineNo: number | null } {
  if (d.check === 'added') return { field: 'other', lineNo: -Number(d.key.split(':')[1]) }
  if (d.check === 'rate') return { field: 'line_price', lineNo: d.lineNo }
  return { field: 'line_qty', lineNo: d.lineNo }
}

export async function loadPoCheck(poCheckId: string): Promise<PoCheckState | null> {
  const c = await opsDb.poCheck.findUnique({
    where: { id: poCheckId },
    select: {
      id: true,
      status: true,
      version: true,
      flags: true,
      extracted: true,
      clientPoNumber: true,
      clientPoDate: true,
      enquiryId: true,
      enquiry: { select: { ref: true } },
      order: { select: { ref: true } },
      items: { select: { field: true, lineNo: true, decision: true, note: true } },
      quotation: {
        select: {
          id: true,
          number: true,
          currency: true,
          marginPct: true,
          fxRateToAed: true,
          incoterm: true,
          incotermPlace: true,
          lines: {
            where: { status: { not: 'not_quoted' } },
            orderBy: { position: 'asc' },
            select: {
              lineNo: true,
              description: true,
              clientPartNo: true,
              qty: true,
              rate: true,
              leadWeeks: true,
              costUnitAed: true,
            },
          },
        },
      },
    },
  })
  if (!c?.quotation) return null
  const q = c.quotation
  const po = c.extracted as unknown as VerifiedPo
  const terms = await quotationTerms(q.id).catch(() => ({
    terms: [] as Array<{ category: string; text: string }>,
  }))
  const byCat = (cat: string) => terms.terms.find((t) => t.category === cat)?.text ?? null
  const qLines = q.lines.map((l) => ({
    lineNo: l.lineNo,
    description: l.description,
    clientPartNo: l.clientPartNo,
    qty: Number(l.qty),
    rate: l.rate !== null ? Number(l.rate) : null,
  }))
  const lineDiffs = computeLineDiffs(qLines, po.lines ?? [])
  const leadWeeks =
    Math.max(0, ...q.lines.map((l) => (l.leadWeeks !== null ? Number(l.leadWeeks) : 0))) || null
  const termDiffs = computeTermDiffs(
    {
      payment: byCat('payment'),
      incoterm: [q.incoterm, q.incotermPlace].filter(Boolean).join(' ') || null,
      deliveryDate: null,
      leadWeeks,
      documents: byCat('documents'),
      inspection: byCat('inspection'),
      warranty: byCat('warranty'),
      latePenalty: null,
    },
    {
      payment: po.terms?.payment ?? null,
      incoterm: po.terms?.incoterm ?? null,
      deliveryDate: po.terms?.deliveryDate ?? null,
      leadWeeks: null,
      documents: po.terms?.documents ?? null,
      inspection: po.terms?.inspection ?? null,
      warranty: po.terms?.warranty ?? null,
      latePenalty: po.terms?.latePenalty ?? null,
    },
    c.clientPoDate?.toISOString().slice(0, 10) ?? po.poDate ?? null
  )
  const decided = (field: $Enums.PoCheckField, lineNo: number | null) =>
    c.items.find((i) => i.field === field && (i.lineNo ?? null) === lineNo) ?? null
  const lines = lineDiffs.map((d) => {
    const f = lineField(d)
    return {
      ...d,
      field: f.field,
      itemLineNo: f.lineNo,
      decision: decided(f.field, f.lineNo)?.decision ?? null,
    }
  })
  const termRows = termDiffs.map((d) => ({
    ...d,
    field: TERM_FIELD[d.term],
    decision: decided(TERM_FIELD[d.term], null)?.decision ?? null,
  }))
  const fx = q.fxRateToAed ? Number(q.fxRateToAed) : q.currency === 'AED' ? 1 : null
  const landedUnit = (lineNo: number | null) => {
    const l = q.lines.find((x) => x.lineNo === lineNo)
    return l?.costUnitAed != null && fx ? Number(l.costUnitAed) / fx : null
  }
  const ordered = lines.filter((l) => l.check !== 'not_ordered' && l.check !== 'added')
  const m = orderMargins({
    asQuotedPct: q.marginPct !== null ? Number(q.marginPct) : null,
    lines: ordered.map((l) => ({
      qty: l.poQty ?? 0,
      rate: l.poRate ?? l.quotedRate,
      landedUnit: landedUnit(l.lineNo),
    })),
    penaltyCapPct: po.terms?.latePenalty?.capPct ?? null,
  })
  const quotedTotal = qLines.reduce((n, l) => n + l.qty * (l.rate ?? 0), 0)
  const poTotal = (po.lines ?? []).reduce((n, l) => n + l.qty * (l.rate ?? 0), 0)
  const days = (s: string | null) => (s ? Number(/(\d{1,3})\s*days?/i.exec(s)?.[1] ?? NaN) : NaN)
  const adv = Number(/(\d{1,3})\s*%\s*advance/i.exec(po.terms?.payment ?? '')?.[1] ?? 0)
  const ourDays = days(byCat('payment'))
  const theirDays = days(po.terms?.payment ?? null)
  const cash =
    Number.isNaN(ourDays) || Number.isNaN(theirDays)
      ? null
      : (cashEffect({
          oursDays: ourDays,
          theirsDays: theirDays,
          advancePct: adv,
          orderValue: poTotal || quotedTotal,
          currency: q.currency,
        })?.text ?? null)
  const needs = [...lines.filter((l) => l.check !== 'match'), ...termRows.filter((t) => !t.match)]
  const undecided = needs
    .filter((d) => !d.decision || d.decision === 'pending' || d.decision === 'ask_client')
    .map((d) => d.key)
  return {
    id: c.id,
    status: c.status,
    version: c.version,
    flags: c.flags,
    enquiryId: c.enquiryId,
    enquiryRef: c.enquiry.ref,
    quotationId: q.id,
    quotationNumber: q.number ?? '',
    currency: q.currency,
    clientPoNumber: c.clientPoNumber,
    clientPoDate: c.clientPoDate?.toISOString().slice(0, 10) ?? null,
    po,
    lines,
    terms: termRows,
    quotedTotal,
    poTotal,
    margins: {
      asQuoted: m.asQuoted,
      asOrdered: m.asOrdered,
      worstCase: m.worstCase,
      maxPenalty: m.maxPenalty,
    },
    cash,
    undecided,
    ownerPending: needs.filter((d) => d.decision === 'owner_decision').length,
    orderRef: c.order?.ref ?? null,
  }
}
