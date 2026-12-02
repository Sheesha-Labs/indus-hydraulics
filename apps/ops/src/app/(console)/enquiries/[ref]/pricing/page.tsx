import { notFound } from 'next/navigation'
import { Card, Note } from '@indus/ops-ui/card'
import { Tag } from '@indus/ops-ui/status'
import BuildQuotationButton from '../../../../../components/pricing/BuildQuotationButton'
import JudgementForm from '../../../../../components/pricing/JudgementForm'
import PricingControls from '../../../../../components/pricing/PricingControls'
import { PricingTableFull, PricingTableSell } from '../../../../../components/pricing/PricingTable'
import ReviewCardClient from '../../../../../components/review/ReviewCardClient'
import { getPricing, getPricingCards } from '../../../../../data/pricing'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 154 · Pricing (T2, S17-T02): the global margin slider with the floor, the currency and the rounding; a
 * line per enquiry line with landed cost, the margin (suggested value dashed beside it), unit sell, total and the
 * last price to this client; Why? per line; the #19 cards (one "Below floor" card for the whole quotation); and the
 * rail: Totals (landed, sell, gross profit, margin on sell, markup on cost), Cash need, Rounding. A Helper without
 * "can see margins" sees sell prices only, from a type without cost fields. ?why=<line no> opens Why?.
 */
export default async function EnquiriesRefPricingPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<{ why?: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/pricing`))
  const r = routeParam(enquiryRef, ref)
  const why = Number((await searchParams).why)
  const view = await getPricing(r, user, Number.isInteger(why) && why > 0 ? why : null)
  if (!view) notFound()
  const isOwner = user.role === 'owner'

  if (view === 'none')
    return (
      <div data-built="pricing" className="flex max-w-[640px] flex-col gap-4 p-6">
        <Card
          eyebrow="Pricing"
          title="No quotation yet"
          text="Price every line from the sources picked on Compare: landed cost to the delivery point, a margin from your history and the rounding rule. Nothing reaches the client until you send it."
        >
          {isOwner ? (
            <BuildQuotationButton enquiryRef={r} />
          ) : (
            <p className="text-io-ink-3 text-[12.5px]">Only the Owner prices a quotation.</p>
          )}
        </Card>
      </div>
    )

  if (view.view === 'sell')
    return (
      <div data-built="pricing" className="flex flex-col gap-4 p-6">
        <p className="text-io-ink-2 text-[12.5px]">
          Sell prices in {view.currency}. The Owner prices the quotation.
        </p>
        <PricingTableSell lines={view.lines} />
        <Card
          eyebrow={`Totals · ${view.currency}`}
          pairs={[
            { label: 'Sub total', value: view.totals.subtotal },
            { label: 'VAT', value: view.totals.vat },
            { label: 'Total', value: view.totals.total },
          ]}
        />
      </div>
    )

  const cards = await getPricingCards(view.quotationId, user)
  const reviewHref = (c: string, edit = false) => `/review?card=${c}${edit ? '&edit=1' : ''}`
  return (
    <div
      data-built="pricing"
      className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-5 p-6"
    >
      <div className="flex min-w-0 flex-col gap-4">
        <PricingControls
          enquiryRef={r}
          version={view.version}
          globalPct={view.globalPct}
          floorPct={view.floorPct}
          hardMinPct={view.hardMinPct}
          currency={view.currency}
          currencies={view.currencies}
          rounding={view.rounding}
        />
        <PricingTableFull
          enquiryRef={r}
          version={view.version}
          currency={view.currency}
          lines={view.lines}
          editable={isOwner}
        />
        {view.why ? (
          <Card eyebrow={view.why.title} text={view.why.text}>
            <div className="flex justify-end">
              <Tag kind="assistant">Assistant</Tag>
            </div>
          </Card>
        ) : null}
        {cards.map((card) => (
          <ReviewCardClient
            key={card.id}
            card={card}
            editing={false}
            editHref={reviewHref(card.ref, true)}
            closeEditHref={`/enquiries/${r}/pricing`}
            conflictHref={reviewHref(card.ref)}
          />
        ))}
      </div>
      <aside aria-label="Totals and cash" className="flex flex-col gap-4">
        <Card
          eyebrow="Totals · AED"
          pairs={[
            { label: 'Landed cost', value: `AED ${view.internal.landedAed}` },
            { label: 'Sell', value: `AED ${view.internal.sellAed}` },
            { label: 'Gross profit', value: `AED ${view.internal.grossProfitAed}` },
            { label: 'Margin', value: view.internal.marginPct },
            { label: 'Markup', value: view.internal.markupPct },
          ]}
        />
        <Card
          eyebrow={`Quotation · ${view.currency}`}
          pairs={[
            { label: 'Sub total', value: view.totals.subtotal },
            { label: 'VAT', value: view.totals.vat },
            { label: 'Total', value: view.totals.total },
          ]}
        />
        {view.internal.cashNeed ? (
          <Note tone="warn" title="Cash need">
            <p className="text-io-ink text-[15px] font-medium">
              Supplier advances due before the client pays: AED {view.internal.cashNeed.aed}
            </p>
            <p className="text-io-ink-2 mt-2 text-[12.5px]">{view.internal.cashNeed.sentence}.</p>
          </Note>
        ) : null}
        {isOwner ? (
          <JudgementForm
            enquiryRef={r}
            quotationId={view.quotationId}
            lines={view.lines
              .filter((l) => l.status === 'priced')
              .map((l) => ({
                enquiryLineId: l.enquiryLineId,
                no: l.no,
                description: l.description,
              }))}
          />
        ) : null}
        <Note tone="plain" title="Rounding">
          <p className="text-io-ink-2 text-[12.5px]">{view.rounding.note}</p>
        </Note>
      </aside>
    </div>
  )
}
