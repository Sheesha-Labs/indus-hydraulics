import { notFound } from 'next/navigation'
import ValidityFxPanel from '../../../../../../components/quotes/ValidityFxPanel'
import { getValidityFx } from '../../../../../../data/quotes-validity'
import { requireOpsUser } from '../../../../../../lib/access'
import { signInFor } from '../../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../../lib/route-params'

/** Board 146 · Validity and FX (S15-T02): a full page under Compare (the cockpit leaves compare/* bare). */
export default async function EnquiriesRefCompareValidityPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/compare/validity`))
  const view = await getValidityFx(routeParam(enquiryRef, ref))
  if (!view) notFound()
  return <ValidityFxPanel view={view} isOwner={user.role === 'owner'} today={view.today} />
}
