/**
 * The currency of a supplier quote (S15-T01a, 08 §2.5): read from the document only. An ISO code or an
 * unambiguous symbol printed in the same document decides it; anything else is null and a doubt — never a guess
 * from the supplier's country ("a UAE supplier, so AED is likely but not assumed", board 147).
 */
const ISO = new Set([
  'AED',
  'USD',
  'EUR',
  'GBP',
  'SAR',
  'QAR',
  'OMR',
  'KWD',
  'BHD',
  'INR',
  'CNY',
  'JPY',
  'CHF',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'TRY',
  'SGD',
  'HKD',
  'KRW',
  'AUD',
  'CAD',
  'MYR',
  'THB',
  'ZAR',
  'EGP',
  'PKR',
])

/** Printed tokens that name one currency without doubt. */
const ALIASES: Record<string, string> = {
  DHS: 'AED',
  DH: 'AED',
  US$: 'USD',
  RMB: 'CNY',
  '€': 'EUR',
  '£': 'GBP',
  '₹': 'INR',
  RS: 'INR',
  SR: 'SAR',
  QR: 'QAR',
  RO: 'OMR',
  KD: 'KWD',
  BD: 'BHD',
  S$: 'SGD',
  HK$: 'HKD',
  A$: 'AUD',
  C$: 'CAD',
}

const escape = (k: string) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A token matches only as a whole word: "US$" never also reads as "S$", "ORDERS" never as "RS". */
const ALIAS_RES = Object.entries(ALIASES).map(
  ([k, v]) =>
    [new RegExp(`(^|[^A-Z])${escape(k)}${/[A-Z]$/.test(k) ? '([^A-Z]|$)' : ''}`), v] as const
)

export type CurrencyReading =
  | { currency: string; how: 'iso' | 'symbol' }
  | { currency: null; doubt: 'currency_unclear' | 'currency_absent'; note: string }

/**
 * Reads the currency from what the document printed for it (a column heading, a symbol, a header line).
 * `supplierCountry` only decides whether a bare "$" is the US dollar (a US supplier); it never supplies a currency
 * that was not printed.
 */
export function readCurrency(
  printed: string | null | undefined,
  ctx: { supplierCountry?: string | null } = {}
): CurrencyReading {
  const raw = (printed ?? '').trim()
  if (!raw) return { currency: null, doubt: 'currency_absent', note: 'No currency is printed' }
  const up = raw.toUpperCase()
  const codes = new Set(up.match(/\b[A-Z]{3}\b/g)?.filter((c) => ISO.has(c)) ?? [])
  const found = new Set<string>(codes)
  for (const [re, v] of ALIAS_RES) if (re.test(up)) found.add(v)
  if (found.size === 1) {
    const c = [...found][0]!
    return { currency: c, how: codes.has(c) ? 'iso' : 'symbol' }
  }
  if (found.size > 1)
    return {
      currency: null,
      doubt: 'currency_unclear',
      note: `Two currencies are printed (${[...found].sort().join(', ')})`,
    }
  if (/\$/.test(up)) {
    if ((ctx.supplierCountry ?? '').toUpperCase() === 'US')
      return { currency: 'USD', how: 'symbol' }
    return {
      currency: null,
      doubt: 'currency_unclear',
      note: '"$" alone is printed; which dollar is not stated',
    }
  }
  if (/¥/.test(up))
    return {
      currency: null,
      doubt: 'currency_unclear',
      note: '"¥" is printed: yen or yuan is not stated',
    }
  return { currency: null, doubt: 'currency_absent', note: 'No currency is printed' }
}
