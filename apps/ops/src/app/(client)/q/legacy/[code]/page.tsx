import { notFound } from 'next/navigation'
import { Banner } from '@indus/ops-ui/status'
import { T12Client } from '@indus/ops-ui/templates'
import ClientBrandBar from '../../../../../components/client-pages/ClientBrandBar'
import ClientQuotationTable from '../../../../../components/client-pages/ClientQuotationTable'
import ClientSections from '../../../../../components/client-pages/ClientSections'
import ClientTotals from '../../../../../components/client-pages/ClientTotals'
import ContactLine from '../../../../../components/client-pages/ContactLine'
import LinkStatePage from '../../../../../components/client-pages/LinkStatePage'
import { getLegacyQuotation } from '../../../../../data/client-pages'
import { legacyQuoteCode, routeParam } from '../../../../../lib/route-params'
import { legacyOpenAllowed, recordLegacyOpen } from '../../../../../server/documents/legacy-quote'

/**
 * /q/legacy/<code> · an old website quotation link (S21-T07, ADR-16; T12, responsive). The website redirects
 * `/quote/<RFQ code>?token=` here with the token unchanged; no console session is read, the token is the only
 * credential (verified with the website's secret). Shows the imported quotation with the client columns and its
 * stored PDF; no Accept or Ask for changes (the reply goes to the email it came with). A bad or expired token is
 * the "This link has expired" state, never a 404 that would confirm a code exists. Rate limited per address and
 * per code. The layout sets noindex and no-referrer; the proxy sets private, no-store.
 */
export default async function QLegacyCodePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>
  searchParams: Promise<{ token?: string }>
}) {
  const { code } = await params
  routeParam(legacyQuoteCode, code)
  const { token } = await searchParams
  if (!(await legacyOpenAllowed(code))) notFound()
  const q = await getLegacyQuotation(code, token ?? null)
  if (!('view' in q)) return <LinkStatePage kind="expired" contact={q.contact} />
  await recordLegacyOpen(q.record, 'page')
  const view = q.view
  const attention = view.preparedFor.attention
  const pdfHref = `/api/client/legacy/${encodeURIComponent(code)}/pdf?token=${encodeURIComponent(token ?? '')}`
  return (
    <div data-built="client-legacy-quotation" data-link-state={q.state}>
      <T12Client
        brandBar={
          <ClientBrandBar
            logoUrl={q.contact.logoUrl}
            email={q.contact.email}
            phone={q.contact.phone}
          />
        }
        banner={
          q.replacedBy ? (
            <div className="px-4 pt-6 lg:px-14">
              <Banner tone="warn">This quotation was replaced by {q.replacedBy.number}.</Banner>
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
            </p>
            <ClientQuotationTable table={view.table} />
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <ClientSections sections={view.sections} validityNote={view.validityNote} />
              <ClientTotals totals={view.totals} />
            </div>
            <div className="lg:hidden">
              <ContactLine contact={q.contact} layout="inline" />
            </div>
          </>
        }
        actions={
          <div className="flex flex-col gap-3">
            {q.pdf ? (
              <a
                href={pdfHref}
                className="io-focus rounded-io-ctl border-io-stroke bg-io-card text-io-ink hover:bg-io-paper inline-flex h-11 items-center justify-center border px-4 text-[13.5px] font-medium"
              >
                Download PDF
              </a>
            ) : null}
            <p className="text-io-ink-2 m-0 text-[13.5px] leading-[1.55]">
              To accept or change this quotation, reply to the email it came with
              {q.contact.email ? (
                <>
                  {' '}
                  or write to{' '}
                  <a
                    className="text-io-accent io-focus rounded-io-tag underline"
                    href={`mailto:${q.contact.email}`}
                  >
                    {q.contact.email}
                  </a>
                </>
              ) : null}
              .
            </p>
            <div className="hidden lg:block">
              <ContactLine contact={q.contact} layout="stack" />
            </div>
          </div>
        }
      />
    </div>
  )
}
