import type { ReactNode } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { T12Client } from '@indus/ops-ui/templates'
import type { ClientContact } from '../../data/client-pages'
import ClientBrandBar from './ClientBrandBar'
import ContactLine from './ContactLine'
import FreshLinkRequest from './FreshLinkRequest'
import GeneratingRefresh from './GeneratingRefresh'

export type StatePageKind = 'expired' | 'withdrawn' | 'replaced' | 'generating' | 'invalid'

export interface LinkStatePageProps {
  kind: StatePageKind
  contact: ClientContact
  /** For expired: the token, so the request names its link (verified again on the server). */
  token?: string
  /** For replaced: the revision's number and its link, when it has one. */
  replacedBy?: { number: string; url: string | null } | null
}

/**
 * Board 231: every link state is a page the client understands, never an error screen, and none shows document
 * data. Regenerated reads exactly as expired (board 232's rule). Invalid says nothing about why.
 */
export default function LinkStatePage({ kind, contact, token, replacedBy }: LinkStatePageProps) {
  const who = contact.name ?? 'Indus'
  let title: string
  let text: ReactNode
  let actions: ReactNode = null
  switch (kind) {
    case 'expired':
      title = 'This link has expired'
      text = `Links expire; the document doesn't. Ask for a fresh link and ${who} will send one.`
      actions = token ? <FreshLinkRequest token={token} /> : null
      break
    case 'replaced':
      title = 'This document was replaced'
      text = replacedBy
        ? `This document was replaced by ${replacedBy.number}.`
        : 'This document was replaced by a newer revision.'
      actions = replacedBy?.url ? (
        <Button asChild variant="navy" size="client">
          <a href={replacedBy.url}>View {replacedBy.number}</a>
        </Button>
      ) : token ? (
        <FreshLinkRequest token={token} />
      ) : null
      break
    case 'withdrawn':
      title = 'No longer available'
      text = 'This document is no longer available. Please contact Indus.'
      actions = <ContactLine contact={{ ...contact, name: null }} layout="inline" />
      break
    case 'generating':
      title = 'Preparing your PDF'
      text = 'The page is ready; the PDF will be ready in a few seconds.'
      actions = <GeneratingRefresh />
      break
    case 'invalid':
      title = 'This link is not valid'
      text = 'Check that the whole link was copied, or contact Indus.'
      actions = <ContactLine contact={{ ...contact, name: null }} layout="inline" />
      break
  }
  return (
    <div data-link-state={kind} data-built="client-state">
      <T12Client
        brandBar={<ClientBrandBar logoUrl={contact.logoUrl} email={null} phone={null} />}
        title={title}
        document={
          <div className="flex max-w-[560px] flex-col gap-5">
            <p className="text-io-ink-2 m-0 text-[15px] leading-[1.6]">{text}</p>
            {actions ? <div className="flex flex-col items-start gap-3">{actions}</div> : null}
          </div>
        }
        actions={null}
      />
    </div>
  )
}
