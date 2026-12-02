import { notFound } from 'next/navigation'
import { PageHeader } from '@indus/ops-ui/shell'
import { T7Settings } from '@indus/ops-ui/templates'
import OpenHistory from '../../../../../components/sharing/OpenHistory'
import OtherDocuments from '../../../../../components/sharing/OtherDocuments'
import SharingPanel from '../../../../../components/sharing/SharingPanel'
import { getSharePage } from '../../../../../data/sharing'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { recordId, routeParam } from '../../../../../lib/route-params'

/**
 * /documents/<id>/share · Sharing controls (S18-T06, board 232; T7). Share online, the client link (copy,
 * regenerate, expiry, revoke), the open history (the only engagement signal: no tracking pixel in any email) and,
 * for an order, the other documents. Owner and Helper.
 */
export default async function DocumentsIdSharePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  await requireOpsUser().catch(signInFor(`/documents/${id}/share`))
  routeParam(recordId, id)
  const p = await getSharePage(id)
  if (!p) notFound()
  return (
    <T7Settings header={<PageHeader crumb={`${p.crumb} / ${p.number}`} title="Share online" />}>
      <div
        data-built="share-online"
        className="grid grid-cols-[minmax(0,1fr)_420px] items-start gap-5"
      >
        <div className="flex min-w-0 flex-col gap-5">
          <SharingPanel
            documentId={p.documentId}
            kind={p.kind}
            defaultOn={p.defaultOn}
            link={p.link}
          />
          <OpenHistory open={p.open} />
        </div>
        <div className="flex flex-col gap-5">
          <OtherDocuments page={p.documentId} rows={p.others} />
          <section
            aria-label="Engagement signal"
            className="bg-io-card border-io-line rounded-io-card flex flex-col gap-2 border p-5"
          >
            <h2 className="io-eyebrow m-0">Engagement signal</h2>
            <p className="text-io-ink-2 m-0 text-[13px] leading-[1.55]">
              These open events are the only engagement signal shown in Follow-up. No tracking pixel
              goes in any email.
            </p>
          </section>
        </div>
      </div>
    </T7Settings>
  )
}
