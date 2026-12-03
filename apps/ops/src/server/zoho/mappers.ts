import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { CompanyForZoho, EstimateContext, VatTreatment } from '@indus/ops-core'
import { toClientSafeQuotation } from '../documents/mappers'

/**
 * Ops records → the inputs of the pure Zoho payload builders (S20-T01). The quotation goes through the same
 * ClientSafe mapper as its PDF, so no supplier, cost or margin can reach Zoho; a company is read without any
 * bank field (bank details are never synced, 08 §4.6).
 */
export async function companyForZoho(companyId: string): Promise<CompanyForZoho | null> {
  const c = await opsDb.company.findUnique({
    where: { id: companyId },
    select: {
      name: true,
      legalName: true,
      isClient: true,
      isSupplier: true,
      country: true,
      trn: true,
      website: true,
      primaryDomain: true,
      domains: true,
      contacts: {
        where: { archivedAt: null },
        orderBy: [{ isPreferred: 'desc' }, { createdAt: 'asc' }],
        take: 10,
        select: { name: true, email: true, phone: true, isPreferred: true },
      },
    },
  })
  if (!c) return null
  const domains = [...new Set([c.primaryDomain, ...c.domains].filter((d): d is string => !!d))]
  return {
    name: c.legalName || c.name,
    domains,
    trn: c.trn,
    country: c.country,
    kind: c.isClient || !c.isSupplier ? 'customer' : 'vendor',
    website: c.website,
    contacts: c.contacts.map((p) => {
      const [first, ...rest] = (p.name ?? '').trim().split(/\s+/)
      return {
        ...(first ? { firstName: first } : {}),
        ...(rest.length ? { lastName: rest.join(' ') } : {}),
        ...(p.email ? { email: p.email } : {}),
        ...(p.phone ? { phone: p.phone } : {}),
        primary: p.isPreferred,
      }
    }),
  }
}

/** The Zoho customer id of a company, from the company row or the object map. */
export async function zohoCustomerIdFor(companyId: string | null): Promise<string | null> {
  if (!companyId) return null
  const c = await opsDb.company.findUnique({
    where: { id: companyId },
    select: { zohoContactId: true },
  })
  if (c?.zohoContactId) return c.zohoContactId
  const m = await opsDb.zohoObjectMap.findUnique({
    where: {
      opsType_opsId_zohoModule: { opsType: 'company', opsId: companyId, zohoModule: 'contacts' },
    },
    select: { zohoId: true },
  })
  return m?.zohoId ?? null
}

/** The estimate context of a quotation: its Zoho customer, the tax mapping (board 205) and the locked rate. */
export async function estimateContextFor(quotationId: string): Promise<{
  number: string | null
  clientId: string | null
  version: number
  ctx: EstimateContext
}> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: { number: true, clientId: true, currency: true, fxRateToAed: true, version: true },
  })
  const [customerId, taxes] = await Promise.all([
    zohoCustomerIdFor(q.clientId),
    opsDb.zohoMapping.findMany({
      where: { object: 'tax_rate', localKey: { in: ['standard', 'zero_rated'] } },
      select: { localKey: true, zohoId: true },
    }),
  ])
  const taxIds: Partial<Record<VatTreatment, string>> = {}
  for (const t of taxes) taxIds[t.localKey as VatTreatment] = t.zohoId
  return {
    number: q.number,
    clientId: q.clientId,
    version: q.version,
    ctx: {
      customerId: customerId ?? '',
      taxIds,
      ...(q.currency !== 'AED' && q.fxRateToAed ? { exchangeRate: q.fxRateToAed.toString() } : {}),
    },
  }
}

export async function quotationForZoho(quotationId: string) {
  return toClientSafeQuotation(quotationId)
}
