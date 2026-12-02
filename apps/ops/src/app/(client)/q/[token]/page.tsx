import { notFound } from 'next/navigation'
import { Banner } from '@indus/ops-ui/status'
import { T12Client } from '@indus/ops-ui/templates'
import ClientActions from '../../../../components/client-pages/ClientActions'
import ClientBrandBar from '../../../../components/client-pages/ClientBrandBar'
import ClientQuotationTable from '../../../../components/client-pages/ClientQuotationTable'
import ClientSections from '../../../../components/client-pages/ClientSections'
import ClientTotals from '../../../../components/client-pages/ClientTotals'
import ContactLine from '../../../../components/client-pages/ContactLine'
import LinkStatePage from '../../../../components/client-pages/LinkStatePage'
import { getPublicQuotation } from '../../../../data/client-pages'
import { docLinkToken } from '../../../../lib/route-params'
import { recordOpenAfterResponse } from '../../../../server/documents/opens'

/**
 * /q/<token> · the online quotation (S18-T02, board 228; T12, responsive). No console session is read: the signed
 * link token is the only credential and the link row decides the state (board 231). The page renders the ISSUED
 * quotation snapshot with the client columns only (C36), the validity printed without a countdown, Accept, Ask for
 * changes and the issued PDF. The open is recorded after the response, never with a pixel (C39).
 */
export default async function QTokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const parsed = docLinkToken.safeParse(token)
  if (!parsed.success) notFound()
  const q = await getPublicQuotation(parsed.data)
  if (q.state === 'invalid') notFound()
  if (q.state === 'expired' || q.state === 'regenerated')
    return <LinkStatePage kind="expired" contact={q.contact} token={parsed.data} />
  if (q.state === 'withdrawn') return <LinkStatePage kind="withdrawn" contact={q.contact} />
  // Approved, its PDF still being rendered: the state page refreshes itself until the issued file is stored.
  if (q.state === 'generating') return <LinkStatePage kind="generating" contact={q.contact} />
  const view = q.view
  if (!view) return <LinkStatePage kind="generating" contact={q.contact} />
  await recordOpenAfterResponse(q.record)
  const replaced = q.state === 'replaced'
  const attention = view.preparedFor.attention
  return (
    <div data-built="client-quotation" data-link-state={q.state}>
      <T12Client
        brandBar={
          <ClientBrandBar
            logoUrl={q.contact.logoUrl}
            email={q.contact.email}
            phone={q.contact.phone}
          />
        }
        banner={
          replaced ? (
            <div className="px-4 pt-6 lg:px-14">
              <Banner
                tone="warn"
                actions={
                  q.replacedBy?.url ? (
                    <a className="io-focus rounded-io-tag underline" href={q.replacedBy.url}>
                      View {q.replacedBy.number}
                    </a>
                  ) : null
                }
              >
                {q.replacedBy
                  ? `This document was replaced by ${q.replacedBy.number}.`
                  : 'This document was replaced by a newer revision.'}
              </Banner>
            </div>
          ) : undefined
        }
        eyebrow={`Quotation · ${view.date}`}
        title={`Quotation ${view.number}`}
        document={
          <>
            <p className="text-io-ink-2 m-0 text-[14px]">
              Prepared for{' '}
              <strong className="text-io-ink font-semibold">{view.preparedFor.company}</strong>
              {attention ? ` · Attn: ${attention}` : ''}
              {view.preparedBy ? ` · Prepared by ${view.preparedBy}` : ''}
            </p>
            <ClientQuotationTable table={view.table} />
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <ClientSections sections={view.sections} validityNote={view.validityNote} />
              <div className="flex flex-col gap-3">
                <ClientTotals totals={view.totals} />
                {view.validUntil ? (
                  <p data-part="valid-until" className="text-io-ink-2 m-0 px-3 text-[13.5px]">
                    Valid until {view.validUntil}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="lg:hidden">
              <ContactLine contact={q.contact} layout="inline" />
            </div>
          </>
        }
        actions={<ClientActions token={parsed.data} canAccept={!replaced} contact={q.contact} />}
      />
    </div>
  )
}
