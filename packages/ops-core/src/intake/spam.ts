import { domainOf } from '../mail/headers'

/**
 * Spam scoring for website submissions (S19-T03, board 233/238). Pure and explainable: every point carries the
 * reason a person reads under "Auto-closed spam". The website already drops honeypot and too-fast submissions,
 * so what reaches Operations is mostly real; this catches the SEO and marketing pitches people type by hand.
 *
 *   off       nothing is closed as spam
 *   standard  closed at 5 points or more
 *   strict    closed at 3 points or more
 *
 * A spam submission gets no enquiry and no acknowledgement; it stays readable and a person can reopen it.
 */
export type SpamFilter = 'off' | 'standard' | 'strict'

export const SPAM_THRESHOLD: Record<Exclude<SpamFilter, 'off'>, number> = { standard: 5, strict: 3 }

export interface SpamInput {
  name: string
  email: string
  company?: string | null
  message?: string | null
  /** Catalogue lines or attachments make a real enquiry much more likely. */
  lineCount: number
  attachmentCount: number
}

export interface SpamScore {
  score: number
  reasons: string[]
  spam: boolean
}

/** Phrases that sell to us rather than buy from us. Matched case-insensitively as whole phrases. */
export const SPAM_PHRASES: readonly string[] = [
  'seo',
  'search engine optimization',
  'first page of google',
  'rank your website',
  'backlinks',
  'guest post',
  'web design',
  'website redesign',
  'digital marketing',
  'social media marketing',
  'lead generation',
  'increase your traffic',
  'app development',
  'outsourcing',
  'crypto',
  'bitcoin',
  'casino',
  'loan offer',
  'unsubscribe',
  'virtual assistant',
]

/** Throwaway mailbox domains. A short list on purpose: a false positive costs a real buyer. */
export const DISPOSABLE_DOMAINS: readonly string[] = [
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com',
  'getnada.com',
  'dispostable.com',
]

const LINK = /\bhttps?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/gi
const CYRILLIC_OR_CJK = /[Ѐ-ӿ一-鿿]/

function phraseHits(text: string): string[] {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
  return SPAM_PHRASES.filter((p) => t.includes(` ${p} `))
}

export function scoreSpam(input: SpamInput, filter: SpamFilter): SpamScore {
  const text = [input.name, input.company ?? '', input.message ?? ''].join('\n')
  const reasons: string[] = []
  let score = 0
  const add = (points: number, why: string) => {
    score += points
    reasons.push(why)
  }

  const links = (input.message ?? '').match(LINK)?.length ?? 0
  if (links >= 3) add(3, `${links} links in the message`)
  else if (links > 0)
    add(1, links === 1 ? 'A link in the message' : `${links} links in the message`)

  const hits = phraseHits(text)
  if (hits.length)
    add(Math.min(6, hits.length * 2), `Sales pitch wording: ${hits.slice(0, 3).join(', ')}`)

  const domain = domainOf(input.email)
  if (domain && DISPOSABLE_DOMAINS.includes(domain)) add(3, `Throwaway mailbox (${domain})`)

  if (!input.company?.trim() && links > 0) add(1, 'No company and a link')

  if (/(.)\1{5,}/.test(input.message ?? '')) add(1, 'Repeated characters')
  if (CYRILLIC_OR_CJK.test(input.name) && !CYRILLIC_OR_CJK.test(input.message ?? ''))
    add(1, 'The name is in another script than the message')

  // Evidence of a real enquiry takes points away: a catalogue line or a drawing is rarely spam.
  if (input.lineCount > 0) add(-2, 'Catalogue lines')
  if (input.attachmentCount > 0) add(-2, 'Files attached')

  score = Math.max(0, score)
  const spam = filter !== 'off' && score >= SPAM_THRESHOLD[filter]
  return { score, reasons: reasons.filter(Boolean), spam }
}
