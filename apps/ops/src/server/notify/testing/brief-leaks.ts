import { opsDb } from '@indus/ops-db'

/**
 * Test util (S30-T04): every company name and alias and every contact name in the database, and any money
 * figure (a currency code or symbol next to digits), that appears in a rendered brief.
 */
const MONEY =
  /(?:\b(?:AED|USD|EUR|GBP|SAR|QAR|OMR|KWD|BHD|INR|CNY|JPY)\b|[$€£¥])\s?\d|\d[\d,.]*\s?(?:AED|USD|EUR|GBP)\b/

export async function scanBriefForLeaks(html: string): Promise<string[]> {
  const [companies, contacts] = await Promise.all([
    opsDb.company.findMany({ select: { name: true, aliases: true } }),
    opsDb.contact.findMany({ select: { name: true } }),
  ])
  const names = new Set<string>()
  for (const c of companies) {
    names.add(c.name)
    for (const a of c.aliases ?? []) names.add(a)
  }
  for (const c of contacts) if (c.name) names.add(c.name)
  const lower = html.toLowerCase()
  const hits = [...names].filter((n) => n.trim().length >= 4 && lower.includes(n.toLowerCase()))
  if (MONEY.test(html)) hits.push(`money: ${MONEY.exec(html)![0]}`)
  return hits
}
