import 'server-only'
import { PrismaClient } from '@indus/ops-db'
import { z } from 'zod'
import { env } from '../../../lib/env'

/**
 * The old website admin's tables, read once for the history import (S20-T02b, 07-map-repo-infra §4.2). The ONLY
 * module that reads them: through the temporary role ops_import (SELECT on the listed tables, two connections at
 * most, 30 s statement timeout; dropped in S21), one connection opened inside a stage step and closed at the end of
 * it. The SQL is fixed text per table (no input but the keyset id and the page size). Rows are checked with Zod.
 */
export const LEGACY_TABLES = [
  'accounts',
  'account_contacts',
  'enquiries',
  'enquiry_lines',
  'rfqs',
  'rfq_lines',
  'quotes',
  'quote_lines',
  'suppliers',
  'supplier_contacts',
  'supplier_offers',
  'supplier_offer_lines',
  'callback_leads',
] as const
export type LegacyTable = (typeof LEGACY_TABLES)[number]

const iso = z
  .union([z.date(), z.string()])
  .transform((v) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString()))
const isoN = iso.nullable()
const dec = z.union([z.string(), z.number()]).transform((v) => String(v))
const decN = dec.nullable()
const str = z.string()
const strN = z.string().nullable()

const SELECT: Record<LegacyTable, { cols: string; parent?: string; schema: z.ZodType }> = {
  accounts: {
    cols: `"id", "code", "legalName", "displayName", "region", "taxId", "createdAt", "updatedAt"`,
    schema: z.object({
      id: str,
      code: str,
      legalName: str,
      displayName: str,
      region: strN,
      taxId: strN,
      createdAt: iso,
      updatedAt: iso,
    }),
  },
  account_contacts: {
    cols: `"id", "accountId", "email", "firstName", "lastName", "phone", "role"::text AS "role", "isActive"`,
    parent: 'accountId',
    schema: z.object({
      id: str,
      accountId: str,
      email: str,
      firstName: str,
      lastName: str,
      phone: strN,
      role: strN,
      isActive: z.boolean(),
    }),
  },
  enquiries: {
    cols: `"id", "code", "title", "bidNo", "sourceRef", "status"::text AS "status", "accountId", "createdAt"`,
    schema: z.object({
      id: str,
      code: str,
      title: str,
      bidNo: strN,
      sourceRef: strN,
      status: strN,
      accountId: strN,
      createdAt: iso,
    }),
  },
  enquiry_lines: {
    cols: `"id", "enquiryId", "position", "description", "partNumber", "qty"::text AS "qty", "unit"`,
    parent: 'enquiryId',
    schema: z.object({
      id: str,
      enquiryId: str,
      position: z.number(),
      description: str,
      partNumber: strN,
      qty: strN,
      unit: strN,
    }),
  },
  rfqs: {
    cols: `"id", "code", "accountId", "subject", "status"::text AS "status", "currency"::text AS "currency", "submittedAt", "createdAt"`,
    schema: z.object({
      id: str,
      code: str,
      accountId: str,
      subject: strN,
      status: strN,
      currency: strN,
      submittedAt: isoN,
      createdAt: iso,
    }),
  },
  rfq_lines: {
    cols: `"id", "rfqId", "productId", "requestedQty", "position"`,
    parent: 'rfqId',
    schema: z.object({
      id: str,
      rfqId: str,
      productId: str,
      requestedQty: z.number(),
      position: z.number(),
    }),
  },
  quotes: {
    cols: `"id", "code", "enquiryId", "rfqId", "revision", "total"::text AS "total", "currency"::text AS "currency", "sentAt", "acceptedAt", "declinedAt", "expiresAt", "pdfMediaId"`,
    schema: z.object({
      id: str,
      code: str,
      enquiryId: strN,
      rfqId: strN,
      revision: z.number(),
      total: dec,
      currency: str,
      sentAt: isoN,
      acceptedAt: isoN,
      declinedAt: isoN,
      expiresAt: isoN,
      pdfMediaId: strN,
    }),
  },
  quote_lines: {
    cols: `"id", "quoteId", "position", "description", "qty"::text AS "qty", "unitPrice"::text AS "unitPrice"`,
    parent: 'quoteId',
    schema: z.object({
      id: str,
      quoteId: str,
      position: z.number(),
      description: str,
      qty: dec,
      unitPrice: dec,
    }),
  },
  suppliers: {
    cols: `"id", "name", "domain", "website", "country", "kind"::text AS "kind", "status"::text AS "status", "createdAt", "updatedAt"`,
    schema: z.object({
      id: str,
      name: str,
      domain: strN,
      website: strN,
      country: strN,
      kind: strN,
      status: strN,
      createdAt: iso,
      updatedAt: iso,
    }),
  },
  supplier_contacts: {
    cols: `"id", "supplierId", "name", "role", "email", "phone", "evidenceUrl", "verifiedAt"`,
    parent: 'supplierId',
    schema: z.object({
      id: str,
      supplierId: str,
      name: strN,
      role: strN,
      email: strN,
      phone: strN,
      evidenceUrl: strN,
      verifiedAt: isoN,
    }),
  },
  supplier_offers: {
    cols: `"id", "enquiryId", "supplierId", "supplierName", "currency", "incoterm", "decimalConvention", "receivedAt"`,
    schema: z.object({
      id: str,
      enquiryId: str,
      supplierId: strN,
      supplierName: str,
      currency: strN,
      incoterm: strN,
      decimalConvention: strN,
      receivedAt: iso,
    }),
  },
  supplier_offer_lines: {
    cols: `"id", "offerId", "enquiryLineId", "position", "description", "unitPrice"::text AS "unitPrice", "qty"::text AS "qty", "moq"::text AS "moq", "leadTimeDays", "sourceQuote"`,
    parent: 'offerId',
    schema: z.object({
      id: str,
      offerId: str,
      enquiryLineId: strN,
      position: z.number(),
      description: str,
      unitPrice: decN,
      qty: decN,
      moq: decN,
      leadTimeDays: z.number().nullable(),
      sourceQuote: strN,
    }),
  },
  callback_leads: {
    cols: `"id", "createdAt", "name", "email", "phoneE164", "category", "description", "status"::text AS "status"`,
    schema: z.object({
      id: str,
      createdAt: iso,
      name: str,
      email: str,
      phoneE164: str,
      category: strN,
      description: strN,
      status: strN,
    }),
  },
}

export interface LegacyReader {
  page<T>(table: LegacyTable, afterId: string | null, limit: number): Promise<T[]>
  children<T>(table: LegacyTable, parentIds: readonly string[]): Promise<T[]>
  count(table: LegacyTable): Promise<number>
  /** The highest INDUS/Q-looking code in quotes and the old counters' rows (evidence only, 06 §5.1). */
  counters(): Promise<Array<{ scope: string; year: number; value: number }>>
  /** Media rows for quote PDFs: id → storagePath. */
  media(ids: readonly string[]): Promise<
    Array<{
      id: string
      storagePath: string
      mimeType: string
      bytes: number
      originalFilename: string
    }>
  >
  productSkus(
    ids: readonly string[]
  ): Promise<Array<{ id: string; sku: string | null; title: string | null }>>
}

/** Fixed identifiers only: the schema name is a constant ('public', or a test schema). */
function ident(schema: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('bad schema')
  return `"${schema}"`
}

export function legacyReader(db: PrismaClient, schema = 'public'): LegacyReader {
  const s = ident(schema)
  const parse = <T>(table: LegacyTable, rows: unknown[]) =>
    rows.map((r) => SELECT[table].schema.parse(r) as T)
  return {
    async page<T>(table: LegacyTable, afterId: string | null, limit: number) {
      const t = SELECT[table]
      const rows = await db.$queryRawUnsafe<unknown[]>(
        `SELECT ${t.cols} FROM ${s}."${table}" WHERE ($1::text IS NULL OR "id" > $1::text) ORDER BY "id" LIMIT $2`,
        afterId,
        Math.min(Math.max(limit, 1), 500)
      )
      return parse<T>(table, rows)
    },
    async children<T>(table: LegacyTable, parentIds: readonly string[]) {
      const t = SELECT[table]
      if (!t.parent || !parentIds.length) return []
      const rows = await db.$queryRawUnsafe<unknown[]>(
        `SELECT ${t.cols} FROM ${s}."${table}" WHERE "${t.parent}" = ANY($1::text[]) ORDER BY "id"`,
        [...parentIds]
      )
      return parse<T>(table, rows)
    },
    async count(table: LegacyTable) {
      const r = await db.$queryRawUnsafe<Array<{ n: bigint }>>(
        `SELECT count(*)::bigint AS n FROM ${s}."${table}"`
      )
      return Number(r[0]?.n ?? 0)
    },
    async counters() {
      const r = await db
        .$queryRawUnsafe<Array<{ scope: string; year: number; value: number }>>(
          `SELECT "scope", "year", "value" FROM ${s}."counters" ORDER BY "scope", "year"`
        )
        .catch(() => [])
      return r
    },
    async media(ids: readonly string[]) {
      if (!ids.length) return []
      return db.$queryRawUnsafe(
        `SELECT "id", "storagePath", "mimeType", "bytes", "originalFilename" FROM ${s}."media" WHERE "id" = ANY($1::text[])`,
        [...ids]
      )
    },
    async productSkus(ids: readonly string[]) {
      if (!ids.length) return []
      return db.$queryRawUnsafe(
        `SELECT "id", "sku", "title" FROM ${s}."products" WHERE "id" = ANY($1::text[])`,
        [...ids]
      )
    },
  }
}

/**
 * Open the legacy connection for one step and close it after, whatever happens. Null when the role is not
 * configured (the source card says so and the stage part is skipped).
 */
export async function withLegacy<T>(
  fn: (r: LegacyReader) => Promise<T>,
  opts: { url?: string; schema?: string } = {}
): Promise<T | null> {
  const url = opts.url ?? env().OPS_IMPORT_DATABASE_URL
  if (!url) return null
  const db = new PrismaClient({ datasourceUrl: url })
  try {
    return await fn(legacyReader(db, opts.schema))
  } finally {
    await db.$disconnect()
  }
}
