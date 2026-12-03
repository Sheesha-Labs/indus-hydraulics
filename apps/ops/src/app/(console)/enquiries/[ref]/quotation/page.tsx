import type { Route } from 'next'
import { notFound } from 'next/navigation'
import { Card } from '@indus/ops-ui/card'
import { ButtonLink } from '@indus/ops-ui/controls'
import { DocumentPages, DocumentViewer } from '@indus/ops-ui/document'
import { T5Document } from '@indus/ops-ui/templates'
import QuotationSide from '../../../../../components/quotation/QuotationSide'
import QuotationStateBanner from '../../../../../components/quotation/QuotationStateBanner'
import PoCheckView from '../../../../../components/enquiry/po-check/PoCheckView'
import RevisionForm from '../../../../../components/enquiry/revision/RevisionForm'
import RevisionImpact from '../../../../../components/enquiry/revision/RevisionImpact'
import ReviseQuotationButton from '../../../../../components/quotation/revision/ReviseQuotationButton'
import PartialPanel from '../../../../../components/quotation/partial/PartialPanel'
import ValidityPanel from '../../../../../components/quotation/validity/ValidityPanel'
import SendPanel from '../../../../../components/quotation/SendPanel'
import { getQuotationTab } from '../../../../../data/quotation-tab'
import { getRevisionForm } from '../../../../../data/revision'
import { getPartialPanel } from '../../../../../data/partial'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { loadPoCheck } from '../../../../../server/orders/po-check/load'
import { loadRevision } from '../../../../../server/enquiry/revision/service'
import { validityView } from '../../../../../server/quotation/validity'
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
  const sp = await searchParams
  // S23-T01 (board 24): ?revision=new records the client's revision; ?revision=R<n> shows its impact.
  const revision = typeof sp.revision === 'string' ? sp.revision : null
  if (revision === 'new') {
    const f = await getRevisionForm(r)
    if (!f) notFound()
    return (
      <div data-built="revision-form" className="mx-auto w-full max-w-[920px] px-6 py-5">
        <RevisionForm
          enquiryRef={f.enquiryRef}
          enquiryId={f.enquiryId}
          quotationNumber={f.quotationNumber}
          lines={f.lines}
          groups={f.groups}
        />
      </div>
    )
  }
  if (revision && /^R\d{1,3}$/.test(revision)) {
    const v = await loadRevision(r, revision)
    if (!v) notFound()
    return <RevisionImpact v={v} showUnchanged={sp.all === '1'} />
  }
  // S23-T03 (board 158): ?mode=partial sends the priced lines now and the rest later.
  if (sp.mode === 'partial') {
    const p = await getPartialPanel(r)
    if (!p || !p.toFollow.length) notFound()
    return <PartialPanel p={p} />
  }
  // S22-T04 (board 69): ?po=<poCheckId> is the PO check of a client PO against this quotation.
  const po = sp.po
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
  const toFollow = v.side?.unpriced.filter((u) => u.status === 'price_to_follow').length ?? 0
  // S23-T05 (board 65): supplier prices that lapse before ours, and FX drift (the Owner's side column).
  const validity = v.side ? await validityView(v.quotationId) : null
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
            {validity ? (
              <ValidityPanel
                v={validity}
                isOwner={user.role === 'owner'}
                today={validity.today}
              />
            ) : null}
            {['sent', 'viewed', 'evaluating'].includes(v.status) ? (
              <Card
                eyebrow="Client changes"
                text="The client changed quantities or lines? Record their revision to see who must re-quote."
              >
                <div>
                  <ButtonLink
                    variant="secondary"
                    href={`/enquiries/${v.enquiryRef}/quotation?revision=new` as Route}
                  >
                    Record client revision
                  </ButtonLink>
                </div>
              </Card>
            ) : null}
            {v.status === 'draft' && toFollow ? (
              <Card
                eyebrow="Lines without a price"
                text={`${toFollow} line${toFollow === 1 ? '' : 's'} will print “Price to follow”.`}
              >
                <div>
                  <ButtonLink
                    variant="secondary"
                    href={`/enquiries/${v.enquiryRef}/quotation?mode=partial` as Route}
                  >
                    Send now, rest later
                  </ButtonLink>
                </div>
              </Card>
            ) : null}
            {['sent', 'viewed', 'evaluating'].includes(v.status) && user.role === 'owner' ? (
              <Card
                eyebrow="Revise"
                text="A discount, an alternative or a correction: a revision keeps the number and adds -R2."
              >
                <ReviseQuotationButton enquiryRef={v.enquiryRef} quotationId={v.quotationId} />
              </Card>
            ) : null}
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
