/**
 * A supplier's ready date as they wrote it (S25-T01): absolute ("25 Nov", "25.11.2026", "2026-11-25"), a calendar
 * week ("KW 48", "week 48", "CW48": the Friday of that ISO week) or relative ("in 10 days", "end of next week"),
 * read against the message date. A day and month that could be either way round ("03/04") is Unsure: it is never
 * guessed. Pure.
 */
export interface ReadyDateRead {
  date: string | null
  confidence: 'sure' | 'unsure'
  why?: string
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}
const pad = (n: number) => String(n).padStart(2, '0')
const key = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const valid = (y: number, m: number, d: number) => {
  const x = new Date(Date.UTC(y, m - 1, d))
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d
}
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The Friday of ISO week `w` of year `y`. */
function isoWeekFriday(y: number, w: number): string {
  const jan4 = new Date(Date.UTC(y, 0, 4))
  const monday = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86_400_000)
  return new Date(monday.getTime() + ((w - 1) * 7 + 4) * 86_400_000).toISOString().slice(0, 10)
}

export function resolveReadyDateText(text: string, messageDate: string): ReadyDateRead {
  const s = text.toLowerCase().replace(/\s+/g, ' ').trim()
  const year = Number(messageDate.slice(0, 4))
  // A date in the past of the message is next year (a December message saying "15 Jan").
  const roll = (m: number, d: number, y = year) => {
    const k0 = key(y, m, d)
    return k0 < addDays(messageDate, -30) ? key(y + 1, m, d) : k0
  }
  let m: RegExpExecArray | null
  if ((m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s)) && valid(+m[1]!, +m[2]!, +m[3]!))
    return { date: key(+m[1]!, +m[2]!, +m[3]!), confidence: 'sure' }
  if ((m = /\b(?:kw|cw|week|wk)\.?\s*(\d{1,2})\b/.exec(s))) {
    const w = +m[1]!
    if (w >= 1 && w <= 53) {
      const f = isoWeekFriday(year, w)
      return {
        date: f < addDays(messageDate, -30) ? isoWeekFriday(year + 1, w) : f,
        confidence: 'sure',
      }
    }
  }
  if (
    (m =
      /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?(?:\s+(\d{4}))?/.exec(
        s
      ))
  ) {
    const d = +m[1]!
    const mo = MONTHS[m[2]!]!
    const y = m[3] ? +m[3] : null
    if (valid(y ?? year, mo, d))
      return { date: y ? key(y, mo, d) : roll(mo, d), confidence: 'sure' }
  }
  if (
    (m =
      /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(
        s
      ))
  ) {
    const mo = MONTHS[m[1]!]!
    const d = +m[2]!
    if (valid(year, mo, d)) return { date: roll(mo, d), confidence: 'sure' }
  }
  if ((m = /\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/.exec(s))) {
    const a = +m[1]!
    const b = +m[2]!
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null
    // Dotted dates are day-first (European); a slash with both parts ≤ 12 is either way round: Unsure.
    const dotted = s[m.index + m[1]!.length] === '.'
    if (!dotted && a <= 12 && b <= 12 && a !== b)
      return { date: null, confidence: 'unsure', why: `“${m[0]}” could be ${a} ${b} or ${b} ${a}` }
    const [d, mo] = dotted || a > 12 ? [a, b] : [b, a]
    if (valid(y ?? year, mo, d))
      return { date: y ? key(y, mo, d) : roll(mo, d), confidence: 'sure' }
  }
  if ((m = /\bin\s+(\d{1,3})\s+(day|week)s?\b/.exec(s)))
    return { date: addDays(messageDate, +m[1]! * (m[2] === 'week' ? 7 : 1)), confidence: 'sure' }
  if (/\bend of next week\b/.test(s)) {
    const dow = new Date(`${messageDate}T00:00:00Z`).getUTCDay()
    return { date: addDays(messageDate, ((5 - dow + 7) % 7) + 7), confidence: 'sure' }
  }
  if (/\bend of (this )?week\b/.test(s)) {
    const dow = new Date(`${messageDate}T00:00:00Z`).getUTCDay()
    return { date: addDays(messageDate, (5 - dow + 7) % 7), confidence: 'sure' }
  }
  return { date: null, confidence: 'unsure', why: 'No ready date found' }
}
