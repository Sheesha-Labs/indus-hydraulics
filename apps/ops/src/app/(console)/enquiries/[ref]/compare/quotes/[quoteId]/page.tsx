import { notFound } from 'next/navigation'
import { z } from 'zod'
import CapturedQuoteView from '../../../../../../../components/quotes/CapturedQuoteView'
import RevisionDiff from '../../../../../../../components/quotes/RevisionDiff'
import { getCapturedQuote, getRevision } from '../../../../../../../data/quotes'
import { requireOpsUser } from '../../../../../../../lib/access'
import { signInFor } from '../../../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../../../lib/route-params'

/**
 * Board 142 · Captured quote (S15-T04), and board 145 when `?v=2` compares it with the version it superseded
 * (S15-T06). A full page under Compare (the cockpit leaves compare/* bare).
 */
export default async function EnquiriesRefCompareQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string; quoteId: string }>
  searchParams: Promise<{ v?: string }>
}) {
  const { ref, quoteId } = await params
  const { v } = await searchParams
  const user = await requireOpsUser().catch(
    signInFor(`/enquiries/${ref}/compare/quotes/${quoteId}`)
  )
  routeParam(enquiryRef, ref)
  if (!z.uuid().safeParse(quoteId).success) notFound()
  if (v && v !== '1') {
    const rev = await getRevision(quoteId)
    if (rev && rev.enquiryRef === ref)
      return <RevisionDiff view={rev} isOwner={user.role === 'owner'} />
  }
  const view = await getCapturedQuote(quoteId)
  if (!view || view.enquiryRef !== ref) notFound()
  return <CapturedQuoteView view={view} isOwner={user.role === 'owner'} />
}
