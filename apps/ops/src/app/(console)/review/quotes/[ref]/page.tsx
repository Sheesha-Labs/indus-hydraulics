import { notFound } from 'next/navigation'
import QuoteExceptionsPanel from '../../../../../components/review/variants/QuoteExceptionsPanel'
import { getQuoteExceptions } from '../../../../../data/quote-exceptions'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/** Board 143 · Quote mapping exceptions for one enquiry (S15-T05); the #17 Review card links here. */
export default async function ReviewQuoteExceptionsPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/review/quotes/${ref}`))
  const view = await getQuoteExceptions(routeParam(enquiryRef, ref))
  if (!view) notFound()
  return <QuoteExceptionsPanel view={view} isOwner={user.role === 'owner'} />
}
