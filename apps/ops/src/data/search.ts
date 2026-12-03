import 'server-only'
import { groupAmount, lookupForms, parseReference, type SearchParams } from '@indus/ops-core'
import * as Sentry from '@sentry/nextjs'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { hrefForCard } from '../server/search/resolve-reference'

/**
 * Board 209's reads (S31-T03): records first, then emails, then attachments, 50 a page each. Records come from the
 * search index filtered by type, date, client, supplier, status and value; the summary counts them and totals the
 * valued ones (quotations, orders) per currency. At most two statements a section; a Helper without margins never
 * sees a sensitive row.
 */
export const PAGE = 50

export interface RecordResult {
  id: string
  kind: string
  kindLabel: string
  ref: string
  title: string
  date: string | null
  status: string | null
  value: string | null
  href: string
}

export interface RecordsSection {
  rows: RecordResult[]
  total: number
  summary: string
  nextCursor: string | null
}

const KIND_LABEL: Readonly<Record<string, string>> = {
  enquiry: 'Enquiry',
  quotation: 'Quotation',
  supplier_rfq: 'Supplier RFQ',
  supplier_quote: 'Supplier quote',
  order: 'Order',
  supplier_po: 'Supplier PO',
  claim: 'Claim',
  company: 'Company',
  contact: 'Contact',
  part: 'Part',
  tender: 'Tender',
  document: 'Document',
}
const RECORD_KINDS = Object.keys(KIND_LABEL)

interface Row {
  id: string
  kind: string
  recordId: string
  ref: string | null
  title: string
  occurredAt: Date | null
  enquiry_ref: string | null
  order_ref: string | null
  is_client: boolean | null
  status: string | null
  amount: string | null
  currency: string | null
}

function filters(p: SearchParams, user: OpsUser): Prisma.Sql {
  const parts: Prisma.Sql[] = []
  const kinds = (p.type ?? []).filter((t) => RECORD_KINDS.includes(t))
  if (kinds.length) parts.push(Prisma.sql`s.kind::text = ANY(${kinds}::text[])`)
  if (p.dateFrom) parts.push(Prisma.sql`s."occurredAt" >= ${new Date(`${p.dateFrom}T00:00:00+04:00`)}`)
  if (p.dateTo) parts.push(Prisma.sql`s."occurredAt" <= ${new Date(`${p.dateTo}T23:59:59+04:00`)}`)
  if (p.client)
    parts.push(Prisma.sql`(s."enquiryId" IN (SELECT e.id FROM ops.enquiry e WHERE e."clientId" = ${p.client}::uuid)
      OR (s.kind = 'company' AND s."recordId" = ${p.client}::uuid))`)
  if (p.supplier)
    parts.push(Prisma.sql`(
      (s.kind = 'supplier_quote' AND EXISTS (SELECT 1 FROM ops.supplier_quote x WHERE x.id = s."recordId" AND x."supplierId" = ${p.supplier}::uuid))
      OR (s.kind = 'supplier_po' AND EXISTS (SELECT 1 FROM ops.supplier_po x WHERE x.id = s."recordId" AND x."supplierId" = ${p.supplier}::uuid))
      OR (s.kind = 'supplier_rfq' AND EXISTS (SELECT 1 FROM ops.supplier_rfq_recipient x WHERE x."rfqId" = s."recordId" AND x."supplierId" = ${p.supplier}::uuid))
      OR (s.kind = 'company' AND s."recordId" = ${p.supplier}::uuid))`)
  if (p.status?.length) parts.push(Prisma.sql`st.status = ANY(${p.status}::text[])`)
  if (p.minValue !== undefined)
    parts.push(Prisma.sql`v.amount >= ${p.minValue}${p.currency ? Prisma.sql` AND v.currency = ${p.currency}` : Prisma.empty}`)
  if (!(user.role === 'owner' || user.canSeeMargins)) parts.push(Prisma.sql`NOT s.sensitive`)
  const q = p.q.trim()
  if (q) {
    const forms = lookupForms(q, parseReference(q)?.variants ?? [])
    parts.push(Prisma.sql`(s.refs && ${forms}::text[]
      OR s."searchTsv" @@ websearch_to_tsquery('simple', ${q})
      OR (length(${q}) >= 3 AND ops.immutable_array_to_string(s.refs, ' ') ILIKE ${'%' + q.replace(/[%_]/g, '') + '%'}))`)
  }
  return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`true`
}

/** Status and value of the record behind a search row (quotation, order, enquiry, invoice document). */
const LATERAL = Prisma.sql`
  LEFT JOIN LATERAL (
    SELECT CASE s.kind::text
      WHEN 'quotation' THEN (SELECT x.status::text FROM ops.quotation x WHERE x.id = s."recordId")
      WHEN 'order' THEN (SELECT x.stage::text FROM ops."order" x WHERE x.id = s."recordId")
      WHEN 'enquiry' THEN (SELECT x.stage::text FROM ops.enquiry x WHERE x.id = s."recordId")
      WHEN 'document' THEN (SELECT x.status::text FROM ops.document x WHERE x.id = s."recordId")
      WHEN 'claim' THEN (SELECT x.status::text FROM ops.claim x WHERE x.id = s."recordId")
    END AS status) st ON true
  LEFT JOIN LATERAL (
    SELECT * FROM (
      SELECT x.total::text AS amount, x.currency::text AS currency FROM ops.quotation x WHERE s.kind = 'quotation' AND x.id = s."recordId"
      UNION ALL
      SELECT x.total::text, x.currency::text FROM ops."order" x WHERE s.kind = 'order' AND x.id = s."recordId"
    ) vv LIMIT 1) v ON true`

export async function searchRecordsPage(p: SearchParams, user: OpsUser): Promise<RecordsSection> {
  const offset = Math.max(0, Number(p.cursor ?? 0) || 0)
  const where = filters(p, user)
  const q = p.q.trim()
  const rank = q
    ? Prisma.sql`(CASE WHEN s.refs && ${lookupForms(q, parseReference(q)?.variants ?? [])}::text[] THEN 10 ELSE 0 END
        + ts_rank(s."searchTsv", websearch_to_tsquery('simple', ${q})))`
    : Prisma.sql`0::float8`
  const [rows, agg] = await opsDb.$transaction([
    opsDb.$queryRaw<Row[]>(Prisma.sql`
      SELECT s.id::text, s.kind::text AS kind, s."recordId"::text AS "recordId", s.refs[1] AS ref, s.title, s."occurredAt",
             e.ref AS enquiry_ref, st.status, v.amount, v.currency,
             CASE s.kind::text
               WHEN 'order' THEN (SELECT o.ref FROM ops."order" o WHERE o.id = s."recordId")
               WHEN 'supplier_po' THEN (SELECT o.ref FROM ops.supplier_po x JOIN ops."order" o ON o.id = x."orderId" WHERE x.id = s."recordId")
               WHEN 'claim' THEN (SELECT o.ref FROM ops.claim x JOIN ops."order" o ON o.id = x."orderId" WHERE x.id = s."recordId")
             END AS order_ref,
             CASE s.kind::text
               WHEN 'company' THEN (SELECT co."isClient" FROM ops.company co WHERE co.id = s."recordId")
               WHEN 'contact' THEN (SELECT co."isClient" FROM ops.contact ct JOIN ops.company co ON co.id = ct."companyId" WHERE ct.id = s."recordId")
             END AS is_client
        FROM ops.search_document s
        LEFT JOIN ops.enquiry e ON e.id = s."enquiryId"
        ${LATERAL}
       WHERE ${where}
       ORDER BY ${rank} DESC, s."occurredAt" DESC NULLS LAST, s.id
       LIMIT ${PAGE + 1} OFFSET ${offset}`),
    opsDb.$queryRaw<Array<{ total: number; currency: string | null; sum: string | null; kinds: string[] }>>(Prisma.sql`
      SELECT count(*)::int AS total, v.currency, sum(v.amount::numeric)::text AS sum, array_agg(DISTINCT s.kind::text) AS kinds
        FROM ops.search_document s
        ${LATERAL}
       WHERE ${where}
       GROUP BY v.currency`),
  ])
  const total = agg.reduce((n, a) => n + a.total, 0)
  const kinds = [...new Set(agg.flatMap((a) => a.kinds))]
  const valued = agg.filter((a) => a.currency && a.sum)
  const noun =
    kinds.length === 1 ? `${KIND_LABEL[kinds[0]!]?.toLowerCase() ?? 'record'}${total === 1 ? '' : 's'}` : total === 1 ? 'record' : 'records'
  const money =
    valued.length === 1
      ? ` · ${valued[0]!.currency} ${groupAmount(valued[0]!.sum!, 2)}`
      : valued.length > 1
        ? ` · ${valued.map((a) => `${a.currency} ${groupAmount(a.sum!, 2)}`).join(' + ')}`
        : ''
  const page = rows.slice(0, PAGE)
  return {
    total,
    summary: `${total.toLocaleString('en-US')} ${noun}${money}`,
    nextCursor: rows.length > PAGE ? String(offset + PAGE) : null,
    rows: page.map((r) => ({
      id: r.id,
      kind: r.kind,
      kindLabel: KIND_LABEL[r.kind] ?? r.kind,
      ref: r.ref ?? '',
      title: r.title,
      date: r.occurredAt ? new Date(r.occurredAt).toISOString().slice(0, 10) : null,
      status: r.status ? r.status.replace(/_/g, ' ') : null,
      value: r.amount && r.currency ? `${r.currency} ${groupAmount(r.amount, 2)}` : null,
      href: hrefForCard(r),
    })),
  }
}

export interface EmailResult {
  id: string
  subject: string
  from: string
  date: string
  snippet: string
  mark: string | null
  href: string
}

export async function searchEmailsPage(p: SearchParams): Promise<EmailResult[]> {
  const q = p.q.trim()
  if (!q || (p.type?.length && !p.type.includes('emails'))) return []
  const role = p.mailbox === 'sales' ? 'client' : p.mailbox === 'purchase' ? 'supplier' : null
  const rows = await opsDb.$queryRaw<
    Array<{ id: string; threadId: string; subject: string | null; who: string; receivedAt: Date; snippet: string }>
  >(Prisma.sql`
    SELECT m.id::text, m."threadId"::text AS "threadId", m.subject, coalesce(m."fromName", m."fromAddress") AS who, m."receivedAt",
           ts_headline('simple', coalesce(m."bodyText", m.snippet, ''), websearch_to_tsquery('simple', ${q}),
                       'StartSel=«,StopSel=»,MaxWords=24,MinWords=8,MaxFragments=1') AS snippet
      FROM ops.mail_message m
      ${role ? Prisma.sql`JOIN ops.mailbox mb ON mb.id = m."mailboxId" AND mb.role = ${role}::ops."MailboxRole"` : Prisma.empty}
     WHERE m."searchTsv" @@ websearch_to_tsquery('simple', ${q})
       ${p.dateFrom ? Prisma.sql`AND m."receivedAt" >= ${new Date(`${p.dateFrom}T00:00:00+04:00`)}` : Prisma.empty}
       ${p.dateTo ? Prisma.sql`AND m."receivedAt" <= ${new Date(`${p.dateTo}T23:59:59+04:00`)}` : Prisma.empty}
     ORDER BY m."receivedAt" DESC
     LIMIT ${PAGE}`)
  return rows.map((m) => ({
    id: m.id,
    subject: m.subject || '(no subject)',
    from: m.who,
    date: m.receivedAt.toISOString().slice(0, 10),
    snippet: m.snippet,
    mark: /«([^»]+)»/.exec(m.snippet)?.[1] ?? null,
    href: `/mail/all/${m.threadId}`,
  }))
}

export interface AttachmentResult {
  id: string
  filename: string
  page: number
  snippet: string
  href: string
}

export async function searchAttachmentsPage(
  p: SearchParams,
  db: Pick<typeof opsDb, '$queryRaw'> = opsDb
): Promise<AttachmentResult[]> {
  const q = p.q.trim()
  if (!q || (p.type?.length && !p.type.includes('attachments'))) return []
  const rows = await db.$queryRaw<
    Array<{ id: string; filename: string; page: number; snippet: string; threadId: string | null }>
  >(Prisma.sql`
    SELECT t.id::text, f.filename, t.page,
           ts_headline('simple', t.text, websearch_to_tsquery('simple', ${q}),
                       'StartSel=«,StopSel=»,MaxWords=20,MinWords=6,MaxFragments=1') AS snippet,
           (SELECT m."threadId"::text FROM ops.mail_attachment a JOIN ops.mail_message m ON m.id = a."messageId"
             WHERE a."fileId" = t."fileId" LIMIT 1) AS "threadId"
      FROM ops.document_text t JOIN ops.stored_file f ON f.id = t."fileId"
     WHERE t."searchTsv" @@ websearch_to_tsquery('simple', ${q})
     ORDER BY t."fileId", t.page
     LIMIT ${PAGE}`)
  return rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    page: r.page,
    snippet: r.snippet,
    href: r.threadId ? `/mail/all/${r.threadId}` : '/search',
  }))
}

export interface SavedSearchRow {
  id: string
  name: string
  queryText: string
  href: string
}

export async function savedSearches(userId: string): Promise<SavedSearchRow[]> {
  const rows = await opsDb.savedSearch.findMany({
    where: { userId },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    take: 30,
    select: { id: true, name: true, queryText: true, structured: true },
  })
  return rows.map((r) => {
    const s = r.structured as { query?: string } | null
    return { id: r.id, name: r.name, queryText: r.queryText, href: `/search?${s?.query ?? ''}` }
  })
}

/** Board 211 "slow": null when the attachments search ran out of its 3 s budget (logged without the query). */
export async function searchAttachmentsOrSlow(p: SearchParams): Promise<AttachmentResult[] | null> {
  const started = Date.now()
  try {
    return await opsDb.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '3s'`
      return searchAttachmentsPage(p, tx)
    })
  } catch (e) {
    if (!/statement timeout|canceling statement/i.test(String(e))) throw e
    Sentry.addBreadcrumb({ category: 'search.slow', message: 'attachments', data: { ms: Date.now() - started } })
    return null
  }
}
