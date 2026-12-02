import 'server-only'
import type { ShareKind } from '@indus/ops-core'
import { opsDb, type $Enums } from '@indus/ops-db'
import { linkUrl } from '../server/documents/links'
import { getSettings } from '../server/settings/get'

/**
 * Board 232 · Sharing controls (S18-T06): one client document's online link, its expiry, its open history (the
 * only engagement signal, C39: opens and downloads, device and city, never "forwarded") and, for an order, the
 * other documents' switches and the order status page. Two reads for the page: the document with its links and
 * events, then the order's documents.
 */
const SHARE_KIND: Partial<Record<$Enums.DocumentKind, ShareKind>> = {
  quotation: 'quotation',
  order_acknowledgement: 'order_acknowledgement',
  proforma_invoice: 'proforma_invoice',
  tax_invoice: 'tax_invoice',
  delivery_note: 'delivery_note',
}

export function shareKindOf(kind: $Enums.DocumentKind): ShareKind | null {
  return SHARE_KIND[kind] ?? null
}

export interface OpenEvent {
  id: string
  at: string
  kind: 'opened' | 'downloaded_pdf'
  device: string
  place: string | null
  newDevice: boolean
}

export interface OpenSummary {
  opens: number
  lastOpenedAt: string | null
  downloaded: boolean
  events: OpenEvent[]
}

export interface SharePage {
  documentId: string
  kind: ShareKind
  number: string
  crumb: string
  defaultOn: boolean
  link: { id: string; url: string; expiresAt: string; days: number } | null
  expiryDays: number
  open: OpenSummary
  others: { id: string; label: string; kind: ShareKind; on: boolean; documentId: string | null; orderId: string | null }[]
  order: { id: string; ref: string } | null
}

const CRUMB: Record<ShareKind, string> = {
  quotation: 'Quotations',
  order_acknowledgement: 'Orders',
  proforma_invoice: 'Orders',
  tax_invoice: 'Orders',
  delivery_note: 'Orders',
  order_status: 'Orders',
}

function displayNumber(d: { number: string | null; revision: number }): string {
  if (!d.number) return 'Document'
  return d.revision > 1 && !/-R\d+$/.test(d.number) ? `${d.number}-R${d.revision}` : d.number
}

const EVENT_KINDS: $Enums.ShareEventKind[] = ['opened', 'downloaded_pdf']

/** Opens across every link the document ever had (a regenerated link's opens stay in its history). */
export async function getOpenSummary(documentId: string): Promise<OpenSummary> {
  const links = await opsDb.shareLink.findMany({
    where: { documentId },
    select: {
      openCount: true,
      downloadCount: true,
      lastOpenedAt: true,
      events: {
        where: { kind: { in: EVENT_KINDS } },
        orderBy: { at: 'desc' },
        take: 50,
        select: { id: true, at: true, kind: true, deviceLabel: true, city: true, country: true, isNewDevice: true },
      },
    },
  })
  return summarise(links)
}

function summarise(
  links: {
    openCount: number
    downloadCount: number
    lastOpenedAt: Date | null
    events: {
      id: string
      at: Date
      kind: $Enums.ShareEventKind
      deviceLabel: string | null
      city: string | null
      country: string | null
      isNewDevice: boolean
    }[]
  }[]
): OpenSummary {
  const last = links
    .map((l) => l.lastOpenedAt)
    .filter((d): d is Date => !!d)
    .sort((a, b) => b.getTime() - a.getTime())[0]
  return {
    opens: links.reduce((n, l) => n + l.openCount, 0),
    lastOpenedAt: last?.toISOString() ?? null,
    downloaded: links.some((l) => l.downloadCount > 0),
    events: links
      .flatMap((l) => l.events)
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, 50)
      .map((e) => ({
        id: e.id,
        at: e.at.toISOString(),
        kind: e.kind === 'downloaded_pdf' ? 'downloaded_pdf' : 'opened',
        device: e.deviceLabel ?? 'A browser',
        place: [e.city, e.country].filter(Boolean).join(', ') || null,
        newDevice: e.isNewDevice,
      })),
  }
}

export async function getSharePage(documentId: string): Promise<SharePage | null> {
  const d = await opsDb.document.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      kind: true,
      number: true,
      revision: true,
      direction: true,
      orderId: true,
      subjectType: true,
      subjectId: true,
      shareLinks: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          lid: true,
          status: true,
          pathPrefix: true,
          expiresAt: true,
          createdAt: true,
          openCount: true,
          downloadCount: true,
          lastOpenedAt: true,
          events: {
            where: { kind: { in: EVENT_KINDS } },
            orderBy: { at: 'desc' },
            take: 50,
            select: { id: true, at: true, kind: true, deviceLabel: true, city: true, country: true, isNewDevice: true },
          },
        },
      },
    },
  })
  const kind = d ? shareKindOf(d.kind) : null
  if (!d || !kind || d.direction !== 'produced') return null
  const [defaults, links] = await getSettings(['links.share_defaults', 'links'] as const)
  const active = d.shareLinks.find((l) => l.status === 'active') ?? null
  // The order behind it: the document's own, or (a quotation) the order made from that quotation.
  const order = d.orderId
    ? await opsDb.order.findUnique({ where: { id: d.orderId }, select: { id: true, ref: true } })
    : d.subjectType === 'quotation' && d.subjectId
      ? await opsDb.order.findFirst({ where: { quotationId: d.subjectId }, select: { id: true, ref: true } })
      : null
  const others: SharePage['others'] = []
  if (order) {
    const [docs, status] = await Promise.all([
      opsDb.document.findMany({
        where: {
          orderId: order.id,
          direction: 'produced',
          id: { not: d.id },
          kind: { in: ['order_acknowledgement', 'proforma_invoice', 'tax_invoice', 'delivery_note'] },
          status: { notIn: ['void', 'cancelled'] },
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          kind: true,
          number: true,
          revision: true,
          shareLinks: { where: { status: 'active' }, select: { id: true }, take: 1 },
        },
      }),
      opsDb.shareLink.findFirst({ where: { orderId: order.id, status: 'active' }, select: { id: true } }),
    ])
    for (const o of docs)
      others.push({
        id: o.id,
        label: displayNumber(o),
        kind: shareKindOf(o.kind)!,
        on: o.shareLinks.length > 0,
        documentId: o.id,
        orderId: null,
      })
    others.push({
      id: `status-${order.id}`,
      label: `Order status ${order.ref}`,
      kind: 'order_status',
      on: !!status,
      documentId: null,
      orderId: order.id,
    })
  }
  return {
    documentId: d.id,
    kind,
    number: displayNumber(d),
    crumb: CRUMB[kind],
    defaultOn: defaults[kind],
    link: active
      ? {
          id: active.id,
          url: await linkUrl(active),
          expiresAt: active.expiresAt.toISOString(),
          days: Math.max(1, Math.round((active.expiresAt.getTime() - active.createdAt.getTime()) / 86_400_000)),
        }
      : null,
    expiryDays: links.expiryDays,
    open: summarise(d.shareLinks),
    others,
    order,
  }
}
