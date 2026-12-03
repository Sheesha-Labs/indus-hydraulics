import 'server-only'
import type { $Enums } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import type { Tx } from '../types'

/** The record origin and company source an import source writes (ADR-10: these never cause an external effect). */
export function originOf(source: $Enums.ImportSource): $Enums.RecordOrigin {
  return source === 'zoho_books'
    ? 'zoho'
    : source === 'legacy_admin'
      ? 'legacy_admin'
      : 'history_import'
}
export function companySourceOf(source: $Enums.ImportSource): $Enums.CompanySource {
  return source === 'zoho_books'
    ? 'zoho'
    : source === 'legacy_admin'
      ? 'legacy_admin'
      : 'history_import'
}

/**
 * The live company a candidate key points at: an accepted company candidate of this job (domain:, person:,
 * public.accounts:, public.suppliers:, zoho.contact:), or an existing company with that domain.
 */
export async function companyFor(
  tx: Tx,
  jobId: string,
  key: string | null | undefined
): Promise<string | null> {
  if (!key) return null
  const c = await tx.importCandidate.findFirst({
    where: {
      jobId,
      entity: 'company',
      sourceKey: key,
      status: { in: ['accepted', 'merged', 'fixed'] },
      targetId: { not: null },
    },
    select: { targetId: true },
  })
  if (c?.targetId) return c.targetId
  if (key.startsWith('domain:')) {
    const d = key.slice(7)
    const hit = await tx.company.findFirst({
      where: { OR: [{ primaryDomain: d }, { domains: { has: d } }], mergedIntoId: null },
      select: { id: true },
    })
    return hit?.id ?? null
  }
  return null
}

/** Enquiries reference clients: the client must be in the directory first (board 118 before 119). */
export async function requireClient(
  tx: Tx,
  jobId: string,
  key: string | null | undefined
): Promise<string | null> {
  if (!key) return null
  const id = await companyFor(tx, jobId, key)
  if (!id) throw new SafeError('Accept the client on the Companies tab first.')
  return id
}

/**
 * The ref of an imported enquiry. A legacy code already shaped ENQ-YYYY-NNNN and free is kept; everything else takes
 * the next number of a reserved block per year (ENQ-<year>-900001 …), far above the live sequence, so history never
 * consumes the numbers new enquiries use. (decision, S20-T05)
 */
export async function importedEnquiryRef(
  tx: Tx,
  year: number,
  legacyCode?: string | null
): Promise<string> {
  if (legacyCode && /^ENQ-\d{4}-\d{4,}$/.test(legacyCode)) {
    const taken = await tx.enquiry.findUnique({ where: { ref: legacyCode }, select: { id: true } })
    if (!taken) return legacyCode
  }
  const prefix = `ENQ-${year}-9`
  const top = await tx.enquiry.findFirst({
    where: { ref: { startsWith: prefix } },
    orderBy: { ref: 'desc' },
    select: { ref: true },
  })
  const next = top ? Number(top.ref.slice(prefix.length)) + 1 : 1
  return `${prefix}${String(next).padStart(5, '0')}`
}
