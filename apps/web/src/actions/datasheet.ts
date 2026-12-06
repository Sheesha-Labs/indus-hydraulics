'use server'

import { createHash } from 'node:crypto'
import { after } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { db } from '@indus/db'
import { primaryDatasheet } from '@indus/domain'
import { sendEnquiryEmail } from '../lib/enquiry-email'
import { dropsVisitorCc, getIntakeRoute } from '../lib/ops-intake'
import { BASE_URL } from '../lib/seo'
import { clientIp } from '../lib/request-origin'
import { callbackCountries } from '../lib/callback/countries'
import { displayPhone, toE164 } from '../lib/phone'
import { validateDatasheetFields, type DatasheetFieldErrors } from '../lib/datasheet-lead'

/**
 * The product page's datasheet form. The visitor gives name, email, company
 * and phone; the answer is the datasheet's download link, which the dialog
 * opens in a new tab. Where the product has no datasheet yet the same form
 * is a request, and the answer has no link.
 *
 * Order of work: bot floor → validation → rate limit → find the datasheet →
 * store the lead → answer. The sales email goes after the response, so the
 * visitor is never kept waiting on the mail server.
 *
 * The link is to /api/documents/<id>, which signs a short-lived storage URL
 * at request time — the same route every other document uses.
 */

export type DatasheetResult =
  | { success: true; data: { url: string | null } }
  | { success: false; error: 'invalid'; fieldErrors: DatasheetFieldErrors }
  | { success: false; error: 'rate_limited' | 'failed' }

/** Per hashed IP. A buyer opening a dozen sheets is fine; a script is not. */
const LIMIT_PER_HOUR = 20
const LIMIT_PER_DAY = 60

/** Faster than this from open to submit is not a person typing (a filled-in form still passes). */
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
  sku: z.string().trim().min(1).max(120),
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

async function datasheetFor(sku: string) {
  const product = await db.product.findFirst({
    where: { sku, status: 'active' },
    select: {
      id: true,
      sku: true,
      title: true,
      documents: {
        orderBy: { position: 'asc' },
        select: { id: true, kind: true, isGated: true },
      },
    },
  })
  if (!product) return null
  const sheet = primaryDatasheet(product.documents)
  return { product, documentId: sheet && !sheet.isGated ? sheet.id : null }
}

export async function requestDatasheet(fd: FormData): Promise<DatasheetResult> {
  const sku = field(fd, 'sku')?.trim() ?? ''
  const found = sku ? await datasheetFor(sku).catch(() => null) : null
  if (!found) return { success: false, error: 'failed' }
  const url = found.documentId ? `/api/documents/${found.documentId}` : null

  // Honeypot and timing: answered as a success with the same link the page
  // could reach anyway, but nothing is stored and nobody is emailed.
  const honeypot = field(fd, 'website')
  const elapsed = Number(field(fd, 'elapsedMs'))
  if ((honeypot && honeypot.trim()) || !Number.isFinite(elapsed) || elapsed < MIN_ELAPSED_MS)
    return { success: true, data: { url } }

  const parsed = Payload.safeParse({
    sku,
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
    if (ip !== 'unknown') ipHash = createHash('sha256').update(`datasheet:${ip}`).digest('hex')
    userAgent = h.get('user-agent')?.slice(0, 500) ?? null
  } catch {
    // Metadata is non-critical.
  }

  if (ipHash) {
    try {
      const now = Date.now()
      const [hour, day] = await Promise.all([
        db.datasheetLead.count({
          where: { ipHash, createdAt: { gte: new Date(now - 3_600_000) } },
        }),
        db.datasheetLead.count({
          where: { ipHash, createdAt: { gte: new Date(now - 86_400_000) } },
        }),
      ])
      if (hour >= LIMIT_PER_HOUR || day >= LIMIT_PER_DAY)
        return { success: false, error: 'rate_limited' }
    } catch (err) {
      // A failed count must not cost a real buyer the datasheet.
      console.error('[requestDatasheet] rate-limit count failed', err)
    }
  }

  const name = p.name.replace(/\s+/g, ' ')
  const company = p.company.replace(/\s+/g, ' ')
  const pageUrl = sameSiteUrl(p.pageUrl)
  const { product, documentId } = found

  let stored = false
  try {
    await db.datasheetLead.create({
      data: {
        name,
        email: p.email,
        company,
        phoneE164,
        phoneCountry: p.phoneCountry,
        productId: product.id,
        sku: product.sku,
        productTitle: product.title,
        documentId,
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
    stored = true
  } catch (err) {
    console.error('[requestDatasheet] insert failed', err)
  }

  // The same enquiry email every other form sends: to sales@ and purchase@,
  // the visitor in CC as their record (left out only once Operations
  // acknowledges visitors itself, as for the other forms). The desk gets the
  // part, the product page and a link to the sheet the visitor opened.
  const route = await getIntakeRoute()
  const sheetUrl = documentId ? `${BASE_URL}/api/documents/${documentId}` : null
  const mail = () =>
    sendEnquiryEmail({
      reference: null,
      formLabel: documentId ? 'Datasheet download' : 'Datasheet request',
      senderName: name,
      senderEmail: p.email,
      company,
      details: [
        ['Phone', displayPhone(phoneE164, dial)],
        ['Part', product.title],
        ['Part number', product.sku],
        ['Datasheet', sheetUrl ?? 'Not online yet — to be sent by email'],
      ],
      pageUrl,
      dropVisitorCc: dropsVisitorCc(route),
      nextStep: documentId
        ? `Your datasheet for ${product.title} is open on our website. For a price, stock or a cross-reference, reply to this email and an engineer on our export desk will answer, usually within 4 business hours.`
        : 'This part has no datasheet online yet. An engineer on our export desk will email it to you, usually within 4 business hours.',
    })

  // A request with neither a row nor a mail would be lost, so it waits for the mail.
  if (!documentId && !stored) {
    const sent = await mail()
    return sent ? { success: true, data: { url } } : { success: false, error: 'failed' }
  }
  try {
    after(() => mail())
  } catch {
    void mail()
  }
  return { success: true, data: { url } }
}
