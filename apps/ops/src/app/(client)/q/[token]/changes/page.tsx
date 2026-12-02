import { notFound } from 'next/navigation'
import { T12Client } from '@indus/ops-ui/templates'
import ChangesForm from '../../../../../components/client-pages/ChangesForm'
import ClientBrandBar from '../../../../../components/client-pages/ClientBrandBar'
import LinkStatePage from '../../../../../components/client-pages/LinkStatePage'
import { getQuotationForm } from '../../../../../data/client-pages'
import { docLinkToken } from '../../../../../lib/route-params'

/**
 * /q/<token>/changes · Ask for changes (S18-T03, board 229; T12). No console session: the token is the only
 * credential, verified here and again by the action. Not offered on a superseded revision.
 */
export default async function QTokenChangesPage({
  params,
}: {
  params: Promise<{ token: string }>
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
  return (
    <div data-built="client-changes">
      <T12Client
        brandBar={
          <ClientBrandBar
            logoUrl={q.contact.logoUrl}
            email={q.contact.email}
            phone={q.contact.phone}
          />
        }
        eyebrow={q.view.number}
        title="Ask for changes"
        document={
          <ChangesForm
            token={parsed.data}
            lines={q.lines}
            maxMb={q.maxMb}
            who={q.view.preparedBy || 'Indus'}
          />
        }
        actions={null}
      />
    </div>
  )
}
