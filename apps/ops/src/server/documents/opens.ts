import 'server-only'
import { createHash, createHmac } from 'node:crypto'
import { deviceKey, deviceLabel, saltDay, uaFamily } from '@indus/ops-core'
import { opsDb, type $Enums } from '@indus/ops-db'
import { isBotUserAgent } from '../../lib/bot-user-agent'
import { env } from '../../lib/env'
import { raiseNotification } from '../notify/raise'
import { notifyKey } from '../notify/resolvers'

/**
 * Opens and downloads of client links (S18-T02, C39): the only engagement signal Indus has, recorded on the server
 * after the response (`after()`), never with a pixel or a script. Skipped: crawlers and link-preview fetchers
 * (mail scanners, chat previews) and Next.js prefetches. Stored: browser family, "Chrome on Windows", the edge's
 * city and country, and a device hash salted per day (the IP's /24 or /48 and the browser, never the address, never
 * the full user agent). "New device" means no earlier open of this link from the same browser family and place;
 * it never claims a forward.
 */
export interface RequestFacts {
  userAgent: string | null
  ip: string | null
  city: string | null
  country: string | null
  prefetch: boolean
}

export function requestFacts(h: Headers): RequestFacts {
  const city = h.get('x-vercel-ip-city')
  let decoded: string | null = null
  try {
    decoded = city ? decodeURIComponent(city).slice(0, 80) : null
  } catch {
    decoded = null
  }
  const country = (h.get('x-vercel-ip-country') ?? '').toUpperCase()
  const purpose = `${h.get('purpose') ?? ''} ${h.get('sec-purpose') ?? ''}`.toLowerCase()
  return {
    userAgent: h.get('user-agent'),
    ip: (h.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || h.get('x-real-ip'),
    city: decoded,
    country: /^[A-Z]{2}$/.test(country) ? country : null,
    prefetch: h.has('next-router-prefetch') || h.get('rsc') === '1' || purpose.includes('prefetch'),
  }
}

/** Skip a fetch that is not a person opening the link. */
export function shouldRecord(f: RequestFacts): boolean {
  return !f.prefetch && !isBotUserAgent(f.userAgent)
}

function deviceHash(f: RequestFacts, now: Date): string {
  const secret = env().OPS_DOC_TOKEN_SECRET ?? env().OPS_AUTH_SECRET ?? ''
  const salt = createHmac('sha256', secret)
    .update(`ops-device-salt.${saltDay(now)}`)
    .digest()
  return createHash('sha256').update(salt).update(deviceKey(f.ip, f.userAgent)).digest('hex')
}

async function insertEvent(
  linkId: string,
  kind: $Enums.ShareEventKind,
  f: RequestFacts,
  now: Date
): Promise<{ isNewDevice: boolean }> {
  const family = uaFamily(f.userAgent)
  const earlier = await opsDb.shareLinkEvent.findFirst({
    where: { linkId, kind: 'opened', uaFamily: family, country: f.country, city: f.city },
    select: { id: true },
  })
  const anyEarlier = earlier
    ? true
    : (await opsDb.shareLinkEvent.count({ where: { linkId, kind: 'opened' } })) > 0
  const isNewDevice = kind === 'opened' && !earlier && anyEarlier
  await opsDb.shareLinkEvent.create({
    data: {
      linkId,
      kind,
      at: now,
      deviceHash: deviceHash(f, now),
      isNewDevice,
      city: f.city,
      country: f.country,
      uaFamily: family,
      deviceLabel: deviceLabel(f.userAgent),
    },
  })
  return { isNewDevice }
}

/**
 * One opened event, the link's count and time, and on a quotation's first open: sent → viewed and a quiet in-app
 * notice "Opened online" (no email). Never throws: an open that cannot be written is logged and dropped.
 */
export async function recordOpen(
  link: { id: string; documentId: string | null; openCount: number },
  doc: {
    kind: string
    number: string | null
    subjectType: string | null
    subjectId: string | null
    enquiryId: string | null
  } | null,
  f: RequestFacts,
  now = new Date()
): Promise<void> {
  if (!shouldRecord(f)) return
  try {
    await insertEvent(link.id, 'opened', f, now)
    const updated = await opsDb.shareLink.update({
      where: { id: link.id },
      data: { openCount: { increment: 1 }, lastOpenedAt: now },
      select: { openCount: true },
    })
    if (
      updated.openCount === 1 &&
      doc?.kind === 'quotation' &&
      doc.subjectType === 'quotation' &&
      doc.subjectId
    ) {
      const moved = await opsDb.quotation.updateMany({
        where: { id: doc.subjectId, status: 'sent' },
        data: { status: 'viewed' },
      })
      if (moved.count) {
        await opsDb.activityEvent.create({
          data: {
            actorKind: 'system',
            enquiryId: doc.enquiryId,
            subjectType: 'quotation',
            subjectId: doc.subjectId,
            kind: 'status',
            field: 'status',
            before: 'sent',
            after: 'viewed',
            note: `${doc.number ?? 'Quotation'} opened online`,
          },
        })
        await raiseNotification({
          event: 'quotation_viewed',
          severity: 'info',
          title: `${doc.number ?? 'Quotation'} opened online`,
          body: `${deviceLabel(f.userAgent)}${f.city ? ` · ${f.city}` : ''}`,
          dedupeKey: notifyKey('quotation_viewed', doc.subjectId),
          actionUrl: `/documents/${link.documentId}/share`,
          subjectType: 'quotation',
          subjectId: doc.subjectId,
          ...(doc.enquiryId ? { enquiryId: doc.enquiryId } : {}),
        })
      }
    }
  } catch (error) {
    console.error('[client-page] open not recorded', error instanceof Error ? error.name : 'error')
  }
}

export async function recordDownload(
  linkId: string,
  f: RequestFacts,
  now = new Date()
): Promise<void> {
  if (!shouldRecord(f)) return
  try {
    await insertEvent(linkId, 'downloaded_pdf', f, now)
    await opsDb.shareLink.update({
      where: { id: linkId },
      data: { downloadCount: { increment: 1 } },
    })
  } catch (error) {
    console.error(
      '[client-page] download not recorded',
      error instanceof Error ? error.name : 'error'
    )
  }
}

/**
 * For a client page: read the request's facts now and record the open after the response, so the open never
 * delays or fails the page. (Pages under (client) may not import next/headers themselves: route-tree rule f.)
 */
export async function recordOpenAfterResponse(
  record: {
    link: { id: string; documentId: string | null; openCount: number }
    doc: Parameters<typeof recordOpen>[1]
  } | null
): Promise<void> {
  if (!record) return
  const { headers } = await import('next/headers')
  const { after } = await import('next/server')
  const facts = requestFacts(await headers())
  after(() => recordOpen(record.link, record.doc, facts))
}
