import type { Route } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Card } from '@indus/ops-ui/card'
import { DocumentPages, DocumentViewer } from '@indus/ops-ui/document'
import { RenderedEmail } from '@indus/ops-ui/mail'
import { PageHeader } from '@indus/ops-ui/shell'
import { Banner, BannerAction } from '@indus/ops-ui/status'
import { T4Review } from '@indus/ops-ui/templates'
import ReviewCardClient from '../../../../../components/review/ReviewCardClient'
import InternalEconomicsPanel from '../../../../../components/review/variants/InternalEconomicsPanel'
import { getInternalEconomics, getSendQuotation } from '../../../../../data/send-quotation'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 106 · Send client quotation (S17-T05; boards 157 and 161 states). The A4 exactly as the PDF, the cover
 * email as the client will see it in their thread, and the #20 card: checks, the locked level, Approve and send
 * (Owner only, click-only: a locked action has no ⌘↵), Edit (the composer), Reject, Later. The internal panel is
 * read separately and only for the Owner (or a Helper who may see margins). One banner at a time, most severe first.
 */
export default async function ReviewSendQuotationPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/review/quotation/${ref}`))
  const r = routeParam(enquiryRef, ref)
  const v = await getSendQuotation(r, user)
  if (!v) notFound()
  const internal = await getInternalEconomics(v.quotationId, user)
  const banner = v.state.sendFailed ? (
    <Banner tone="bad" icon="bad" title="Not sent.">
      Gmail returned “{v.state.sendFailed.reason}”. Never retried automatically after approval.
    </Banner>
  ) : v.state.renderFailed ? (
    <Banner tone="bad" icon="bad" title="The PDF could not be made.">
      The email is held and will not leave without its PDF. Undo to return the quotation to draft.
    </Banner>
  ) : v.state.salesDown ? (
    <Banner tone="warn" icon="warn" title="Waiting for sales@.">
      Connect the mailbox before a client quotation can go.
    </Banner>
  ) : v.state.unseeded ? (
    <Banner
      tone="info"
      icon="n"
      title="Not numbered yet."
      actions={<BannerAction href="/settings/numbering">Settings › Numbering</BannerAction>}
    >
      Numbering is not set up yet: confirm the next INDUS/Q in Settings › Numbering. Ops continues
      the sequence from the highest number seen anywhere.
    </Banner>
  ) : null

  return (
    <T4Review
      variant="single-approver"
      header={
        <PageHeader
          crumb={`Review / ${v.enquiryRef} · ${v.clientName}`}
          title="Send client quotation"
          meta="Client price sends are never batched or swipe-approved"
        />
      }
      {...(banner ? { banner } : {})}
      detailLabel="Quotation and cover email"
      detail={
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-5">
          <section aria-label="Quotation A4" className="flex flex-col gap-2">
            <h2 className="io-eyebrow m-0">Quotation · A4</h2>
            <DocumentViewer
              fileName={v.email?.attachments[0]?.name ?? 'quotation.pdf'}
              pageCount={1}
              caption="As the client receives it"
              actions={
                <Link
                  href={`/api/quotations/${v.quotationId}/preview` as Route}
                  target="_blank"
                  className="io-focus text-io-accent text-[12.5px]"
                >
                  Open full size ↗
                </Link>
              }
              className="w-[374px]"
            >
              <DocumentPages data={v.doc.data} letterhead={v.doc.letterhead} scale="s" />
            </DocumentViewer>
          </section>
          <section aria-label="Cover email" className="flex flex-col gap-2">
            <h2 className="io-eyebrow m-0">Cover email · in the client’s thread</h2>
            {v.email ? (
              <RenderedEmail
                subject={v.email.subject}
                from={v.email.from}
                to={v.email.to}
                {...(v.email.cc ? { cc: v.email.cc } : {})}
                time="on approval, after 5 minutes"
                body={v.email.body.split('\n\n').map((p, i) => (
                  <p key={i} className="whitespace-pre-line">
                    {p}
                  </p>
                ))}
                attachments={v.email.attachments}
              />
            ) : (
              <Card
                eyebrow="Cover email"
                text="Press Send on the Quotation tab to prepare the email."
              />
            )}
          </section>
        </div>
      }
      sideLabel="Proposal"
      side={
        <div className="flex flex-col gap-4">
          {v.card ? (
            <ReviewCardClient
              card={v.card}
              editing={false}
              editHref={`/review?card=${v.card.ref}&edit=1`}
              closeEditHref={`/review/quotation/${v.enquiryRef}`}
              conflictHref={`/review/quotation/${v.enquiryRef}`}
            />
          ) : (
            <Card
              eyebrow="Send quotation"
              text="No send card yet. Use Send on the Quotation tab."
              link={{ label: 'Quotation tab', href: `/enquiries/${v.enquiryRef}/quotation` }}
            />
          )}
          {internal ? <InternalEconomicsPanel e={internal} /> : null}
        </div>
      }
    />
  )
}
