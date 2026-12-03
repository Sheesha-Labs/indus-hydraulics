import type { Route } from 'next'
import { Card } from '@indus/ops-ui/card'
import { paginate } from '@indus/ops-core'
import { ButtonLink } from '@indus/ops-ui/controls'
import { DocumentPages, DocumentViewer } from '@indus/ops-ui/document'
import { EmptyState } from '@indus/ops-ui/states'
import { Chip } from '@indus/ops-ui/status'
import { T5Document } from '@indus/ops-ui/templates'
import RevisionSettings, {
  REASON_LABEL,
} from '../../../../../../components/quotation/revision/RevisionSettings'
import { getRevisionPage } from '../../../../../../data/quotation-revision'
import { requireOpsUser } from '../../../../../../lib/access'
import { signInFor } from '../../../../../../lib/page-access'
import { enquiryRef, quotationRev, routeParam } from '../../../../../../lib/route-params'

/**
 * Board 159 · Quotation revisions (S23-T02, T5 inside the T2 cockpit): one revision of the quotation as the client
 * receives it, with "Revision n — supersedes R<n-1> dated …", the reason and the changes computed from both
 * quotations' lines. A draft revision is sent from the Quotation tab's send card (#20, the Owner's).
 */
export default async function EnquiriesRefQuotationRevPage({
  params,
}: {
  params: Promise<{ ref: string; rev: string }>
}) {
  const { ref, rev } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/quotation/${rev}`))
  const r = routeParam(enquiryRef, ref)
  const label = routeParam(quotationRev, rev)
  const v = await getRevisionPage(r, label)
  if (!v)
    return (
      <div data-built="quotation-revision" className="p-6">
        <EmptyState
          title={`No ${label} yet`}
          text="A revision is drafted from a sent quotation: by a client revision, or by hand on the Quotation tab."
          align="left"
        />
      </div>
    )
  const draft = v.status === 'draft' || v.status === 'awaiting_approval'
  const previous = `R${Number(v.label.slice(1)) - 1}`
  return (
    <T5Document
      well={
        <div data-built="quotation-revision" className="contents">
          <DocumentViewer
            fileName={`${v.doc.data.no.replace(/\//g, '-')}.pdf`}
            pageCount={paginate(v.doc.data).length}
            caption={draft ? 'A4 · draft' : 'A4'}
            className="h-full w-full"
          >
            <DocumentPages data={v.doc.data} letterhead={v.doc.letterhead} scale="m" />
          </DocumentViewer>
        </div>
      }
      sideLabel="Revision"
      side={
        <div className="flex flex-col gap-3.5">
          <nav aria-label="Revisions" className="flex flex-wrap gap-1.5">
            {v.siblings.map((s) => (
              <a
                key={s.label}
                href={`/enquiries/${r}/quotation/${s.label}`}
                aria-current={s.label === v.label ? 'page' : undefined}
                className="io-focus rounded-io-pill"
              >
                <Chip
                  tone={s.label === v.label ? 'navy' : s.status === 'superseded' ? 'n' : 'acc'}
                  label={`${s.label}${s.status === 'superseded' ? ' · superseded' : s.status === 'draft' ? ' · draft' : ''}`}
                />
              </a>
            ))}
          </nav>
          <Card
            eyebrow={v.number ?? `${v.label} · not numbered yet`}
            title={v.meta?.title ?? (v.label === 'R1' ? 'The first issue' : v.label)}
          >
            {v.meta ? null : (
              <p className="text-io-ink-2 m-0 text-[13px]">
                R1 carries the base number; revisions add -R2, -R3.
              </p>
            )}
          </Card>
          {v.kind === 'revision' && draft && user.role === 'owner' ? (
            <Card eyebrow="Reason and note">
              <RevisionSettings
                enquiryRef={r}
                quotationId={v.quotationId}
                rev={v.label}
                reason={(v.reason ?? 'client_revision') as keyof typeof REASON_LABEL}
                note={v.note}
                printChangesNote={v.printChangesNote}
                previous={previous}
              />
            </Card>
          ) : v.reason ? (
            <Card
              eyebrow="Reason"
              text={`${REASON_LABEL[v.reason as keyof typeof REASON_LABEL] ?? v.reason}${v.note ? ` · ${v.note}` : ''}`}
            />
          ) : null}
          {v.meta ? (
            <section aria-label={`Changes from ${previous}`} className="flex flex-col gap-2">
              <h2 className="io-eyebrow m-0">Changes from {previous}</h2>
              {v.meta.changes.length ? (
                <ul className="bg-io-card border-io-line rounded-io-card m-0 flex list-none flex-col border p-0 text-[13px]">
                  {v.meta.changes.map((c, i) => (
                    <li key={i} className="border-io-line border-b px-4 py-2.5 last:border-b-0">
                      {c.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-io-ink-2 m-0 text-[13px]">No change to lines or prices.</p>
              )}
            </section>
          ) : null}
          {draft && v.kind === 'revision' ? (
            <div className="flex justify-end">
              <ButtonLink variant="primary" href={`/enquiries/${r}/quotation?send=1` as Route}>
                Review and send {v.label}
              </ButtonLink>
            </div>
          ) : null}
        </div>
      }
    />
  )
}
