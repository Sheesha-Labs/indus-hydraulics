import { notFound } from 'next/navigation'
import { T12Client } from '@indus/ops-ui/templates'
import ClientBrandBar from '../../../../components/client-pages/ClientBrandBar'
import ContactLine from '../../../../components/client-pages/ContactLine'
import LinkStatePage from '../../../../components/client-pages/LinkStatePage'
import OrderStatusSteps from '../../../../components/client-pages/OrderStatusSteps'
import { getPublicOrderStatus } from '../../../../data/client-pages'
import { docLinkToken } from '../../../../lib/route-params'
import { recordOpenAfterResponse } from '../../../../server/documents/opens'

/**
 * /s/<token> · where the order stands (S18-T04, board 230; T12). Off by default: without a live link it is "No
 * longer available". The order's stage, the latest update KB wrote for the client and its shared documents; never a
 * supplier, factory or forwarder. No console session is read.
 */
export default async function STokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const parsed = docLinkToken.safeParse(token)
  if (!parsed.success) notFound()
  const o = await getPublicOrderStatus(parsed.data)
  if (o.state === 'invalid') notFound()
  if (o.state === 'expired' || o.state === 'regenerated')
    return <LinkStatePage kind="expired" contact={o.contact} token={parsed.data} />
  if (o.state !== 'active' || !o.ref) return <LinkStatePage kind="withdrawn" contact={o.contact} />
  await recordOpenAfterResponse(o.record)
  return (
    <div data-built="client-order-status">
      <T12Client
        brandBar={
          <ClientBrandBar
            logoUrl={o.contact.logoUrl}
            email={o.contact.email}
            phone={o.contact.phone}
          />
        }
        eyebrow="Order status"
        title={`Your order ${o.ref}`}
        document={
          <div className="flex flex-col gap-5">
            <OrderStatusSteps steps={o.steps} />
            {o.latest ? (
              <p className="bg-io-fill rounded-io-ctl m-0 px-4 py-3 text-[14px]">
                <strong className="font-semibold">Latest · {o.latest.at}</strong> · {o.latest.text}
              </p>
            ) : null}
            {o.documents.length ? (
              <ul
                aria-label="Documents"
                className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-[14px]"
              >
                {o.documents.map((d) => (
                  <li key={d.url}>
                    <a
                      className="io-focus rounded-io-tag text-io-accent hover:underline"
                      href={d.url}
                    >
                      {d.label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
            <ContactLine contact={o.contact} layout="inline" />
          </div>
        }
        actions={null}
      />
    </div>
  )
}
