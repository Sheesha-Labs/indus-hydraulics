import { notFound } from 'next/navigation'
import LinkMoveMerge from '../../../../../components/link/LinkMoveMerge'
import { linkPage } from '../../../../../data/link-move-merge'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 210 · Link, move and merge (S31-T04), inside the enquiry: Move email · Merge · Split (?tab=), with
 * ?message=<id> preselecting an email (Mail's "Link to…"). Merge and split are the Owner's.
 */
export default async function EnquiryLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const ref = routeParam(enquiryRef, (await params).ref)
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/link`))
  const sp = await searchParams
  const page = await linkPage(ref)
  if (!page) notFound()
  const requested = sp.tab === 'merge' || sp.tab === 'split' ? sp.tab : 'move'
  const tab = user.role === 'owner' ? requested : 'move'
  const message =
    typeof sp.message === 'string' && /^[0-9a-f-]{36}$/i.test(sp.message) ? sp.message : null
  return <LinkMoveMerge page={page} tab={tab} messageId={message} />
}
