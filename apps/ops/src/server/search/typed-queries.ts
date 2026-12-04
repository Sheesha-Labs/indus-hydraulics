import 'server-only'
import {
  formatAnswer,
  partKey,
  rfqCoverageAnswer,
  type RfqCoverageFacts,
  type AnswerRow,
  type QueryResolved,
  type TypedQuery,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../../lib/access-core'
import { getEquivalents } from '../parts/equivalents'
import { rfqCoverageFacts } from './executors/rfq-coverage'

/**
 * Running a typed query (S31-T02, board 208). One function per type, Prisma only, at most two queries and 20 rows
 * each. Names are resolved in code (a company by name or alias, trigram ≥ 0.5; a part by its compact key and,
 * when asked, its equivalents). Supplier costs and price history are cost data: a Helper without margins gets
 * `masked` and no figure. The answer sentence is written by ops-core `formatAnswer` from the rows.
 */
export interface QueryResult {
  rows: AnswerRow[]
  total?: number
  resolved: QueryResolved
  /** The query needs a figure this person may not see. */
  masked?: boolean
  /** A name matched more than one record: ask which. */
  ambiguous?: string
  sources: Array<{ ref: string; href: string }>
  /** S35-T04: the facts behind an rfq_coverage answer. */
  coverage?: RfqCoverageFacts
}

type Who = { id: string; name: string; aliases: string[] }

/** A company by name or alias: the best match at ≥ 0.5, or `ambiguous` when two are close. */
export async function resolveCompany(
  name: string,
  side: 'client' | 'supplier'
): Promise<{ company: Who | null; ambiguous: boolean }> {
  const rows = await opsDb.$queryRaw<Array<Who & { score: number }>>(Prisma.sql`
    SELECT c.id, c.name, c.aliases,
           greatest(ops.trgm_similarity(lower(c.name), lower(${name})),
                    coalesce((SELECT max(ops.trgm_similarity(lower(a), lower(${name}))) FROM unnest(c.aliases) a), 0))::float8 AS score
      FROM ops.company c
     WHERE c."archivedAt" IS NULL AND c."mergedIntoId" IS NULL
       AND ${side === 'client' ? Prisma.sql`c."isClient"` : Prisma.sql`c."isSupplier"`}
       AND greatest(ops.trgm_similarity(lower(c.name), lower(${name})),
                    coalesce((SELECT max(ops.trgm_similarity(lower(a), lower(${name}))) FROM unnest(c.aliases) a), 0)) >= 0.5
     ORDER BY score DESC, c.name
     LIMIT 2`)
  const [a, b] = rows
  if (!a) return { company: null, ambiguous: false }
  if (b && a.score - b.score < 0.05) return { company: null, ambiguous: true }
  return { company: { id: a.id, name: a.name, aliases: a.aliases }, ambiguous: false }
}

/** A part's ids (and equivalents when asked) and every spelling searched. */
async function resolvePart(
  typed: string,
  equivalents: boolean
): Promise<{ ids: string[]; forms: string[] }> {
  const key = partKey(typed)
  const parts = await opsDb.part.findMany({
    where: { OR: [{ partNoNorm: key }, { aliases: { some: { norm: key } } }], mergedIntoId: null },
    select: { id: true, partNo: true, aliases: { select: { text: true }, take: 3 } },
    take: 5,
  })
  const ids = parts.map((p) => p.id)
  const forms = [
    typed,
    key,
    ...parts.map((p) => p.partNo),
    ...parts.flatMap((p) => p.aliases.map((a) => a.text)),
  ]
  if (equivalents)
    for (const p of parts)
      for (const e of await getEquivalents(p.id))
        if (e.relation !== 'not_equivalent' && !ids.includes(e.otherId)) {
          ids.push(e.otherId)
          forms.push(e.otherPartNo)
        }
  return { ids, forms: [...new Set(forms)] }
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)
/** `{ [field]: { gte, lte } }` for a Dubai date range, or nothing. */
function inRange<F extends string>(
  field: F,
  from?: string,
  to?: string
): Partial<Record<F, { gte?: Date; lte?: Date }>> {
  if (!from && !to) return {}
  const range: { gte?: Date; lte?: Date } = {}
  if (from) range.gte = new Date(`${from}T00:00:00+04:00`)
  if (to) range.lte = new Date(`${to}T23:59:59+04:00`)
  return { [field]: range } as Partial<Record<F, { gte?: Date; lte?: Date }>>
}

const STAGES: Record<string, string[]> = {
  new: ['new', 'qualifying'],
  sourcing: ['sourcing', 'quotes_in', 'pricing'],
  quoted: ['quoted', 'negotiation'],
  won: ['won'],
  lost: ['lost', 'regretted'],
  closed: ['closed'],
}
const QUOTE_STATUS: Record<string, string[]> = {
  draft: ['draft', 'awaiting_approval', 'approved'],
  sent: ['sent', 'viewed', 'evaluating'],
  won: ['won'],
  lost: ['lost'],
  expired: ['superseded', 'cancelled'],
}
const ORDER_STAGES: Record<string, string[]> = {
  open: ['confirmed', 'advance'],
  in_production: ['production', 'inspection'],
  shipping: ['freight', 'shipped'],
  delivered: ['delivered'],
  invoiced: ['invoiced'],
  paid: ['paid', 'closed'],
}

export async function runTypedQuery(q: TypedQuery, user: OpsUser): Promise<QueryResult> {
  const seesCost = user.role === 'owner' || user.canSeeMargins
  const none: QueryResult = { rows: [], resolved: {}, sources: [] }
  const company = async (name: string | undefined, side: 'client' | 'supplier') => {
    if (!name) return { company: null, ambiguous: false, missing: false }
    const r = await resolveCompany(name, side)
    return { ...r, missing: !r.company && !r.ambiguous }
  }

  switch (q.type) {
    case 'unsupported':
      return none

    case 'rfq_coverage': {
      const r = await rfqCoverageFacts(q, resolveCompany)
      if (r.ambiguous) return { ...none, ambiguous: r.ambiguous }
      return {
        rows: [],
        resolved: r.facts.supplier?.found
          ? { supplier: { name: r.facts.supplier.name, aliases: [] } }
          : {},
        sources: r.sources,
        coverage: r.facts,
      }
    }

    case 'supplier_quotes_for_part':
    case 'price_history': {
      if (!seesCost) return { ...none, masked: true }
      const part = await resolvePart(q.part, q.includeEquivalents)
      const supplier =
        q.type === 'supplier_quotes_for_part' ? await company(q.supplier, 'supplier') : null
      if (supplier?.ambiguous)
        return {
          ...none,
          ambiguous: q.type === 'supplier_quotes_for_part' ? (q.supplier ?? '') : '',
        }
      const resolved: QueryResolved = {
        partForms: part.forms,
        ...(supplier?.company ? { supplier: supplier.company } : {}),
      }
      if (part.ids.length === 0 || supplier?.missing) return { ...none, resolved }
      const rows = await opsDb.partPriceHistory.findMany({
        where: {
          partId: { in: part.ids },
          ...(q.type === 'supplier_quotes_for_part' ? { source: 'supplier' } : {}),
          ...(supplier?.company ? { companyId: supplier.company.id } : {}),
        },
        orderBy:
          q.type === 'supplier_quotes_for_part' && q.sort === 'cheapest'
            ? [{ unitPriceAed: 'asc' }]
            : [{ observedOn: 'desc' }],
        take: q.limit,
        select: {
          ref: true,
          observedOn: true,
          unitPrice: true,
          currency: true,
          companyId: true,
          enquiryId: true,
          source: true,
        },
      })
      const names = new Map(
        (
          await opsDb.company.findMany({
            where: { id: { in: rows.map((r) => r.companyId).filter((x): x is string => !!x) } },
            select: { id: true, name: true },
          })
        ).map((c) => [c.id, c.name])
      )
      return {
        resolved,
        rows: rows.map((r) => ({
          ref: r.ref ?? '',
          title: r.source,
          who: r.companyId ? (names.get(r.companyId) ?? null) : null,
          date: day(r.observedOn),
          amount: r.currency ? { value: r.unitPrice.toFixed(2), currency: r.currency } : null,
        })),
        sources: rows
          .filter((r) => r.ref)
          .map((r) => ({ ref: r.ref!, href: `/parts?q=${encodeURIComponent(q.part)}` })),
      }
    }

    case 'quotations': {
      const client = await company(q.client, 'client')
      if (client.ambiguous) return { ...none, ambiguous: q.client ?? '' }
      const resolved: QueryResolved = client.company ? { client: client.company } : {}
      if (client.missing) return { ...none, resolved }
      const where: Prisma.QuotationWhereInput = {
        number: { not: null },
        ...(client.company ? { enquiry: { clientId: client.company.id } } : {}),
        ...(q.status?.length
          ? { status: { in: q.status.flatMap((s) => QUOTE_STATUS[s] ?? []) as never } }
          : {}),
        ...(q.minValue ? { currency: q.minValue.currency, total: { gte: q.minValue.amount } } : {}),
        ...inRange('sentAt', q.dateFrom, q.dateTo),
      }
      const [rows, total] = await opsDb.$transaction([
        opsDb.quotation.findMany({
          where,
          orderBy: { sentAt: { sort: 'desc', nulls: 'last' } },
          take: q.limit,
          select: {
            number: true,
            total: true,
            currency: true,
            sentAt: true,
            status: true,
            enquiry: { select: { ref: true, client: { select: { name: true } } } },
          },
        }),
        opsDb.quotation.count({ where }),
      ])
      return {
        resolved,
        total,
        rows: rows.map((r) => ({
          ref: r.number!,
          title: r.status,
          who: r.enquiry.client?.name ?? null,
          date: day(r.sentAt),
          amount: { value: r.total.toFixed(2), currency: r.currency },
        })),
        sources: rows.map((r) => ({
          ref: r.number!,
          href: `/enquiries/${r.enquiry.ref}/quotation`,
        })),
      }
    }

    case 'enquiries': {
      const client = await company(q.client, 'client')
      if (client.ambiguous) return { ...none, ambiguous: q.client ?? '' }
      const resolved: QueryResolved = client.company ? { client: client.company } : {}
      if (client.missing) return { ...none, resolved }
      const where: Prisma.EnquiryWhereInput = {
        mergedIntoId: null,
        ...(client.company ? { clientId: client.company.id } : {}),
        ...(q.stage?.length
          ? { stage: { in: q.stage.flatMap((s) => STAGES[s] ?? []) as never } }
          : {}),
        ...inRange('receivedAt', q.dateFrom, q.dateTo),
        ...(q.trade
          ? {
              tradeGroups: {
                some: { trade: { name: { contains: q.trade, mode: 'insensitive' } } },
              },
            }
          : {}),
      }
      const [rows, total] = await opsDb.$transaction([
        opsDb.enquiry.findMany({
          where,
          orderBy: { receivedAt: 'desc' },
          take: q.limit,
          select: { ref: true, title: true, receivedAt: true, client: { select: { name: true } } },
        }),
        opsDb.enquiry.count({ where }),
      ])
      return {
        resolved,
        total,
        rows: rows.map((r) => ({
          ref: r.ref,
          title: r.title,
          who: r.client?.name ?? null,
          date: day(r.receivedAt),
        })),
        sources: rows.map((r) => ({ ref: r.ref, href: `/enquiries/${r.ref}` })),
      }
    }

    case 'orders': {
      const client = await company(q.client, 'client')
      if (client.ambiguous) return { ...none, ambiguous: q.client ?? '' }
      const resolved: QueryResolved = client.company ? { client: client.company } : {}
      if (client.missing) return { ...none, resolved }
      const where: Prisma.OrderWhereInput = {
        ...(client.company ? { clientId: client.company.id } : {}),
        ...(q.stage?.length
          ? { stage: { in: q.stage.flatMap((s) => ORDER_STAGES[s] ?? []) as never } }
          : {}),
        ...(q.late
          ? {
              requiredDeliveryDate: { lt: new Date() },
              stage: { notIn: ['delivered', 'invoiced', 'paid', 'closed', 'cancelled'] },
            }
          : {}),
      }
      const [rows, total] = await opsDb.$transaction([
        opsDb.order.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: q.limit,
          select: {
            ref: true,
            stage: true,
            createdAt: true,
            total: true,
            currency: true,
            client: { select: { name: true } },
          },
        }),
        opsDb.order.count({ where }),
      ])
      return {
        resolved,
        total,
        rows: rows.map((r) => ({
          ref: r.ref,
          title: r.stage,
          who: r.client.name,
          date: day(r.createdAt),
          amount: { value: r.total.toFixed(2), currency: r.currency },
          extra: r.stage.replace('_', ' '),
        })),
        sources: rows.map((r) => ({ ref: r.ref, href: `/orders/${r.ref}` })),
      }
    }

    case 'supplier_rfqs': {
      const supplier = await company(q.supplier, 'supplier')
      if (supplier.ambiguous) return { ...none, ambiguous: q.supplier ?? '' }
      const resolved: QueryResolved = supplier.company ? { supplier: supplier.company } : {}
      if (supplier.missing) return { ...none, resolved }
      const where: Prisma.SupplierRfqRecipientWhereInput = {
        ...(supplier.company ? { supplierId: supplier.company.id } : {}),
        ...(q.awaitingReplyDays !== undefined
          ? {
              status: { in: ['sent', 'opened', 'no_reply', 'auto_reply'] },
              sentAt: { lte: new Date(Date.now() - q.awaitingReplyDays * 86_400_000) },
            }
          : {}),
        ...(q.trade
          ? { rfq: { tradeGroup: { trade: { name: { contains: q.trade, mode: 'insensitive' } } } } }
          : {}),
      }
      const [rows, total] = await opsDb.$transaction([
        opsDb.supplierRfqRecipient.findMany({
          where,
          orderBy: { sentAt: { sort: 'desc', nulls: 'last' } },
          take: q.limit,
          select: {
            sentAt: true,
            status: true,
            supplier: { select: { name: true } },
            rfq: { select: { ref: true, enquiry: { select: { ref: true } } } },
          },
        }),
        opsDb.supplierRfqRecipient.count({ where }),
      ])
      return {
        resolved,
        total,
        rows: rows.map((r) => ({
          ref: r.rfq.ref,
          title: r.status,
          who: r.supplier.name,
          date: day(r.sentAt),
          extra: r.status.replace('_', ' '),
        })),
        sources: rows.map((r) => ({
          ref: r.rfq.ref,
          href: `/enquiries/${r.rfq.enquiry.ref}/rfqs`,
        })),
      }
    }

    case 'invoices': {
      const client = await company(q.client, 'client')
      if (client.ambiguous) return { ...none, ambiguous: q.client ?? '' }
      const resolved: QueryResolved = client.company ? { client: client.company } : {}
      if (client.missing) return { ...none, resolved }
      const where: Prisma.ClientInvoiceWhereInput = {
        number: { not: null },
        ...(client.company ? { clientId: client.company.id } : {}),
        ...(q.overdue ? { status: 'overdue' } : { status: { notIn: ['draft', 'void'] } }),
        ...inRange('issuedAt', q.dateFrom, q.dateTo),
      }
      const [rows, total] = await opsDb.$transaction([
        opsDb.clientInvoice.findMany({
          where,
          orderBy: { issuedAt: { sort: 'desc', nulls: 'last' } },
          take: q.limit,
          select: {
            number: true,
            amountDue: true,
            currency: true,
            dueAt: true,
            client: { select: { name: true } },
            order: { select: { ref: true } },
          },
        }),
        opsDb.clientInvoice.count({ where }),
      ])
      return {
        resolved,
        total,
        rows: rows.map((r) => ({
          ref: r.number!,
          title: 'invoice',
          who: r.client.name,
          date: day(r.dueAt),
          amount: { value: r.amountDue.toFixed(2), currency: r.currency },
        })),
        sources: rows.map((r) => ({ ref: r.number!, href: `/orders/${r.order.ref}/invoices` })),
      }
    }

    case 'suppliers_for': {
      const part = q.part ? await resolvePart(q.part, true) : null
      const where: Prisma.CompanyWhereInput = {
        isSupplier: true,
        archivedAt: null,
        mergedIntoId: null,
        ...(q.country ? { country: q.country } : {}),
        ...(q.trade
          ? {
              lineCards: {
                some: {
                  status: 'active',
                  trade: { name: { contains: q.trade, mode: 'insensitive' } },
                },
              },
            }
          : {}),
        ...(part
          ? {
              supplierQuotes: {
                some: {
                  lines: {
                    some: {
                      partId: {
                        in: part.ids.length ? part.ids : ['00000000-0000-0000-0000-000000000000'],
                      },
                    },
                  },
                },
              },
            }
          : {}),
      }
      const [rows, total] = await opsDb.$transaction([
        opsDb.company.findMany({
          where,
          orderBy: { name: 'asc' },
          take: q.limit,
          select: { id: true, name: true, country: true },
        }),
        opsDb.company.count({ where }),
      ])
      return {
        resolved: part ? { partForms: part.forms } : {},
        total,
        rows: rows.map((r) => ({ ref: r.name, title: 'supplier', extra: r.country })),
        sources: rows.map((r) => ({ ref: r.name, href: `/suppliers/${r.id}` })),
      }
    }
  }
}

/** The sentence, or the honest refusal for masked or ambiguous results. */
export function answerFor(q: TypedQuery, r: QueryResult): string {
  if (r.masked) return 'Prices and margins are hidden for your role.'
  if (r.ambiguous !== undefined)
    return `Which ${r.ambiguous || 'one'}? More than one record matches that name.`
  if (q.type === 'rfq_coverage' && r.coverage) return rfqCoverageAnswer(r.coverage)
  return formatAnswer(q, r.rows, r.total)
}
