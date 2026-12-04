import 'server-only'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'

/** The enquiry id for a ref, read before any transaction opens (one pooled connection, ADR-04). */
export async function opsDbReadEnquiryId(ref: string): Promise<string> {
  const e = await opsDb.enquiry.findUnique({ where: { ref }, select: { id: true } })
  if (!e) throw new SafeError('That enquiry is not here.')
  return e.id
}
