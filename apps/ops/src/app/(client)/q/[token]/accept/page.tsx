import { notFound } from 'next/navigation'
import { T12Client } from '@indus/ops-ui/templates'
import AcceptFlow from '../../../../../components/client-pages/AcceptFlow'
import ClientBrandBar from '../../../../../components/client-pages/ClientBrandBar'
import LinkStatePage from '../../../../../components/client-pages/LinkStatePage'
import { getQuotationForm } from '../../../../../data/client-pages'
import { docLinkToken } from '../../../../../lib/route-params'

/**
 * /q/<token>/accept · Accept this quotation (S18-T03, board 229; T12). No console session: the token is the only
 * credential, verified here and again by every step's action. A link that is not live shows its state page; a
 * superseded revision is never accepted. `?done=1` is the thank-you after a confirmed acceptance (no data in it).
 */
export default async function QTokenAcceptPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ done?: string }>
}) {
  const { token } = await params
  const parsed = docLinkToken.safeParse(token)
  if (!parsed.success) notFound()
  const q = await getQuotationForm(parsed.data)
  if (q.state === 'invalid') notFound()
  if (q.state === 'expired' || q.state === 'regenerated')
    return <LinkStatePage kind="expired" contact={q.contact} token={parsed.data} />
  if (q.state === 'withdrawn' || !q.view)
    return <LinkStatePage kind="withdrawn" contact={q.contact} />
  if (q.state === 'replaced')
    return (
      <LinkStatePage
        kind="replaced"
        contact={q.contact}
        token={parsed.data}
        replacedBy={q.replacedBy}
      />
    )
  const done = (await searchParams).done === '1'
  const brand = (
    <ClientBrandBar logoUrl={q.contact.logoUrl} email={q.contact.email} phone={q.contact.phone} />
  )
  if (done)
    return (
      <div data-built="client-accept-done">
        <T12Client
          brandBar={brand}
          eyebrow={`Accept ${q.view.number}`}
          title="Thank you"
          document={
            <div className="flex max-w-[560px] flex-col gap-3 text-[15px] leading-[1.6]">
              <p className="m-0">
                We’ll confirm within one working day with an order acknowledgement.
              </p>
              {q.contact.email ? (
                <p className="text-io-ink-2 m-0">
                  You can also email your PO to {q.contact.email}.
                </p>
              ) : null}
            </div>
          }
          actions={null}
        />
      </div>
    )
  return (
    <div data-built="client-accept">
      <T12Client
        brandBar={brand}
        eyebrow={`Accept ${q.view.number}`}
        title="Accept this quotation"
        document={
          <AcceptFlow
            token={parsed.data}
            number={q.view.number}
            salesEmail={q.contact.email}
            maxMb={q.maxMb}
            deliveryPrefill={q.deliveryPrefill}
          />
        }
        actions={null}
      />
    </div>
  )
}
