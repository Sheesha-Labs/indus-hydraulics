import { notFound, permanentRedirect } from 'next/navigation'
import { Suspense, type ReactNode } from 'react'
import CloseEnquiryModal from '../../../../components/enquiry/close/CloseEnquiryModal'
import TenderFormDialog from '../../../../components/tender/TenderFormDialog'
import EnquiryRail from '../../../../components/record/EnquiryRail'
import RecordCockpit from '../../../../components/record/RecordCockpit'
import StateRecordHeader, {
  RecordRailSkeleton,
  RecordStrip,
} from '../../../../components/record/StateRecordHeader'
import { getRecordHeaderState } from '../../../../data/cockpit'
import { getEnquiryCockpit } from '../../../../data/enquiry-cockpit'
import { mergedInto } from '../../../../data/link-move-merge'
import { requireOpsUser } from '../../../../lib/access'
import { enquiryRef, routeParam } from '../../../../lib/route-params'

/**
 * The enquiry cockpit (T2, 05 §6.2): RecordHeader with the eleven enquiry tabs (C8), the Assistant strip and
 * the rail, around the tab pages. S09-T01: one cached cockpit read (two statements) gives the header, the
 * strip and the rail; every tab page reading it again costs nothing. The header's primary comes from
 * resolveEnquiryHeader per tab (Questions asks for a question). A tender (C9) shows the tender header on
 * `tender/*`.
 *
 * Not an authorization boundary (CLAUDE.md §4.2): every tab page calls requireOpsUser() itself. The layout
 * reads the viewer only to choose what the header offers (a Helper has no Reopen) and to mask the rail.
 *
 * Outside production, ENQ-2026-0001 without a row is the S02 neutral fixture, so the route skeleton keeps a
 * record to render; in production an unknown ref is notFound() (board 211's "not imported" state).
 */
export default async function EnquiryLayout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ ref: string }>
}) {
  const ref = routeParam(enquiryRef, (await params).ref)
  const viewer = await requireOpsUser().catch(() => null)
  // S31-T04: a merged enquiry's links go to the enquiry it was merged into (308).
  const survivor = await mergedInto(ref)
  if (survivor) permanentRedirect(`/enquiries/${survivor}`)
  const c = await getEnquiryCockpit(ref, viewer?.role ?? 'helper', viewer?.canSeeMargins ?? false)
  if (!c) {
    const [state, tender] = [
      await getRecordHeaderState('enquiry', ref),
      await getRecordHeaderState('tender', ref),
    ]
    if (!state) notFound()
    return (
      <RecordCockpit
        header={<StateRecordHeader state={state} />}
        {...(tender ? { tenderHeader: <StateRecordHeader state={tender} /> } : {})}
        strip={<RecordStrip state={state} />}
        rail={<RecordRailSkeleton />}
        bleed={['quotation']}
        wide={['activity']}
      >
        {children}
      </RecordCockpit>
    )
  }
  const overview = c.header('overview')
  // C9: a tender shows its own header on tender/*. Not a tender: the S02 sample outside production.
  // S32: on the tender sections the header has no primary of its own (each section draws its one primary).
  const tender = c.isTender ? { ...overview, cta: null } : await getRecordHeaderState('tender', ref)
  return (
    <RecordCockpit
      header={<StateRecordHeader state={overview} />}
      {...(tender ? { tenderHeader: <StateRecordHeader state={tender} /> } : {})}
      tabHeaders={{
        questions: <StateRecordHeader state={c.header('questions')} />,
        suppliers: <StateRecordHeader state={c.header('suppliers')} />,
        rfqs: <StateRecordHeader state={c.header('rfqs')} />,
        compare: <StateRecordHeader state={c.header('compare')} />,
        deviations: <StateRecordHeader state={c.header('deviations')} />,
        pricing: <StateRecordHeader state={c.header('pricing')} />,
        quotation: <StateRecordHeader state={c.header('quotation')} />,
      }}
      strip={<RecordStrip state={overview} />}
      rail={<EnquiryRail c={c} />}
      bleed={['quotation']}
      // Overview (board 05/167), Questions (171), Suppliers (134) and RFQs (137) draw their own columns.
      // S16: Compare (148), Deviations (150) and Lines (164/169) are full width; S17: Pricing (154) draws its own rail.
      wide={[
        'activity',
        '',
        'questions',
        'suppliers',
        'rfqs',
        'compare',
        'deviations',
        'lines',
        'pricing',
        // S32: the tender sections draw their own rails (boards 172–176).
        'tender/timeline',
        'tender/requirements',
        'tender/queries',
        'tender/vendors',
        'tender/bid',
      ]}
      bareNested={['rfqs', 'suppliers', 'compare']}
    >
      {children}
      {/* S22-T05 (board 29): ?close=won|lost on any tab. */}
      <Suspense fallback={null}>
        <CloseEnquiryModal enquiryRef={ref} />
      </Suspense>
      {/* S32-T01 (board 172): ?tender=flag|edit on any tab. */}
      <Suspense fallback={null}>
        <TenderFormDialog enquiryRef={ref} />
      </Suspense>
    </RecordCockpit>
  )
}
