import 'server-only'
import { optionsFor, type ExceptionOption } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * Board 143 · Quote mapping exceptions (S15-T05): every open exception on an enquiry's live supplier quotes, one card
 * each, with what the supplier wrote (the verbatim quote the value was read from), the figures code computed and
 * the options with their effects. Two queries: the exceptions with their quote and line, then the spans quoted.
 */
export interface ExceptionCard {
  id: string
  kind: string
  title: string
  supplier: string
  quoteRef: string
  quoteId: string
  wrote: string
  note: string | null
  figures: Array<{ label: string; value: string }>
  options: ExceptionOption[]
}

export interface ExceptionsView {
  enquiryRef: string
  cards: ExceptionCard[]
}

const TITLE: Record<string, string> = {
  quantity_differs: 'Quantity differs',
  moq: 'Quantity differs',
  make_differs: 'Make differs',
  certification_below: 'Certification below',
  currency_unclear: 'Currency not stated',
  unreadable_value: 'Unreadable value',
  mapping_unsure: 'Mapping unsure',
  unmatched_line: 'Unmatched line',
  kit_covers_lines: 'Kit covers two lines',
  price_basis_conversion: 'Price ambiguity',
  uom_conversion: 'Unit of measure',
  total_mismatch: 'Total mismatch',
  fx_stale: 'Exchange rate stale',
}

/** Which span shows what the supplier wrote, per kind. */
const FIELD: Record<string, string> = {
  quantity_differs: 'qty',
  moq: 'qty',
  make_differs: 'partNo',
  unmatched_line: 'partNo',
  mapping_unsure: 'partNo',
  kit_covers_lines: 'partNo',
  price_basis_conversion: 'unitPrice',
  uom_conversion: 'unitPrice',
  unreadable_value: 'unitPrice',
  currency_unclear: 'unitPrice',
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))

function noteOf(kind: string, d: Record<string, unknown>): string | null {
  switch (kind) {
    case 'unmatched_line':
      return `Not ${s(d.asked)}: one character differs. A person decides.`
    case 'price_basis_conversion':
      return s(d.note) || null
    case 'uom_conversion':
      return `Asked in ${s(d.asked)}; priced per ${s(d.basis)}${d.basisQty ? ` of ${s(d.basisQty)}` : ''}.`
    case 'currency_unclear':
      return 'No currency is printed for these prices. AED is likely but not assumed.'
    case 'total_mismatch':
      return `The printed total ${s(d.printedTotal)} differs from the lines (${s(d.sum)}).`
    case 'certification_below':
      return `${s(d.offered)} offered; ${s(d.asked)} asked.`
    case 'make_differs':
      return d.deviation === 'suffix' ? `${s(d.offered)} in place of ${s(d.asked)}: a different suffix.` : `${s(d.offered) || 'Another make'} in place of ${s(d.asked) || 'the make asked'}.`
    case 'kit_covers_lines':
      return 'One price for lines that were asked apart.'
    case 'fx_stale':
      return `No ${s(d.currency)} rate within the lock age.`
    default:
      return null
  }
}

export async function getQuoteExceptions(ref: string): Promise<ExceptionsView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      ref: true,
      supplierQuotes: {
        where: { status: { in: ['capturing', 'needs_review', 'confirmed'] }, exceptions: { some: { status: 'open' } } },
        orderBy: { receivedAt: 'asc' },
        select: {
          id: true,
          supplierRef: true,
          version: true,
          currency: true,
          supplier: { select: { name: true } },
          exceptions: {
            where: { status: 'open' },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              kind: true,
              details: true,
              quoteLine: { select: { sourceHighlight: true, printedUnitPrice: true, printedQty: true, offeredPartNo: true } },
            },
          },
        },
      },
    },
  })
  if (!e) return null
  const spanIds = e.supplierQuotes.flatMap((q) =>
    q.exceptions.flatMap((x) => {
      const f = (x.quoteLine?.sourceHighlight as { fields?: Record<string, string> } | null)?.fields ?? {}
      const id = f[FIELD[x.kind] ?? 'unitPrice'] ?? f.unitPrice ?? f.partNo
      return id ? [id] : []
    })
  )
  const spans = new Map(
    (await opsDb.sourceSpan.findMany({ where: { id: { in: spanIds } }, select: { id: true, quote: true } })).map((x) => [x.id, x.quote])
  )
  const cards: ExceptionCard[] = []
  for (const q of e.supplierQuotes)
    for (const x of q.exceptions) {
      const d = (x.details as Record<string, unknown> | null) ?? {}
      const f = (x.quoteLine?.sourceHighlight as { fields?: Record<string, string> } | null)?.fields ?? {}
      const span = f[FIELD[x.kind] ?? 'unitPrice'] ?? f.unitPrice ?? f.partNo
      const quoted = (span && spans.get(span)) || s(d.printed) || x.quoteLine?.offeredPartNo || s(d.printedTotal)
      const figures: ExceptionCard['figures'] = []
      if (x.kind === 'moq' || x.kind === 'quantity_differs') {
        figures.push({ label: x.kind === 'moq' ? 'MOQ' : 'Offered', value: `${s(d.offered)} · recorded` })
        if (d.extraCost) {
          const more = Number(s(d.offered)) - Number(s(d.asked))
          figures.push({ label: `Extra ${more} units`, value: `${q.currency ?? ''} ${Number(s(d.extraCost)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim() })
        }
      }
      cards.push({
        id: x.id,
        kind: x.kind,
        title: TITLE[x.kind] ?? x.kind,
        supplier: q.supplier.name,
        quoteRef: `${q.supplierRef ?? 'No quote no.'}${q.version > 1 ? ` v${q.version}` : ''}`,
        quoteId: q.id,
        wrote: quoted ? `“${quoted}”${x.kind === 'moq' || x.kind === 'quantity_differs' ? ` · asked ${s(d.asked)}` : ''}` : '—',
        note: noteOf(x.kind, d),
        figures,
        options: optionsFor(x.kind, { ...d, currency: q.currency }),
      })
    }
  return { enquiryRef: e.ref, cards }
}
