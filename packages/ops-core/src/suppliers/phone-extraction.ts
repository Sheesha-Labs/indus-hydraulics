/**
 * Phone numbers from one fetched page (S13-T01). Only numbers written on the page are returned: `tel:` links and
 * international numbers ("+971 4 880 2140", "00 971 …"). A number is returned exactly as written, so the contact
 * Ops stores is verbatim page text, never a reconstruction. Pure.
 */
export interface ExtractedPhone {
  /** As written on the page. */
  phone: string
  evidenceUrl: string
}

const TEL = /href\s*=\s*["']tel:([^"']+)["']/gi
const INTL = /(?:\+|\b00)\s?[1-9]\d{0,3}(?:[\s.\-()]*\d){6,12}/g

function digitCount(s: string): number {
  return s.replace(/\D/g, '').length
}

export function extractPhones(input: { html: string; pageUrl: string }): ExtractedPhone[] {
  const found = new Map<string, ExtractedPhone>()
  const add = (raw: string) => {
    const phone = raw.replace(/\s+/g, ' ').trim()
    const n = digitCount(phone)
    if (n < 8 || n > 15) return
    const key = phone.replace(/\D/g, '').replace(/^00/, '')
    if (!found.has(key)) found.set(key, { phone, evidenceUrl: input.pageUrl })
  }
  for (const m of input.html.matchAll(TEL)) add(decodeURIComponent(m[1]!))
  const text = input.html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
  for (const m of text.matchAll(INTL)) add(m[0])
  return [...found.values()]
}
