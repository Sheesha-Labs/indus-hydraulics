import 'server-only'
import { partNoNorm, rateTrim, revisionDiff, SUPPLIER_QUOTE_STATUS_WORD } from '@indus/ops-core'
import { opsDb, type $Enums } from '@indus/ops-db'
import { parseEmail } from '../server/intake/parse/email'
import { parseStoredFile } from '../server/intake/parse/index'
import type { SourcePaneData } from './intake-review'

/**
 * Board 142 · Captured quote (S15-T04) and the interim captured-quotes list on the Compare tab (S16 replaces the
 * list with the grid; the quote page stays). A quote, its source drawn as received (PDF from its text layer, sheet
 * cells, email text, image), every header and line value with the span it was read from, the flags and the status.
 */
export interface SpanLocation {
  id: string
  kind: string
  page: number | null
  box: { x: number; y: number; w: number; h: number } | null
  charStart: number | null
  charEnd: number | null
  sheet: string | null
  cell: string | null
  quote: string
}

export interface QuoteTerm {
  key: string
  label: string
  value: string
  spanId: string | null
}

export interface CapturedLineView {
  id: string
  no: number
  line: string
  qty: string
  unit: string
  lead: string
  notes: string
  confidence: 'sure' | 'likely' | 'unsure'
  flagged: boolean
  fields: Record<string, string>
  enquiryLineId: string | null
  kind: $Enums.SupplierQuoteLineKind
}

export interface QuoteFlag {
  tone: 'warn' | 'ok' | 'bad'
  title: string
  sub: string
  spanId: string | null
}

export interface CapturedQuoteView {
  id: string
  enquiryRef: string
  title: string
  supplier: string
  status: $Enums.SupplierQuoteStatus
  statusChip: string
  version: number
  supersedesId: string | null
  supersededById: string | null
  source: SourcePaneData
  sourceLabel: string
  received: string
  terms: QuoteTerm[]
  lines: CapturedLineView[]
  flags: QuoteFlag[]
  spans: SpanLocation[]
  openExceptions: number
  capturedAt: string
  confirmedBy: string | null
  confirmedAt: string | null
  autoConfirmed: boolean
  threadId: string | null
  enquiryLines: Array<{ id: string; label: string }>
  /** Board 147: one quote from several emails, or forwarded twice, lists each source. */
  sources: string[]
}

const TIER: Record<string, string> = {
  contact_only: 'Contact only',
  trial: 'Trial',
  approved: 'Approved',
  principal: 'Principal',
  blocked: 'Blocked',
}

const hm = (d: Date) =>
  d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })
const dm = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dmy = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const money = (v: { toString(): string } | null) =>
  v === null ? null : Number(v.toString()).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

async function sourcePane(
  file: { bucket: string; path: string; filename: string; mime: string | null; id: string } | null,
  mail: { bodyText: string | null; bodyTextHash: string | null; subject: string | null } | null
): Promise<SourcePaneData> {
  if (file) {
    if (file.mime?.startsWith('image/')) return { kind: 'image', name: file.filename, url: `/api/files/${file.id}` }
    const doc = await parseStoredFile(file)
    if (doc.kind === 'pdf')
      return {
        kind: 'pdf',
        name: file.filename,
        scanned: !doc.hasTextLayer,
        pages: doc.pages.slice(0, 20).map((p) => ({
          page: p.page,
          width: p.width,
          height: p.height,
          items: p.items.map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h, str: i.str })),
          box: null,
          scanned: !doc.hasTextLayer,
        })),
      }
    if (doc.kind === 'sheet')
      return {
        kind: 'sheet',
        name: file.filename,
        sheets: doc.grid.sheets.map((s) => ({
          name: s.name,
          hidden: s.hidden,
          rows: s.rows.slice(0, 400).map((r) => ({ r: r.r, cells: r.cells.map((c) => ({ c: c.c, v: c.v })) })),
        })),
      }
    if (doc.kind === 'docx') return { kind: 'text', name: file.filename, text: doc.text, ignored: [] }
    return { kind: 'none', name: file.filename, note: 'detail' in doc ? doc.detail : 'This file could not be drawn.' }
  }
  if (mail?.bodyText) {
    const doc = parseEmail(mail)
    if (doc.kind === 'email')
      return {
        kind: 'text',
        name: 'Email body',
        text: doc.text,
        ignored: doc.segments
          .filter((s) => s.kind === 'quoted_reply' || s.kind === 'signature')
          .map((s) => ({ start: s.start, end: s.end, label: s.kind === 'signature' ? 'Signature' : 'Earlier reply' })),
      }
  }
  return { kind: 'none', name: 'Source', note: 'The source is no longer stored.' }
}

export async function getCapturedQuote(quoteId: string): Promise<CapturedQuoteView | null> {
  const q = await opsDb.supplierQuote.findUnique({
    where: { id: quoteId },
    select: {
      id: true,
      status: true,
      version: true,
      supersedesId: true,
      supersededBy: { select: { id: true } },
      supplierRef: true,
      quoteDate: true,
      currency: true,
      incoterm: true,
      incotermPlace: true,
      validityDays: true,
      validUntil: true,
      paymentTerms: true,
      countryOfOrigin: true,
      certification: true,
      packingIncluded: true,
      freightIncluded: true,
      moqText: true,
      printedTotal: true,
      totalAmount: true,
      totalsMatch: true,
      fxRateToAed: true,
      fxRateDate: true,
      receivedAt: true,
      arrivedAtMailbox: true,
      createdAt: true,
      confirmedAt: true,
      confirmedById: true,
      autoConfirmed: true,
      flags: true,
      enquiry: {
        select: {
          ref: true,
          lines: { where: { cancelledAt: null }, orderBy: { no: 'asc' }, select: { id: true, no: true, description: true, requiredCertification: true } },
        },
      },
      rfq: { select: { ref: true } },
      supplier: { select: { name: true, supplierProfile: { select: { tier: true } } } },
      sources: {
        orderBy: { createdAt: 'asc' },
        select: {
          contributes: true,
          manual: true,
          createdAt: true,
          message: { select: { id: true, receivedAt: true, threadId: true, bodyText: true, bodyTextHash: true, subject: true, attachments: { select: { filename: true, mimeType: true, file: { select: { id: true, bucket: true, path: true } } } } } },
        },
      },
      lines: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          enquiryLineId: true,
          enquiryLine: { select: { no: true } },
          offeredPartNo: true,
          offeredMake: true,
          offeredDescription: true,
          kind: true,
          qtyOffered: true,
          printedQty: true,
          printedUnitPrice: true,
          conversionNote: true,
          leadTimeText: true,
          conditions: true,
          unreadable: true,
          isAlternativeMake: true,
          sourceHighlight: true,
          sourceSpanIds: true,
        },
      },
      exceptions: { where: { status: 'open' }, select: { id: true, kind: true, quoteLineId: true } },
    },
  })
  if (!q) return null
  const flags = (q.flags as { headerSpans?: Record<string, string>; matchedBy?: string; file?: string | null } | null) ?? {}
  const headerSpans = flags.headerSpans ?? {}
  const spanIds = [...new Set([...Object.values(headerSpans), ...q.lines.flatMap((l) => l.sourceSpanIds)])]
  const [spans, confirmer] = await Promise.all([
    opsDb.sourceSpan.findMany({
      where: { id: { in: spanIds } },
      select: { id: true, sourceKind: true, page: true, bbox: true, charStart: true, charEnd: true, sheet: true, cellRef: true, quote: true },
    }),
    q.confirmedById ? opsDb.user.findUnique({ where: { id: q.confirmedById }, select: { initials: true } }) : null,
  ])
  const first = q.sources[0]?.message ?? null
  const att = first?.attachments.find((a) => a.filename === flags.file) ?? first?.attachments.find((a) => a.file) ?? null
  const file = att?.file ? { ...att.file, filename: att.filename, mime: att.mimeType } : null
  const source = await sourcePane(file, first)
  const pages = source.kind === 'pdf' ? source.pages.length : 1
  const ccy = q.currency ?? '—'
  const asked = new Map(q.enquiry.lines.map((l) => [l.id, l]))
  const certAsked = q.enquiry.lines.find((l) => l.requiredCertification)?.requiredCertification ?? null
  const terms: QuoteTerm[] = [
    { key: 'supplier', label: 'Supplier', value: `${q.supplier.name}${q.supplier.supplierProfile ? ` · ${TIER[q.supplier.supplierProfile.tier] ?? ''}` : ''}`, spanId: null },
    { key: 'matched', label: 'Matched to', value: `${q.rfq?.ref ?? '—'} · by ${flags.matchedBy === 'reference' ? 'reference' : flags.matchedBy === 'manual' ? 'manual drop' : 'thread and reference'}`, spanId: null },
    { key: 'supplierQuoteNo', label: 'Their quote no.', value: `${q.supplierRef ?? '—'}${q.quoteDate ? ` · ${dmy(q.quoteDate)}` : ''}`, spanId: headerSpans.supplierQuoteNo ?? null },
    { key: 'currency', label: 'Currency · Incoterm', value: `${ccy} · ${q.incoterm ?? '—'}${q.incotermPlace ? ` ${q.incotermPlace}` : ''}`, spanId: headerSpans.currency ?? headerSpans.incoterm ?? null },
    { key: 'validity', label: 'Validity', value: q.validityDays ? `${q.validityDays} days${q.validUntil ? ` · to ${dm(q.validUntil)}` : ''}` : q.validUntil ? `to ${dm(q.validUntil)}` : 'Not stated', spanId: headerSpans.validity ?? null },
    { key: 'payment', label: 'Payment', value: q.paymentTerms ?? 'Not stated', spanId: headerSpans.payment ?? null },
    { key: 'lead', label: 'Lead time', value: leadSummary(q.lines.map((l) => l.leadTimeText)), spanId: null },
    { key: 'origin', label: 'Origin', value: q.countryOfOrigin ?? 'Not stated', spanId: headerSpans.origin ?? null },
    { key: 'certification', label: 'Certification', value: `${q.certification ?? 'Not stated'}${certAsked ? ` (${certAsked} asked)` : ''}`, spanId: headerSpans.certification ?? null },
    { key: 'packing', label: 'Packing · freight', value: `${q.packingIncluded === null ? '—' : q.packingIncluded ? 'Included' : 'Not included'} · ${q.freightIncluded === null ? '—' : q.freightIncluded ? 'included' : 'not included'}`, spanId: headerSpans.packing ?? headerSpans.freight ?? null },
    { key: 'moq', label: 'MOQ', value: q.moqText ?? 'None stated', spanId: headerSpans.moq ?? null },
    { key: 'fx', label: 'FX locked', value: q.currency === 'AED' ? 'AED · none needed' : q.fxRateToAed && q.fxRateDate ? `${q.currency} → AED ${rateTrim(q.fxRateToAed.toString())} · ${dm(q.fxRateDate)}` : 'Not locked', spanId: null },
  ]
  const exByLine = new Map<string, number>()
  for (const e of q.exceptions) if (e.quoteLineId) exByLine.set(e.quoteLineId, (exByLine.get(e.quoteLineId) ?? 0) + 1)
  const lines: CapturedLineView[] = q.lines.map((l, i) => {
    const h = (l.sourceHighlight as { fields?: Record<string, string>; confidence?: 'sure' | 'likely' | 'unsure' } | null) ?? {}
    const make = l.offeredMake ? ` · ${l.offeredMake}` : ''
    const askedQty = l.enquiryLineId ? asked.get(l.enquiryLineId) : undefined
    return {
      id: l.id,
      no: l.enquiryLine?.no ?? i + 1,
      line: `${l.offeredPartNo ?? l.offeredDescription ?? '—'}${make}`,
      qty: `${l.qtyOffered ? Number(l.qtyOffered.toString()) : (l.printedQty ?? '—')}${askedQty ? '' : ''}`,
      unit: l.unreadable ? "can't read" : l.printedUnitPrice ? `${q.currency ? `${q.currency} ` : ''}${l.printedUnitPrice}` : l.kind === 'regret' ? 'Regret' : l.kind === 'to_follow' ? 'To follow' : '—',
      lead: shortLead(l.leadTimeText),
      notes: [l.isAlternativeMake ? 'Alternative' : '', l.conversionNote ?? '', l.conditions ?? ''].filter(Boolean).join(' · '),
      confidence: h.confidence ?? 'likely',
      flagged: exByLine.has(l.id) || l.isAlternativeMake,
      fields: h.fields ?? {},
      enquiryLineId: l.enquiryLineId,
      kind: l.kind,
    }
  })
  const flagsOut: QuoteFlag[] = []
  for (const l of q.lines.filter((x) => x.isAlternativeMake))
    flagsOut.push({
      tone: 'warn',
      title: `Line ${l.enquiryLine?.no ?? '—'} quoted in a different make`,
      sub: `${l.offeredMake ?? 'Another make'} offered. Recorded as an alternative (board 144)`,
      spanId: ((l.sourceHighlight as { fields?: Record<string, string> } | null)?.fields?.partNo ?? null) as string | null,
    })
  for (const e of q.exceptions.filter((x) => x.kind === 'certification_below'))
    flagsOut.push({ tone: 'warn', title: 'Certification below what was asked', sub: `${q.certification ?? 'Certificate'}, not ${certAsked ?? 'the one asked'}`, spanId: headerSpans.certification ?? null })
  const quoted = q.lines.filter((l) => l.printedUnitPrice).length
  flagsOut.push(
    q.totalsMatch === false
      ? { tone: 'bad', title: 'Printed total differs from the lines', sub: `Printed ${q.printedTotal ?? '—'}`, spanId: headerSpans.total ?? null }
      : {
          tone: 'ok',
          title: `${quoted === q.lines.length ? `All ${quoted}` : `${quoted} of ${q.lines.length}`} lines quoted${q.totalAmount ? ` · total ${ccy} ${money(q.totalAmount)}` : ''}`,
          sub: q.totalsMatch ? 'Matches the printed totals' : 'No printed total to check',
          spanId: headerSpans.total ?? null,
        }
  )
  const file1 = flags.file ?? (source.kind === 'text' ? 'Email body' : source.name)
  return {
    id: q.id,
    enquiryRef: q.enquiry.ref,
    title: `Quote ${q.supplierRef ?? '(no number)'}${q.version > 1 ? ` v${q.version}` : ''}`,
    supplier: q.supplier.name,
    status: q.status,
    statusChip:
      q.status === 'confirmed'
        ? q.autoConfirmed
          ? 'Confirmed · Assistant'
          : `Confirmed · ${confirmer?.initials ?? 'person'}`
        : q.status === 'capturing'
          ? 'Captured · Assistant'
          : SUPPLIER_QUOTE_STATUS_WORD[q.status],
    version: q.version,
    supersedesId: q.supersedesId,
    supersededById: q.supersededBy?.id ?? null,
    source,
    sourceLabel: `Source · ${file1}${source.kind === 'pdf' ? `, p.1 of ${pages}` : ''}`,
    received: `Received ${dm(q.receivedAt)} ${hm(q.receivedAt)}${q.arrivedAtMailbox ? ` · ${q.arrivedAtMailbox.split('@')[0]}@` : ''}`,
    terms,
    lines,
    flags: flagsOut,
    spans: spans.map((s) => ({
      id: s.id,
      kind: s.sourceKind,
      page: s.page,
      box: (s.bbox as SpanLocation['box']) ?? null,
      charStart: s.charStart,
      charEnd: s.charEnd,
      sheet: s.sheet,
      cell: s.cellRef,
      quote: s.quote,
    })),
    openExceptions: q.exceptions.length,
    capturedAt: hm(q.createdAt),
    confirmedBy: q.status === 'confirmed' ? (q.autoConfirmed ? 'Assistant' : (confirmer?.initials ?? null)) : null,
    confirmedAt: q.confirmedAt ? hm(q.confirmedAt) : null,
    autoConfirmed: q.autoConfirmed,
    threadId: first?.threadId ?? null,
    enquiryLines: q.enquiry.lines.map((l) => ({ id: l.id, label: `${l.no} · ${l.description.slice(0, 40)}` })),
    sources:
      q.sources.length > 1
        ? q.sources.map((s) => {
            const at = dm(s.message?.receivedAt ?? s.createdAt)
            const what = s.contributes === 'all' ? (s.manual ? 'dropped in' : 'quote') : s.contributes.replace('_', ' ')
            return `${what} ${at}`
          })
        : [],
  }
}

function shortLead(t: string | null): string {
  if (!t) return '—'
  if (/stock/i.test(t)) return 'Ex-stock'
  return t.replace(/\s*weeks?\b/i, ' wk').replace(/\s*days?\b/i, ' d')
}

function leadSummary(ts: ReadonlyArray<string | null>): string {
  const xs = ts.filter((t): t is string => !!t)
  if (!xs.length) return 'Not stated'
  const uniq = [...new Set(xs.map(shortLead))]
  return uniq.length === 1 ? uniq[0]! : `${uniq[0]} to ${uniq.at(-1)}, per line`
}

export interface CapturedQuoteRow {
  id: string
  supplier: string
  ref: string
  status: $Enums.SupplierQuoteStatus
  statusWord: string
  currency: string
  lines: string
  received: string
  fx: string
}

/** The interim Compare list (until S16's grid), and the suppliers a quote can be dropped for (board 147). */
export async function listCapturedQuotes(ref: string): Promise<{
  enquiryRef: string
  rows: CapturedQuoteRow[]
  recipients: Array<{ id: string; label: string }>
} | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      ref: true,
      _count: { select: { lines: { where: { cancelledAt: null } } } },
      rfqs: {
        where: { status: { in: ['sent', 'closed'] } },
        select: {
          ref: true,
          recipients: {
            where: { status: { notIn: ['draft', 'awaiting_approval', 'withdrawn'] } },
            select: { id: true, supplier: { select: { name: true } } },
          },
        },
      },
      supplierQuotes: {
        where: { status: { notIn: ['duplicate'] } },
        orderBy: [{ receivedAt: 'desc' }],
        select: {
          id: true,
          supplierRef: true,
          version: true,
          status: true,
          currency: true,
          receivedAt: true,
          fxRateToAed: true,
          fxRateDate: true,
          supplier: { select: { name: true } },
          _count: { select: { lines: { where: { unitPrice: { not: null } } } } },
        },
      },
    },
  })
  if (!e) return null
  return {
    enquiryRef: e.ref,
    recipients: e.rfqs.flatMap((r) =>
      r.recipients.map((x) => ({ id: x.id, label: `${x.supplier.name} · ${r.ref}` }))
    ),
    rows: e.supplierQuotes.map((q) => ({
      id: q.id,
      supplier: q.supplier.name,
      ref: `${q.supplierRef ?? 'No quote no.'}${q.version > 1 ? ` v${q.version}` : ''}`,
      status: q.status,
      statusWord: SUPPLIER_QUOTE_STATUS_WORD[q.status],
      currency: q.currency ?? '—',
      lines: `${q._count.lines} / ${e._count.lines}`,
      received: `${dm(q.receivedAt)} ${hm(q.receivedAt)}`,
      fx: q.currency === 'AED' ? '—' : q.fxRateToAed && q.fxRateDate ? `${rateTrim(q.fxRateToAed.toString())} · ${dm(q.fxRateDate)}` : 'Not locked',
    })),
  }
}

// ── Board 145 · revised quote (S15-T06) ────────────────────────────────────────────────────────────────

export interface RevisionView {
  quoteId: string
  v1Id: string
  enquiryRef: string
  supplier: string
  title: string
  dates: string
  rows: ReturnType<typeof revisionDiff>
  quotations: Array<{ id: string; label: string; status: string; flagged: boolean }>
  selections: number
  fx: string | null
  decided: boolean
}

const QUOTE_SIDE = {
  supplierRef: true,
  quoteDate: true,
  receivedAt: true,
  currency: true,
  incoterm: true,
  incotermPlace: true,
  validityDays: true,
  paymentTerms: true,
  fxRateToAed: true,
  fxRateDate: true,
  lines: {
    orderBy: { createdAt: 'asc' as const },
    select: { id: true, enquiryLineId: true, offeredPartNo: true, unitPrice: true, printedUnitPrice: true, leadTimeDays: true, leadTimeText: true, enquiryLine: { select: { no: true } } },
  },
} as const

export async function getRevision(quoteId: string): Promise<RevisionView | null> {
  const v2 = await opsDb.supplierQuote.findUnique({
    where: { id: quoteId },
    select: {
      id: true,
      version: true,
      enquiry: { select: { ref: true } },
      supplier: { select: { name: true } },
      supersedes: { select: { id: true, ...QUOTE_SIDE } },
      ...QUOTE_SIDE,
    },
  })
  if (!v2 || !v2.supersedes) return null
  const v1 = v2.supersedes
  const v1LineIds = v1.lines.map((l) => l.id)
  const [qls, selections] = await Promise.all([
    opsDb.quotationLine.findMany({
      where: { OR: [{ sourceQuoteLineId: { in: v1LineIds } }, { sourceQuoteLine: { quoteId: v2.id }, priceGuardFlags: { path: ['needsReprice'], equals: true } }] },
      select: { sourceRevisedAt: true, quotation: { select: { id: true, number: true, status: true } } },
    }),
    opsDb.lineSelection.count({ where: { supplierQuoteLineId: { in: v1LineIds }, isCurrent: true, sourceSupersededAt: { not: null } } }),
  ])
  const sideOf = (q: typeof v1) => ({
    currency: q.currency,
    incoterm: [q.incoterm, q.incotermPlace].filter(Boolean).join(' ') || null,
    validityDays: q.validityDays,
    payment: q.paymentTerms,
    lines: q.lines.map((l) => ({
      key: l.enquiryLineId ?? partNoNorm(l.offeredPartNo),
      label: l.offeredPartNo ?? '—',
      position: l.enquiryLine?.no ?? null,
      unitPrice: l.unitPrice?.toString() ?? null,
      printed: l.printedUnitPrice,
      leadTimeDays: l.leadTimeDays,
      leadTimeText: l.leadTimeText,
    })),
  })
  const quotations = new Map<string, { id: string; label: string; status: string; flagged: boolean }>()
  for (const l of qls) {
    const q = l.quotation
    const cur = quotations.get(q.id)
    quotations.set(q.id, {
      id: q.id,
      label: q.number ?? 'draft',
      status: q.status,
      flagged: (cur?.flagged ?? false) || !!l.sourceRevisedAt,
    })
  }
  return {
    quoteId: v2.id,
    v1Id: v1.id,
    enquiryRef: v2.enquiry.ref,
    supplier: v2.supplier.name,
    title: `${v2.supplierRef ?? 'Quote'} · v${v2.version}`,
    dates: `v1 ${dm(v1.quoteDate ?? v1.receivedAt)} · v${v2.version} ${dm(v2.quoteDate ?? v2.receivedAt)}`,
    rows: revisionDiff(sideOf(v1), sideOf(v2 as unknown as typeof v1)),
    quotations: [...quotations.values()],
    selections,
    fx:
      v2.currency && v2.currency !== 'AED' && v2.fxRateToAed && v2.fxRateDate
        ? `${v2.currency} → AED ${rateTrim(v2.fxRateToAed.toString())}, ${dm(v2.fxRateDate)}`
        : v2.currency === 'AED'
          ? 'AED, none needed'
          : null,
    decided: !qls.some((l) => l.sourceRevisedAt) && selections === 0,
  }
}
