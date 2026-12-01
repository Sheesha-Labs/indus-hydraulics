import { notFound } from 'next/navigation'
import QuoteStatesPanel from '../../../../../../components/quotes/QuoteStatesPanel'
import { getQuoteStates } from '../../../../../../data/quote-states'
import { requireOpsUser } from '../../../../../../lib/access'
import { signInFor } from '../../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../../lib/route-params'

/** Board 144 · Quote states (S15-T06): a full page under Compare. */
export default async function EnquiriesRefCompareStatesPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  await requireOpsUser().catch(signInFor(`/enquiries/${ref}/compare/states`))
  const view = await getQuoteStates(routeParam(enquiryRef, ref))
  if (!view) notFound()
  return <QuoteStatesPanel view={view} />
}
