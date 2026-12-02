import type { Route } from 'next'
import { notFound } from 'next/navigation'
import { ButtonLink } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { T7Settings } from '@indus/ops-ui/templates'
import AssistantTimeline from '../../../../../components/intake/AssistantTimeline'
import WebsiteSubmissionPane from '../../../../../components/intake/WebsiteSubmissionPane'
import { getWebsiteSubmission } from '../../../../../data/website-submissions'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { recordId, routeParam } from '../../../../../lib/route-params'

/**
 * /mail/website/<submissionId> · Website RFQ arriving (S19-T03, board 233): the submission as the visitor sent
 * it, the lines with their catalogue link and history, and what the Assistant did with it. The one primary
 * action opens the enquiry.
 */
const NEXT =
  'Same as any enquiry: trade groups and RFQs (134), compare (148), pricing and quotation (154).'

export default async function MailWebsiteSubmissionPage({
  params,
}: {
  params: Promise<{ submissionId: string }>
}) {
  const { submissionId } = await params
  await requireOpsUser().catch(signInFor(`/mail/website/${submissionId}`))
  routeParam(recordId, submissionId)
  const s = await getWebsiteSubmission(submissionId)
  if (!s) notFound()
  return (
    <T7Settings
      header={
        <PageHeader
          crumb="Mail / sales@ · Website"
          title={s.title}
          chip={{ label: 'Website', tone: 'acc' }}
          actions={
            s.enquiry ? (
              <ButtonLink href={`/enquiries/${s.enquiry.ref}` as Route} variant="secondary">
                Open {s.enquiry.ref}
              </ButtonLink>
            ) : null
          }
        />
      }
    >
      <div
        data-built="website-submission"
        className="grid grid-cols-[minmax(0,1fr)_400px] items-start gap-5"
      >
        <WebsiteSubmissionPane s={s} />
        <AssistantTimeline
          entries={s.timeline}
          next={s.enquiry && s.status !== 'spam' ? NEXT : null}
        />
      </div>
    </T7Settings>
  )
}
