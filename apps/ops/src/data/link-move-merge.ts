import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Board 210's reads (S31-T04): the enquiry, its lines and the emails linked to it, and where a merged enquiry
 * went (its URLs redirect there).
 */
export interface LinkPage {
  id: string
  ref: string
  clientName: string | null
  lines: Array<{ id: string; no: number; description: string; qty: string }>
  messages: Array<{ id: string; subject: string; from: string; date: string }>
}

export async function linkPage(ref: string): Promise<LinkPage | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      client: { select: { name: true } },
      lines: { orderBy: { no: 'asc' }, select: { id: true, no: true, description: true, qty: true } },
      mailLinks: {
        where: { removedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: { message: { select: { id: true, subject: true, fromName: true, fromAddress: true, sentAt: true } } },
      },
    },
  })
  if (!e) return null
  const seen = new Set<string>()
  return {
    id: e.id,
    ref: e.ref,
    clientName: e.client?.name ?? null,
    lines: e.lines.map((l) => ({ id: l.id, no: l.no, description: l.description, qty: l.qty.toString() })),
    messages: e.mailLinks
      .map((l) => l.message)
      .filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)))
      .map((m) => ({
        id: m.id,
        subject: m.subject ?? '(no subject)',
        from: m.fromName ?? m.fromAddress,
        date: m.sentAt.toISOString().slice(0, 10),
      })),
  }
}

/** The enquiry a merged one now lives in, by ref. */
export async function mergedInto(ref: string): Promise<string | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: { mergedInto: { select: { ref: true } } },
  })
  return e?.mergedInto?.ref ?? null
}

/** An enquiry chosen by its reference in the picker. */
export async function enquiryByRef(ref: string): Promise<{ id: string; ref: string; clientName: string | null } | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: ref.trim().toUpperCase() },
    select: { id: true, ref: true, mergedIntoId: true, client: { select: { name: true } } },
  })
  return e && !e.mergedIntoId ? { id: e.id, ref: e.ref, clientName: e.client?.name ?? null } : null
}
