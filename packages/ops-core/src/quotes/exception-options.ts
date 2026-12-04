import { div, mul, sub, toDecimalString, type DecimalString } from '../money/decimal'

/**
 * Board 143's options per exception kind (S15-T05, ADR-12): two or three choices, each with the effect it would
 * have and, where it writes a value, that value computed here. Captured values are mapped, converted or questioned,
 * never retyped; a conversion shows the printed value and the result; a currency is never assumed. An option that
 * changes a price, a quantity or a currency is the Owner's.
 */
export type ExceptionKind =
  | 'quantity_differs'
  | 'moq'
  | 'make_differs'
  | 'certification_below'
  | 'currency_unclear'
  | 'unreadable_value'
  | 'mapping_unsure'
  | 'unmatched_line'
  | 'kit_covers_lines'
  | 'price_basis_conversion'
  | 'uom_conversion'
  | 'total_mismatch'
  | 'fx_stale'
  | 'substitution'
  | 'password_protected'
  | 'portal_link'

export interface ExceptionOption {
  id: string
  label: string
  /** What happens, in one sentence ("Compare shows the 50-panel total"). */
  effect: string
  suggested?: boolean
  confidence?: 'Likely'
  /** Changes a price, a quantity or a currency: the Owner decides. */
  ownerOnly?: boolean
  /** Sends a question to the supplier (drafted, approved in Review). */
  asks?: string
  /** A free choice that needs a typed reason (currency picked by the Owner). */
  needsReason?: boolean
  /** The values the option writes, computed here. */
  writes?: Record<string, string | number | boolean | null | string[]>
}

const str = (v: unknown): string | null =>
  typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : null
const fmt = (d: DecimalString, dp = 2) =>
  Number(toDecimalString(d, dp)).toLocaleString('en-US', {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  })
/** A reading keeps its own places (1.385 stays 1.385), at least two. */
const fmtReading = (d: DecimalString) =>
  fmt(d, Math.min(4, Math.max(2, (d.split('.')[1] ?? '').length)))

/** Both readings of an ambiguous separator ("1.385": one thousand three hundred and eighty-five, or 1.385). */
export function readingsOf(
  printed: string
): Array<{ id: string; value: DecimalString; label: string }> {
  const t = printed.replace(/[^\d.,]/g, '')
  const out: Array<{ id: string; value: DecimalString; label: string }> = []
  const asDot = t.replace(/,/g, '')
  const asComma = t.replace(/\./g, '').replace(',', '.')
  if (/^\d+(\.\d+)?$/.test(asDot))
    out.push({
      id: 'reading_dot',
      value: String(Number(asDot)),
      label: fmtReading(String(Number(asDot))),
    })
  if (asComma !== asDot && /^\d+(\.\d+)?$/.test(asComma))
    out.push({
      id: 'reading_comma',
      value: String(Number(asComma)),
      label: fmtReading(String(Number(asComma))),
    })
  return out.filter((r, i, a) => a.findIndex((x) => x.value === r.value) === i)
}

export function optionsFor(
  kind: ExceptionKind | string,
  d: Record<string, unknown>
): ExceptionOption[] {
  const ccy = str(d.currency)
  const c = ccy ? `${ccy} ` : ''
  const line = str(d.position) ?? str(d.line)
  switch (kind) {
    case 'quantity_differs':
    case 'moq': {
      const asked = str(d.asked)
      const offered = str(d.offered)
      const extra = str(d.extraCost)
      const more = asked && offered ? toDecimalString(sub(offered, asked), 0) : null
      return [
        {
          id: 'keep_asked',
          label: `Keep ${asked ?? 'the asked quantity'} and note the ${kind === 'moq' ? 'MOQ' : 'quantity'}`,
          effect: `Compare shows the ${offered ?? 'offered'}-unit total${extra && more ? `; extra ${more} units ${c}${fmt(extra)}` : ''}`,
          suggested: true,
          writes: { note: kind === 'moq' ? `MOQ ${offered}` : `Offered ${offered}` },
        },
        {
          id: 'quote_offered',
          label: `Quote the client ${offered ?? 'the offered quantity'}`,
          effect: 'The quotation line uses the supplier’s quantity',
          ownerOnly: true,
          writes: { qtyOffered: offered },
        },
      ]
    }
    case 'make_differs':
      return [
        {
          id: 'record_alternative',
          label: 'Record as an alternative',
          effect: 'A deviation for the client to approve; shown beside the asked make on Compare',
          suggested: true,
          writes: { kind: 'alternative', isAlternativeMake: true, deviation: true },
        },
        {
          id: 'ask_make',
          label: `Ask the supplier for ${str(d.asked) ?? 'the named make'}`,
          effect: 'A question drafted in the supplier’s thread',
          asks: `Could you quote ${str(d.asked) ?? 'the make we asked for'} for line ${line ?? ''} instead of ${str(d.offered) ?? 'the make offered'}?`,
        },
      ]
    case 'certification_below':
      return [
        {
          id: 'accept_deviation',
          label: 'Accept with a deviation note',
          effect: `${str(d.offered) ?? 'The certificate offered'} in place of ${str(d.asked) ?? 'the one asked'}; the client approves`,
          writes: { deviation: true },
        },
        {
          id: 'ask_certificate',
          label: `Ask the supplier for ${str(d.asked) ?? 'the certificate asked'}`,
          effect: 'A question drafted in the supplier’s thread',
          suggested: true,
          asks: `Could you supply ${str(d.asked) ?? 'the certificate we asked for'} for line ${line ?? ''}?`,
        },
      ]
    case 'currency_unclear':
      return [
        {
          id: 'ask_currency',
          label: 'Ask the supplier',
          effect: 'The question is drafted in the thread; AED is likely but not assumed',
          suggested: true,
          asks: 'currency',
        },
        {
          id: 'set_currency',
          label: 'Something else',
          effect: 'You name the currency with a reason; recorded as Decided by you',
          ownerOnly: true,
          needsReason: true,
        },
      ]
    case 'unreadable_value': {
      const printed = str(d.printed) ?? ''
      return [
        ...readingsOf(printed).map((r, i) => ({
          id: r.id,
          label: `Use ${c}${r.label}`,
          effect: `"${printed}" read as ${r.label}; the printed value is kept`,
          ...(i === 0 ? { suggested: true } : {}),
          ownerOnly: true,
          writes: { unitPrice: r.value },
        })),
        {
          id: 'ask_clearer',
          label: 'Ask for a clearer copy',
          effect: 'A question drafted in the supplier’s thread',
          asks: 'clearer',
        },
      ]
    }
    case 'unmatched_line': {
      const pos = str(d.position)
      return [
        {
          id: 'new_alternative',
          label: `New alternative for line ${pos ?? ''}`,
          effect: `Shown beside ${str(d.asked) ?? 'the asked part'} on Compare, flagged as a different part`,
          suggested: true,
          confidence: 'Likely',
          writes: { enquiryLineId: str(d.enquiryLineId), kind: 'alternative', deviation: true },
        },
        {
          id: 'match_line',
          label: `Match to line ${pos ?? ''}`,
          effect: `Only if the client accepts ${str(d.offered) ?? 'the offered part'}`,
          writes: { enquiryLineId: str(d.enquiryLineId), kind: 'exact' },
        },
        {
          id: 'ignore',
          label: 'Ignore this line',
          effect: 'Not quoted; nothing on Compare',
          writes: { enquiryLineId: null },
        },
      ]
    }
    case 'mapping_unsure': {
      const cands = Array.isArray(d.candidates)
        ? (d.candidates as unknown[]).map(String).slice(0, 2)
        : []
      return [
        ...cands.map((id, i) => ({
          id: `line:${id}`,
          label: i === 0 ? 'The suggested line' : 'The other line',
          effect: 'Mapped by you',
          ...(i === 0 ? { suggested: true } : {}),
          writes: { enquiryLineId: id },
        })),
        {
          id: 'not_quoted',
          label: 'Not quoted',
          effect: 'Nothing on Compare for this line',
          writes: { enquiryLineId: null },
        },
      ]
    }
    case 'kit_covers_lines': {
      const ids = Array.isArray(d.enquiryLineIds) ? (d.enquiryLineIds as unknown[]).map(String) : []
      return [
        {
          id: 'map_as_set',
          label: `Map as a set to ${ids.length} lines`,
          effect: 'One price for both; the lines can’t be awarded apart',
          suggested: true,
          // The line itself too: an unsure kit is captured with no line until this choice (S36).
          writes: {
            enquiryLineId: ids[0] ?? null,
            kind: 'conditional',
            conditionLineIds: ids.slice(1),
          },
        },
        {
          id: 'ask_split',
          label: 'Ask for a split price',
          effect: 'Question drafted in the thread',
          asks: 'Could you give a separate price for each item of the set?',
        },
      ]
    }
    case 'price_basis_conversion': {
      const printed = str(d.printed) ?? ''
      const per = str(d.perPiece)
      return [
        {
          id: 'convert',
          label: per
            ? `${c}${fmt(per)} per piece${d.surcharge ? ' + surcharge pending' : ''}`
            : 'Convert per piece',
          effect: `${str(d.note) ?? `${c}${printed} per ${str(d.basis) ?? 'set'}`}${d.surcharge ? '; chip "surcharge not included" on Compare, question drafted' : ''}`,
          suggested: true,
          ownerOnly: true,
          writes: { unitPrice: per },
        },
        {
          id: 'treat_as_piece',
          label: 'Treat as per piece',
          effect: `${c}${printed} per piece; the basis is ignored`,
          ownerOnly: true,
          writes: { priceBasis: 'piece' },
        },
      ]
    }
    case 'uom_conversion': {
      const printed = str(d.printed)
      const n = str(d.basisQty)
      const perUnit = printed && n && Number(n) > 0 ? toDecimalString(div(printed, n), 2) : null
      return [
        {
          id: 'convert',
          label: `Convert: per ${str(d.basis) ?? 'reel'}${n ? ` of ${n}` : ''}`,
          effect: `Unit price shown per ${str(d.basis) ?? 'reel'} (${c}${printed ? fmt(printed) : '—'})${perUnit ? ` and per ${str(d.asked) ?? 'unit'} (${c}${fmt(perUnit)})` : ''}`,
          suggested: true,
          writes: { perUnit },
        },
        {
          id: 'ask_uom',
          label: 'Ask the supplier',
          effect: 'Question drafted in the thread',
          asks: `Could you confirm the price per ${str(d.asked) ?? 'unit'}?`,
        },
      ]
    }
    case 'total_mismatch': {
      const diff = str(d.difference)
      return [
        {
          id: 'use_lines',
          label: 'Use the line prices',
          effect: `The printed total differs by ${c}${diff ? fmt(diff) : '—'}; Compare sums the lines`,
          suggested: true,
        },
        {
          id: 'ask_total',
          label: 'Ask the supplier',
          effect: 'Question drafted in the thread',
          asks: 'Could you confirm the total? It differs from the sum of the lines.',
        },
      ]
    }
    case 'fx_stale': {
      const rate = str(d.latestRate)
      const date = str(d.latestDate)
      return [
        ...(rate
          ? [
              {
                id: 'lock_latest',
                label: `Lock to ${rate} · ${date ?? ''}`,
                effect: 'The latest Central Bank rate on file, older than the lock age',
                ownerOnly: true,
                writes: { fxRate: rate, fxRateDate: date },
              },
            ]
          : []),
        {
          id: 'enter_rate',
          label: 'Enter today’s rate',
          effect: 'Validity and FX › Enter a rate; then lock',
          suggested: !rate,
        },
      ]
    }
    default:
      return []
  }
}

/** MOQ extra cost: (offered − asked) × unit price, 2 dp. */
export function moqExtraCost(
  asked: DecimalString,
  offered: DecimalString,
  unit: DecimalString
): DecimalString {
  return toDecimalString(mul(sub(offered, asked), unit), 2)
}
