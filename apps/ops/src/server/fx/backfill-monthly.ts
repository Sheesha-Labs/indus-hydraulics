import 'server-only'
import { $Enums } from '@indus/ops-db'
import { checkRates, rateDiv, type CbuaeRow } from '@indus/ops-core'
import { parsePdf } from '../intake/parse/pdf'
import { getSetting } from '../settings/get'
import { previousRates, storeRates } from './fetch'

/**
 * Back-fill from the Central Bank's monthly PDF (S15-T02): the Owner uploads it; its text is read (pdfjs, the S08
 * reader) into rows per date and currency; every day goes through the same sanity checks and is stored as source
 * 'cbuae_monthly'. The table is read as "a header row of currencies, then one row per date": columns that are not
 * a three-letter code are skipped, and a currency labelled "(100)" in the header is per 100.
 *
 * 'cbuae_monthly' is a new enum value (S15-T00): usable only once the regenerated client is deployed, so this
 * refuses to run against a client that does not know it.
 */
export function monthlyRows(text: string): Array<{ rateDate: string; rows: CbuaeRow[] }> {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const head = lines.find((l) => (l.match(/\b[A-Z]{3}\b/g) ?? []).length >= 3)
  if (!head) return []
  const cols = [...head.matchAll(/\b([A-Z]{3})\b(\s*\(\s*100\s*\))?/g)].map((m) => ({
    currency: m[1]!,
    unit: (m[2] ? 100 : 1) as 1 | 100,
  }))
  const out: Array<{ rateDate: string; rows: CbuaeRow[] }> = []
  for (const l of lines) {
    const d = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/.exec(l)
    if (!d) continue
    const nums = l.slice(d[0].length).match(/\d+\.\d+/g) ?? []
    if (nums.length !== cols.length) continue
    const rateDate = `${d[3]}-${d[2]!.padStart(2, '0')}-${d[1]!.padStart(2, '0')}`
    out.push({
      rateDate,
      rows: cols
        .map((c, i) => ({
          currency: c.currency,
          printedRate: nums[i]!,
          quoteUnit: c.unit,
          aedPerUnit: rateDiv(nums[i]!, String(c.unit)),
          unitLabelled: c.unit === 100,
        }))
        .filter((r) => r.currency !== 'AED'),
    })
  }
  return out
}

export async function backfillFromMonthlyPdf(
  bytes: Uint8Array
): Promise<{ days: number; stored: number; failed: number } | { error: string }> {
  if (!('cbuae_monthly' in $Enums.FxSource))
    return { error: 'The monthly back-fill needs the S15 deploy.' }
  const doc = await parsePdf(bytes)
  if (doc.kind !== 'pdf') return { error: 'The file is not a readable PDF.' }
  const days = monthlyRows(doc.pages.map((p) => p.text).join('\n'))
  if (!days.length) return { error: 'No daily rate table was found in the PDF.' }
  const sanity = await getSetting('fx.sanity')
  let stored = 0
  let failed = 0
  for (const d of days) {
    const verdicts = checkRates(d.rows, await previousRates(d.rateDate), sanity)
    const r = await storeRates({
      slot: 'backfill',
      rateDate: d.rateDate,
      rows: d.rows,
      verdicts,
      rawSha256: null,
      sourceUrl: null,
      source: 'cbuae_monthly',
    })
    stored += r.stored.length
    failed += r.failed.length
  }
  return { days: days.length, stored, failed }
}
