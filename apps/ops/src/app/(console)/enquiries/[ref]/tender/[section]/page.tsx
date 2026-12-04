import { EmptyState } from '@indus/ops-ui/states'
import { Banner } from '@indus/ops-ui/status'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import BidSection from '../../../../../../components/tender/BidSection'
import QueriesSection from '../../../../../../components/tender/QueriesSection'
import RequirementsSection from '../../../../../../components/tender/RequirementsSection'
import TimelineSection from '../../../../../../components/tender/TimelineSection'
import VendorsSection from '../../../../../../components/tender/VendorsSection'
import { getRecordHeaderState } from '../../../../../../data/cockpit'
import { getTenderCockpit } from '../../../../../../data/tender'
import { getTenderBanner } from '../../../../../../data/tender-banner'
import { getTenderBid } from '../../../../../../data/tender-bid'
import { getTenderQueries } from '../../../../../../data/tender-queries'
import { getTenderRequirements } from '../../../../../../data/tender-requirements'
import { getTenderVendors } from '../../../../../../data/tender-vendors'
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
  searchParams,
}: {
  params: Promise<{ ref: string; section: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref, section } = await params
  const sp = await searchParams
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/tender/${section}`))
  const enquiry = routeParam(enquiryRef, ref)
  const which = routeParam(tenderSection, section)
  const c = await getTenderCockpit(enquiry)
  if (!c) {
    if (!(await getRecordHeaderState('tender', enquiry))) notFound()
    return (
      <EmptyState
        title="Not a tender"
        text="The tender sections appear once the enquiry is marked as a tender (Mark as tender in the enquiry’s side panel)."
        align="left"
      />
    )
  }
  // S32-T06 (board 177): one banner under the tender header, most severe first (C23).
  const banner = await getTenderBanner(enquiry)
  const withBanner = (node: ReactNode) => (
    <div className="flex flex-col gap-4">
      {banner ? (
        <Banner tone={banner.tone} title={banner.title}>
          {banner.text}
          {banner.more ? ` +${banner.more} more` : ''}
        </Banner>
      ) : null}
      {node}
    </div>
  )
  switch (which) {
    case 'timeline':
      return withBanner(<TimelineSection c={c} />)
    case 'requirements': {
      const v = await getTenderRequirements(enquiry)
      if (!v) notFound()
      return withBanner(
        <RequirementsSection
          v={v}
          reviewHref={`/review?record=${encodeURIComponent(`enquiry:${c.enquiry.id}`)}`}
          editable={!!user && ['preparing', 'clarification_requested'].includes(c.tender.status)}
        />
      )
    }
    case 'queries': {
      const v = await getTenderQueries(enquiry)
      if (!v) notFound()
      const tq = typeof sp.tq === 'string' && /^TQ-\d{2,}$/.test(sp.tq) ? sp.tq : null
      return withBanner(
        <QueriesSection
          v={v}
          selectedRef={tq}
          editable={!!user && ['preparing', 'clarification_requested'].includes(c.tender.status)}
        />
      )
    }
    case 'vendors': {
      const v = await getTenderVendors(enquiry)
      if (!v) notFound()
      const check =
        typeof sp.check === 'string' && /^[0-9a-f-]{36}$/.test(sp.check) ? sp.check : null
      return withBanner(
        <VendorsSection
          v={v}
          selectedId={check}
          editable={!!user && ['preparing', 'clarification_requested'].includes(c.tender.status)}
        />
      )
    }
    case 'bid': {
      const v = await getTenderBid(enquiry)
      if (!v) notFound()
      return withBanner(<BidSection v={v} isOwner={user?.role === 'owner'} />)
    }
  }
}
