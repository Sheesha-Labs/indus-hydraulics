import { notFound } from 'next/navigation'
import { Button } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import { T12Client } from '@indus/ops-ui/templates'
import ClientBrandBar from '../../../../components/client-pages/ClientBrandBar'
import ClientFacts from '../../../../components/client-pages/ClientFacts'
import ContactLine from '../../../../components/client-pages/ContactLine'
import LinkStatePage from '../../../../components/client-pages/LinkStatePage'
import PaymentAdviceUpload from '../../../../components/client-pages/PaymentAdviceUpload'
import { getPublicDocument } from '../../../../data/client-pages'
import { docLinkToken } from '../../../../lib/route-params'
import { recordOpenAfterResponse } from '../../../../server/documents/opens'

/**
 * /d/<token> · an order document online (S18-T04, board 230; T12): order acknowledgement, proforma, tax invoice or
 * delivery note, from its ISSUED snapshot, with the issued PDF. No console session is read. Never a supplier,
 * factory or forwarder. A proforma lets the client upload a payment advice, which only ever becomes an unverified
 * document for Indus to check against Zoho.
 */
export default async function DTokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const parsed = docLinkToken.safeParse(token)
  if (!parsed.success) notFound()
  const d = await getPublicDocument(parsed.data)
  if (d.state === 'invalid') notFound()
  if (d.state === 'expired' || d.state === 'regenerated')
    return <LinkStatePage kind="expired" contact={d.contact} token={parsed.data} />
  if (d.state === 'withdrawn') return <LinkStatePage kind="withdrawn" contact={d.contact} />
  if (d.state === 'replaced')
    return (
      <LinkStatePage
        kind="replaced"
        contact={d.contact}
        token={parsed.data}
        replacedBy={d.replacedBy}
      />
    )
  if (!d.view) return <LinkStatePage kind="generating" contact={d.contact} />
  await recordOpenAfterResponse(d.record)
  const v = d.view
  const pdf =
    d.state === 'generating' ? null : (
      <Button asChild variant="secondary" size="client">
        <a href={`/api/client/pdf/${parsed.data}`} rel="nofollow">
          Download PDF
        </a>
      </Button>
    )
  const facts =
    v.kind === 'proforma_invoice' && d.bank.length
      ? [...v.facts, ...d.bank.map((line, i) => ({ label: i === 0 ? 'Bank' : '', value: line }))]
      : v.facts
  return (
    <div data-built="client-document" data-doc-kind={v.kind}>
      <T12Client
        brandBar={
          <ClientBrandBar logoUrl={d.contact.logoUrl} email={null} phone={null} action={pdf} />
        }
        eyebrow={v.eyebrow}
        title={v.number}
        document={
          <div className="flex max-w-[560px] flex-col gap-4">
            <p className="text-io-ink-2 m-0 text-[14px]">{v.subline}</p>
            {d.status ? (
              <span>
                <Chip tone={d.status === 'Paid' ? 'ok' : 'warn'} label={d.status} />
              </span>
            ) : null}
            <ClientFacts facts={facts} />
            {v.reference ? (
              <p className="bg-io-fill rounded-io-ctl m-0 px-4 py-3 text-[14px]">
                Use reference <strong className="font-semibold">{v.reference}</strong>
              </p>
            ) : null}
            {v.kind === 'proforma_invoice' ? (
              <PaymentAdviceUpload token={parsed.data} maxMb={d.maxMb} />
            ) : null}
            {v.note ? <p className="text-io-ink-2 m-0 text-[14px]">{v.note}</p> : null}
            <ContactLine contact={d.contact} layout="inline" />
          </div>
        }
        actions={null}
      />
    </div>
  )
}
