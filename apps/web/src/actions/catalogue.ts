'use server'

import { createHash } from 'node:crypto'
import { after } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { db } from '@indus/db'
import { getCatalogue } from '@indus/domain'
import { sendEnquiryEmail } from '../lib/enquiry-email'
import { dropsVisitorCc, getIntakeRoute } from '../lib/ops-intake'
import { clientIp } from '../lib/request-origin'
import { callbackCountries } from '../lib/callback/countries'
import { displayPhone, toE164 } from '../lib/phone'
import { catalogueDownloadPath, catalogueFileUrl } from '../lib/catalogues'
import { validateDatasheetFields, type LeadFormResult } from '../lib/datasheet-lead'

/**
 * The catalogues hub's download form. The visitor gives name, email, company
 * and phone; the answer is the tracked download link, which the dialog opens
 * in a new tab. Same order of work as the datasheet form: bot floor,
 * validation, rate limit, store the lead, answer. The sales email goes after
 * the response, so the visitor never waits on the mail server.
 *
 * The link is `/catalogues/{slug}/download`, which redirects to the PDF and
 * logs the click, so a form download is counted like any other.
 */

export type CatalogueResult = LeadFormResult

/** Per hashed IP. A buyer taking both catalogues is fine; a script is not. */
const LIMIT_PER_HOUR = 10
const LIMIT_PER_DAY = 30

/** Faster than this from open to submit is not a person typing. */
const MIN_ELAPSED_MS = 800

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(4000)
    .transform(
      (v) =>
        v
          .replace(/<[^>]*>/g, '')
          .slice(0, max)
          .trim() || null
    )
    .nullable()
    .catch(null)

const Payload = z.object({
  slug: z.string().trim().min(1).max(60),
  name: z.string().trim().max(200),
  email: z.string().trim().toLowerCase().max(254),
  company: z.string().trim().max(200),
  phoneCountry: z.string().trim().toUpperCase().max(2),
  phone: z.string().trim().max(40),
  pageUrl: optionalText(500),
  referrer: optionalText(500),
  utm_source: optionalText(120),
  utm_medium: optionalText(120),
  utm_campaign: optionalText(120),
  utm_term: optionalText(120),
  utm_content: optionalText(120),
})

function field(fd: FormData, key: string): string | null {
  const v = fd.get(key)
  return typeof v === 'string' ? v : null
}

/** Only our own pages are recorded as the page; anything else is dropped. */
function sameSiteUrl(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url, 'https://indushydraulics.com')
    return /(^|\.)indushydraulics\.com$|^localhost$|\.vercel\.app$/.test(u.hostname)
      ? u.toString()
      : null
  } catch {
    return null
  }
}

/** The link the dialog opens: our redirect, tagged so the click log shows it came from the form. */
function formDownloadPath(slug: string): string {
  const q = new URLSearchParams({
    utm_source: 'site',
    utm_medium: 'form',
    utm_campaign: 'catalogues-hub',
  })
  return `${catalogueDownloadPath(slug)}?${q.toString()}`
}

export async function requestCatalogue(fd: FormData): Promise<CatalogueResult> {
  const slug = field(fd, 'slug')?.trim() ?? ''
  const catalogue = getCatalogue(slug)
  // No file configured: there is nothing to open, and the hub shows a mailto instead.
  if (!catalogue || !catalogueFileUrl(catalogue)) return { success: false, error: 'failed' }
  const url = formDownloadPath(catalogue.slug)

  // Honeypot and timing: answered as a success with the link the page could
  // reach anyway, but nothing is stored and nobody is emailed.
  const honeypot = field(fd, 'website')
  const elapsed = Number(field(fd, 'elapsedMs'))
  if ((honeypot && honeypot.trim()) || !Number.isFinite(elapsed) || elapsed < MIN_ELAPSED_MS)
    return { success: true, data: { url } }

  const parsed = Payload.safeParse({
    slug: catalogue.slug,
    name: field(fd, 'name') ?? '',
    email: field(fd, 'email') ?? '',
    company: field(fd, 'company') ?? '',
    phoneCountry: field(fd, 'phoneCountry') ?? '',
    phone: field(fd, 'phone') ?? '',
    pageUrl: field(fd, 'pageUrl'),
    referrer: field(fd, 'referrer'),
    utm_source: field(fd, 'utm_source'),
    utm_medium: field(fd, 'utm_medium'),
    utm_campaign: field(fd, 'utm_campaign'),
    utm_term: field(fd, 'utm_term'),
    utm_content: field(fd, 'utm_content'),
  })
  if (!parsed.success) return { success: false, error: 'failed' }
  const p = parsed.data

  // The dial code comes from our own list, never from the browser.
  const dial = callbackCountries().find(([iso]) => iso === p.phoneCountry)?.[1] ?? null
  const fieldErrors = validateDatasheetFields({
    name: p.name,
    email: p.email,
    company: p.company,
    dial: dial ?? '',
    phone: p.phone,
  })
  const phoneE164 = dial ? toE164(dial, p.phone) : null
  if (Object.keys(fieldErrors).length > 0 || !dial || !phoneE164) {
    return { success: false, error: 'invalid', fieldErrors }
  }

  let ipHash: string | null = null
  let userAgent: string | null = null
  try {
    const h = await headers()
    const ip = clientIp(h)
    if (ip !== 'unknown') ipHash = createHash('sha256').update(`cataloguelead:${ip}`).digest('hex')
    userAgent = h.get('user-agent')?.slice(0, 500) ?? null
  } catch {
    // Metadata is non-critical.
  }

  if (ipHash) {
    try {
      const now = Date.now()
      const [hour, day] = await Promise.all([
        db.catalogueLead.count({
          where: { ipHash, createdAt: { gte: new Date(now - 3_600_000) } },
        }),
        db.catalogueLead.count({
          where: { ipHash, createdAt: { gte: new Date(now - 86_400_000) } },
        }),
      ])
      if (hour >= LIMIT_PER_HOUR || day >= LIMIT_PER_DAY)
        return { success: false, error: 'rate_limited' }
    } catch (err) {
      // A failed count must not cost a real buyer the catalogue.
      console.error('[requestCatalogue] rate-limit count failed', err)
    }
  }

  const name = p.name.replace(/\s+/g, ' ')
  const company = p.company.replace(/\s+/g, ' ')
  const pageUrl = sameSiteUrl(p.pageUrl)

  try {
    await db.catalogueLead.create({
      data: {
        slug: catalogue.slug,
        name,
        email: p.email,
        company,
        phoneE164,
        phoneCountry: p.phoneCountry,
        pageUrl,
        referrer: p.referrer,
        utmSource: p.utm_source,
        utmMedium: p.utm_medium,
        utmCampaign: p.utm_campaign,
        utmTerm: p.utm_term,
        utmContent: p.utm_content,
        ipHash,
        userAgent,
      },
      select: { id: true },
    })
  } catch (err) {
    // The visitor still gets the catalogue; the sales email below is the other record.
    console.error('[requestCatalogue] insert failed', err)
  }

  // The same enquiry email every other form sends: to sales@ and purchase@,
  // the visitor in CC as their record (left out once Operations acknowledges
  // visitors itself, as for the other forms).
  const route = await getIntakeRoute()
  const mail = () =>
    sendEnquiryEmail({
      reference: null,
      formLabel: 'Catalogue download',
      senderName: name,
      senderEmail: p.email,
      company,
      details: [
        ['Phone', displayPhone(phoneE164, dial)],
        ['Catalogue', `${catalogue.title} (${catalogue.edition})`],
      ],
      pageUrl,
      dropVisitorCc: dropsVisitorCc(route),
      nextStep: `Your ${catalogue.title} is open on our website. For a price, stock or a cross-reference, reply to this email and an engineer on our export desk will answer, usually within 4 business hours.`,
    })
  try {
    after(() => mail())
  } catch {
    void mail()
  }
  return { success: true, data: { url } }
}
