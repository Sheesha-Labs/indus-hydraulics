import type { Route } from 'next'
import { notFound } from 'next/navigation'
import { Card } from '@indus/ops-ui/card'
import { ButtonLink } from '@indus/ops-ui/controls'
import { DocumentPages, DocumentViewer } from '@indus/ops-ui/document'
import { T5Document } from '@indus/ops-ui/templates'
import QuotationSide from '../../../../../components/quotation/QuotationSide'
import QuotationStateBanner from '../../../../../components/quotation/QuotationStateBanner'
import PoCheckView from '../../../../../components/enquiry/po-check/PoCheckView'
import SendPanel from '../../../../../components/quotation/SendPanel'
import { getQuotationTab } from '../../../../../data/quotation-tab'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { loadPoCheck } from '../../../../../server/orders/po-check/load'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 156 · Quotation tab (T5 Document on well, S17-T03): the INDUS/Q quotation in the Estimate layout, paginated
 * as the PDF is, and the Owner's side column (VAT, header, lines without a price, terms, deviations, Preview PDF).
 * A Helper sees the A4 only: it is client-facing content.
 */
export default async function EnquiriesRefQuotationPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/quotation`))
  const r = routeParam(enquiryRef, ref)
  // S22-T04 (board 69): ?po=<poCheckId> is the PO check of a client PO against this quotation.
  const po = (await searchParams).po
  const poId = typeof po === 'string' && /^[0-9a-f-]{36}$/i.test(po) ? po : null
  if (poId) {
    const check = await loadPoCheck(poId)
    if (!check || check.enquiryRef !== r) notFound()
    return (
      <PoCheckView
        s={check}
        isOwner={user.role === 'owner'}
        canSeeMargins={user.role === 'owner' || user.canSeeMargins}
      />
    )
  }
  const v = await getQuotationTab(r, user)
  if (!v) notFound()
  if (v === 'none')
    return (
      <T5Document
        well={
          <div data-built="quotation" className="flex w-full items-start justify-center p-6">
            <Card
              eyebrow="Quotation"
              title="Not priced yet"
              text="The quotation is built from Pricing: a margin per line from your history, then VAT, header and terms here."
            >
              <div>
                <ButtonLink variant="secondary" href={`/enquiries/${r}/pricing` as Route}>
                  Go to Pricing
                </ButtonLink>
              </div>
            </Card>
          </div>
        }
        side={<Card eyebrow="Checks and cover email" text="Price the quotation first." />}
      />
    )
  return (
    <T5Document
      well={
        <div data-built="quotation" className="contents">
          <DocumentViewer
            fileName={v.fileName}
            pageCount={v.pageCount}
            caption={v.status === 'draft' ? 'A4 · draft' : 'A4'}
            className="h-full w-full"
          >
            <DocumentPages data={v.data} letterhead={v.letterhead} scale="m" />
          </DocumentViewer>
        </div>
      }
      sideLabel="VAT, header, lines and terms"
      side={
        v.side ? (
          <div className="flex flex-col gap-3.5">
            <QuotationStateBanner
              states={v.states}
              enquiryRef={v.enquiryRef}
              quotationId={v.quotationId}
              version={v.version}
            />
            <SendPanel enquiryRef={v.enquiryRef} sendCard={v.sendCard} />
            <QuotationSide v={v} side={v.side} />
          </div>
        ) : (
          <Card
            eyebrow="Quotation"
            text="The quotation is the Owner’s to price and send. This is what the client will receive."
          />
        )
      }
    />
  )
}
