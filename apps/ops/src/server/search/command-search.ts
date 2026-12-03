import 'server-only'
import { lookupForms, parseReference, partKey } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../../lib/access-core'
import { hrefForCard } from './resolve-reference'

/**
 * The command bar's reads (S31-T02, board 208): records (exact refs first, then full text and trigram on refs),
 * emails (full text with a highlighted snippet), parts (by compact key) and, in a second phase, attachments (text
 * read from files). Five a group; each statement capped at 3 s. A Helper without margins never sees a sensitive
 * search row.
 */
export interface CommandHitOut {
  id: string
  title: string
  sub?: string
  href: string
  mark?: string
}

export interface CommandGroups {
  records: CommandHitOut[]
  emails: CommandHitOut[]
  parts: CommandHitOut[]
}

const LIMIT = 5

interface RecordRow {
  kind: string
  recordId: string
  ref: string | null
  title: string
  enquiry_ref: string | null
  order_ref: string | null
  is_client: boolean | null
}

const KIND_WORD: Readonly<Record<string, string>> = {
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

export async function searchRecords(q: string, user: OpsUser): Promise<CommandHitOut[]> {
  const parsed = parseReference(q)
  const forms = lookupForms(q, parsed?.variants ?? [])
  const seesSensitive = user.role === 'owner' || user.canSeeMargins
  const rows = await opsDb.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = '3s'`
    return tx.$queryRaw<RecordRow[]>(Prisma.sql`
      WITH hits AS (
        SELECT s.id, 3 AS rank FROM ops.search_document s WHERE s.refs && ${forms}::text[]
        UNION ALL
        SELECT s.id, 2 + ts_rank(s."searchTsv", websearch_to_tsquery('simple', ${q}))
          FROM ops.search_document s
         WHERE s."searchTsv" @@ websearch_to_tsquery('simple', ${q})
        UNION ALL
        SELECT s.id, ops.trgm_similarity(ops.immutable_array_to_string(s.refs, ' '), ${q.toUpperCase()})
          FROM ops.search_document s
         WHERE length(${q}) >= 3
           AND ops.immutable_array_to_string(s.refs, ' ') ILIKE ${'%' + q.replace(/[%_]/g, '') + '%'}
      ), best AS (
        SELECT id, max(rank) AS rank FROM hits GROUP BY id ORDER BY max(rank) DESC LIMIT ${LIMIT}
      )
      SELECT s.kind::text AS kind, s."recordId"::text AS "recordId", s.refs[1] AS ref, s.title,
             e.ref AS enquiry_ref,
             CASE s.kind::text
               WHEN 'order' THEN (SELECT o.ref FROM ops."order" o WHERE o.id = s."recordId")
               WHEN 'supplier_po' THEN (SELECT o.ref FROM ops.supplier_po p JOIN ops."order" o ON o.id = p."orderId" WHERE p.id = s."recordId")
               WHEN 'claim' THEN (SELECT o.ref FROM ops.claim c JOIN ops."order" o ON o.id = c."orderId" WHERE c.id = s."recordId")
             END AS order_ref,
             CASE s.kind::text
               WHEN 'company' THEN (SELECT co."isClient" FROM ops.company co WHERE co.id = s."recordId")
               WHEN 'contact' THEN (SELECT co."isClient" FROM ops.contact ct JOIN ops.company co ON co.id = ct."companyId" WHERE ct.id = s."recordId")
             END AS is_client
        FROM best b JOIN ops.search_document s ON s.id = b.id
        LEFT JOIN ops.enquiry e ON e.id = s."enquiryId"
       WHERE ${seesSensitive ? Prisma.sql`true` : Prisma.sql`NOT s.sensitive`}
       ORDER BY b.rank DESC`)
  })
  return rows.map((r) => ({
    id: `${r.kind}:${r.recordId}`,
    title: r.ref && r.ref !== r.title.toUpperCase() ? `${r.ref} · ${r.title}` : r.title,
    sub: KIND_WORD[r.kind] ?? r.kind,
    href: hrefForCard(r),
  }))
}

export async function searchEmails(q: string): Promise<CommandHitOut[]> {
  const rows = await opsDb.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = '3s'`
    return tx.$queryRaw<
      Array<{
        id: string
        threadId: string
        subject: string | null
        fromName: string | null
        fromAddress: string
        snippet: string
      }>
    >(Prisma.sql`
      SELECT m.id::text, m."threadId"::text AS "threadId", m.subject, m."fromName", m."fromAddress",
             ts_headline('simple', coalesce(m."bodyText", m.snippet, ''), websearch_to_tsquery('simple', ${q}),
                         'StartSel=«,StopSel=»,MaxWords=18,MinWords=6,MaxFragments=1') AS snippet
        FROM ops.mail_message m
       WHERE m."searchTsv" @@ websearch_to_tsquery('simple', ${q})
       ORDER BY m."receivedAt" DESC
       LIMIT ${LIMIT}`)
  })
  return rows.map((m) => {
    const mark = /«([^»]+)»/.exec(m.snippet)?.[1]
    return {
      id: m.id,
      title: m.subject || '(no subject)',
      sub: `${m.fromName ?? m.fromAddress} · ${m.snippet.replace(/[«»]/g, '')}`,
      href: `/mail/all/${m.threadId}`,
      ...(mark ? { mark } : {}),
    }
  })
}

export async function searchPartsQuick(q: string): Promise<CommandHitOut[]> {
  const key = partKey(q)
  if (key.length < 3 || !/\d/.test(key)) return []
  const rows = await opsDb.part.findMany({
    where: {
      mergedIntoId: null,
      archivedAt: null,
      OR: [
        { partNoNorm: { startsWith: key } },
        { aliases: { some: { norm: { startsWith: key } } } },
      ],
    },
    orderBy: { partNo: 'asc' },
    take: 3,
    select: { id: true, partNo: true, brand: true, description: true },
  })
  return rows.map((p) => ({
    id: p.id,
    title: [p.partNo, p.brand].filter(Boolean).join(' · '),
    ...(p.description ? { sub: p.description.slice(0, 80) } : {}),
    href: `/parts/${p.id}`,
  }))
}

/** Second phase: text read from attachments and documents. */
export async function searchAttachments(q: string): Promise<CommandHitOut[]> {
  const rows = await opsDb.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = '3s'`
    return tx.$queryRaw<
      Array<{
        fileId: string
        filename: string
        page: number
        snippet: string
        threadId: string | null
      }>
    >(
      Prisma.sql`
      SELECT DISTINCT ON (t."fileId") t."fileId"::text AS "fileId", f.filename, t.page,
             ts_headline('simple', t.text, websearch_to_tsquery('simple', ${q}),
                         'StartSel=«,StopSel=»,MaxWords=14,MinWords=5,MaxFragments=1') AS snippet,
             (SELECT m."threadId"::text FROM ops.mail_attachment a JOIN ops.mail_message m ON m.id = a."messageId"
               WHERE a."fileId" = t."fileId" LIMIT 1) AS "threadId"
        FROM ops.document_text t JOIN ops.stored_file f ON f.id = t."fileId"
       WHERE t."searchTsv" @@ websearch_to_tsquery('simple', ${q})
       ORDER BY t."fileId", t.page
       LIMIT ${LIMIT}`
    )
  })
  return rows.map((r) => ({
    id: r.fileId,
    title: r.filename,
    sub: `Page ${r.page} · ${r.snippet.replace(/[«»]/g, '')}`,
    href: r.threadId ? `/mail/all/${r.threadId}` : `/search?q=${encodeURIComponent(q)}`,
  }))
}

export async function commandSearch(q: string, user: OpsUser): Promise<CommandGroups> {
  const [records, emails, parts] = await Promise.all([
    searchRecords(q, user),
    searchEmails(q),
    searchPartsQuick(q),
  ])
  return { records, emails, parts }
}
