import { classifyNumber, detectDecimalConvention, type DecimalConvention } from './parse'
import { DECIMAL_SCALE, type DecimalString } from './decimal'

/**
 * Printed money → an exact decimal string (S15-T01a). The same rules as `parseMoney` (one convention per
 * document, a number that proves its own convention wins, null over a guess), but the result is a decimal
 * string for numeric(18,4) — never a float. A value with non-zero digits beyond 4 places is not rounded: it is
 * null, and the caller makes it an Unsure value.
 */
const CURRENCY_TOKENS =
  /(?:AED|USD|EUR|GBP|SAR|QAR|OMR|KWD|BHD|INR|CNY|RMB|TRY|JPY|CHF|SEK|PLN|DHS?|RS\.?|US\$|[$€£¥₹﷼])/gi
const SPACE_CLASS = /[\s  '’]/g

export function parsePrintedDecimal(
  raw: string | null | undefined,
  convention: DecimalConvention
): DecimalString | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.replace(CURRENCY_TOKENS, '').replace(SPACE_CLASS, '').trim()
  if (!cleaned || !/^[-+]?[\d.,]+$/.test(cleaned) || !/\d/.test(cleaned)) return null
  const negative = cleaned.startsWith('-')
  const body = cleaned.replace(/^[-+]/, '')
  // Digits alone need no convention ("41200", "7").
  if (/^\d+$/.test(body)) {
    const w = body.replace(/^0+(?=\d)/, '')
    return negative && w !== '0' ? `-${w}` : w
  }
  const own = classifyNumber(body)
  const effective = own !== 'ambiguous' ? own : convention
  if (effective === 'ambiguous') return null
  const decimalSep = effective === 'dot' ? '.' : ','
  const groupSep = effective === 'dot' ? ',' : '.'
  const parts = body.split(decimalSep)
  if (parts.length > 2) return null
  const whole = parts[0]!.split(groupSep).join('')
  const frac = parts[1] ?? ''
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(frac) || (whole === '' && frac === '')) return null
  if (frac.length > DECIMAL_SCALE && /[1-9]/.test(frac.slice(DECIMAL_SCALE))) return null
  const w = whole.replace(/^0+(?=\d)/, '') || '0'
  const f = frac.slice(0, DECIMAL_SCALE).replace(/0+$/, '')
  const out = f ? `${w}.${f}` : w
  return negative && out !== '0' ? `-${out}` : out
}

/** Every printed number of one document under one voted convention. */
export function parsePrintedDocument(values: ReadonlyArray<string | null>): {
  convention: DecimalConvention
  parsed: Array<DecimalString | null>
} {
  const convention = detectDecimalConvention(values.filter((v): v is string => !!v))
  return { convention, parsed: values.map((v) => parsePrintedDecimal(v, convention)) }
}
