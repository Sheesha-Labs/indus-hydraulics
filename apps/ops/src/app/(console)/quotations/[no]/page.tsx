import type { Route } from 'next'
import { notFound, redirect } from 'next/navigation'
import { quotationFromSlug } from '@indus/ops-ui/format'
import { quotationHref } from '../../../../data/quotations'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'
import { quotationNo, routeParam } from '../../../../lib/route-params'

/**
 * `/quotations/Q10001-R2` → the owning enquiry's Quotation tab, or the revision's page (S23-T04; `INDUS/` is
 * dropped because a slash cannot sit in a segment). A temporary redirect: a quotation can be re-homed by a merge.
 * A well-formed number that is not here shows the not-found state.
 */
export default async function QuotationPage({ params }: { params: Promise<{ no: string }> }) {
  const { no } = await params
  await requireOpsUser().catch(signInFor(`/quotations/${no}`))
  const slug = routeParam(quotationNo, no)
  const number = quotationFromSlug(slug)
  const to = number ? await quotationHref(number) : null
  if (!to) notFound()
  redirect(to as Route)
}
