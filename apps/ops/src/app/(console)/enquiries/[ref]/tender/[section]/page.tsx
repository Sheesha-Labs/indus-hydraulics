import { notFound } from 'next/navigation'
import Arrives from '../../../../../../components/skeleton/Arrives'
import TimelineSection from '../../../../../../components/tender/TimelineSection'
import { getRecordHeaderState } from '../../../../../../data/cockpit'
import { getTenderCockpit } from '../../../../../../data/tender'
import { requireOpsUser } from '../../../../../../lib/access'
import { signInFor } from '../../../../../../lib/page-access'
import { enquiryRef, routeParam, tenderSection } from '../../../../../../lib/route-params'

/**
 * Boards 172–176 · Tender sections (T2, tender kind, C9). S32 builds them one task at a time: the section is
 * a value of `[section]`, so one route dispatches. Only a tender has them; outside production the S02 sample
 * (ENQ-2026-0001 without a row) still renders its placeholder.
 */
export default async function EnquiriesRefTenderSectionPage({
  params,
}: {
  params: Promise<{ ref: string; section: string }>
}) {
  const { ref, section } = await params
  await requireOpsUser().catch(signInFor(`/enquiries/${ref}/tender/${section}`))
  const enquiry = routeParam(enquiryRef, ref)
  const which = routeParam(tenderSection, section)
  const c = await getTenderCockpit(enquiry)
  if (!c) {
    if (!(await getRecordHeaderState('tender', enquiry))) notFound()
    return (
      <Arrives
        sprint="S32"
        what="The tender sections appear once the enquiry is marked as a tender."
      />
    )
  }
  switch (which) {
    case 'timeline':
      return <TimelineSection c={c} />
    default:
      return (
        <Arrives
          sprint="S32"
          what="Requirements, technical queries, approved makes and the bid pack arrive later in S32."
        />
      )
  }
}
