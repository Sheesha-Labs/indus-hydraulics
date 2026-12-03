import 'server-only'
import { lookupForms, type ParsedReference } from '@indus/ops-core'
import * as Sentry from '@sentry/nextjs'
import { opsDb, Prisma } from '@indus/ops-db'
import type { GmailApi } from '../gmail/client'
import { gmailFor } from '../gmail/mailbox-client'

/**
 * Board 211 "not imported" (S31-T05): a well-formed reference with no Ops record. Three next steps, all read-only:
 * the history import's candidates that carry the reference, the connected mailboxes (Gmail search, metadata only)
 * and, for an INDUS/Q number with Zoho connected, the history import to bring that one estimate in. Nothing is
 * modified here.
 */
export interface ImportHit {
  id: string
  entity: string
  status: string
  jobId: string
  href: string
}

export async function searchImportHistory(
  parsed: ParsedReference,
  typed: string
): Promise<ImportHit[]> {
  const forms = lookupForms(typed, parsed.variants)
  const rows = await opsDb.$queryRaw<
    Array<{ id: string; entity: string; status: string; jobId: string }>
  >(Prisma.sql`
    SELECT c.id::text, c.entity::text, c.status::text, c."jobId"::text
      FROM ops.import_candidate c
     WHERE upper(c."sourceKey") = ANY(${forms}::text[])
        OR c.payload::text ILIKE ${'%' + parsed.canonical.replace(/[%_]/g, '') + '%'}
     ORDER BY c."decidedAt" DESC NULLS FIRST
     LIMIT 5`)
  return rows.map((r) => ({ ...r, href: `/history-import/review?candidate=${r.id}` }))
}

export interface MailHit {
  mailbox: string
  gmailId: string
  subject: string
  from: string
  date: string
  /** The synced Ops message, when the thread is already in Operations. */
  messageId: string | null
  threadId: string | null
  gmailUrl: string
}

const header = (
  m: {
    payload?: { headers?: Array<{ name?: string | null; value?: string | null }> | null } | null
  },
  name: string
) => m.payload?.headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? ''

/** Gmail search on both work mailboxes, the reference in quotes, ten each, metadata only. */
export async function searchMailFor(
  ref: string,
  deps: { gmail?: (mailboxId: string) => GmailApi } = {}
): Promise<{ hits: MailHit[]; failed: boolean }> {
  const mailboxes = await opsDb.mailbox.findMany({
    where: { status: 'live', role: { in: ['client', 'supplier'] } },
    select: { id: true, address: true },
  })
  const hits: MailHit[] = []
  let failed = false
  for (const mb of mailboxes) {
    try {
      const gmail = (deps.gmail ?? ((id: string) => gmailFor(id, 'live')))(mb.id)
      const list = await gmail.messages.list({ q: `"${ref.replace(/"/g, '')}"`, maxResults: 10 })
      for (const m of list.messages ?? []) {
        if (!m.id) continue
        const full = await gmail.messages.get({
          id: m.id,
          format: 'metadata',
          metadataHeaders: ['Subject', 'From', 'Date'],
        })
        hits.push({
          mailbox: mb.address,
          gmailId: m.id,
          subject: header(full, 'Subject') || '(no subject)',
          from: header(full, 'From'),
          date: header(full, 'Date'),
          messageId: null,
          threadId: null,
          gmailUrl: `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(mb.address)}#all/${m.id}`,
        })
      }
    } catch (error) {
      failed = true
      Sentry.captureException(error, { tags: { area: 'search', step: 'mail' } })
    }
  }
  if (hits.length) {
    const synced = await opsDb.mailMessage.findMany({
      where: { gmailMessageId: { in: hits.map((h) => h.gmailId) } },
      select: { id: true, gmailMessageId: true, threadId: true },
    })
    for (const h of hits) {
      const s = synced.find((x) => x.gmailMessageId === h.gmailId)
      if (s) {
        h.messageId = s.id
        h.threadId = s.threadId
      }
    }
  }
  return { hits, failed }
}

/** "Import this one": an INDUS/Q number, and Zoho is connected (the history import reads the estimate). */
export async function zohoImportable(parsed: ParsedReference): Promise<boolean> {
  if (parsed.kind !== 'quotation') return false
  const c = await opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { status: true },
  })
  return c?.status === 'connected'
}
