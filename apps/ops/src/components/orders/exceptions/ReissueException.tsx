import { Card, List } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { X1Exception } from '@indus/ops-ui/templates'
import Link from 'next/link'
import type { ReissueView } from '../../../server/documents/cancel-reissue'
import ExceptionEmailCard from './ExceptionEmailCard'
import { CloseReissue, CorrectionDraft, ReissueForm, UndoReissue } from './ReissueControls'

/**
 * Board 201 · Cancel and reissue any document (S28-T07, X1). The old document (a new version watermarked
 * CANCELLED; the issued file is kept) beside its revision "-R<n>" (a draft until it is approved through its own
 * flow), the reason, the correction email and the rules. States: a tax invoice (credit note path), the client opened
 * the original online, a supplier PO (supplier email, the Owner reissues).
 */
export default function ReissueException({ v }: { v: ReissueView }) {
  const email = v.emails.find((e) => e.purpose === 'correction') ?? null
  const taxInvoices = v.documents.filter((d) => d.kind === 'tax_invoice')
  return (
    <X1Exception
      header={
        <PageHeader
          crumb={`Orders / ${v.orderRef}`}
          title={v.old ? `Cancel and reissue · ${v.old.number ?? ''}` : 'Cancel and reissue'}
          {...(v.old ? { chip: { tone: 'warn' as const, label: 'Reissued' } } : {})}
        />
      }
      main={
        <div data-built="exception-reissue" className="flex flex-col gap-4">
          {v.old && v.next ? (
            <div className="grid grid-cols-2 gap-4">
              <Card eyebrow={v.old.number ?? 'Original'}>
                <p className="text-io-ink-2 m-0 text-[12.5px]">
                  {v.old.kind} · {v.old.status}
                  {v.old.reason ? ` · ${v.old.reason}` : ''}
                </p>
                <p className="text-io-bad m-0 mt-6 text-center text-[28px] font-medium tracking-[0.2em] uppercase">
                  Cancelled
                </p>
                <p className="text-io-ink-3 m-0 mt-6 text-[12px]">
                  The issued file is kept; a watermarked version is the current one.
                </p>
              </Card>
              <Card eyebrow={v.next.number ?? 'Revision'}>
                <p className="text-io-ink-2 m-0 text-[12.5px]">Reissued · {v.next.status}</p>
                <p className="text-io-ink-3 m-0 mt-2 text-[12px]">
                  Correct it and approve it through its usual flow; the online link points to it.
                </p>
                <Link
                  href={`/documents/${v.next.id}/share`}
                  className="text-io-accent io-focus mt-2 inline-block text-[12.5px] underline"
                >
                  Open the revision
                </Link>
              </Card>
            </div>
          ) : null}
          {v.openedOnline ? (
            <Card
              eyebrow="Seen by the client"
              text={`The client opened the original online on ${v.openedOnline}; the link now says it was replaced.`}
            />
          ) : null}
          {v.exceptionId && v.undoUntil ? (
            <Card
              eyebrow="Undo"
              text="Nothing has left yet: undo brings the original back as it was."
            >
              <UndoReissue orderRef={v.orderRef} exceptionId={v.exceptionId} />
            </Card>
          ) : null}
          {!v.exceptionId ? (
            <Card eyebrow="Reason">
              {v.documents.some((d) => !d.refusal) ? (
                <ReissueForm orderRef={v.orderRef} documents={v.documents} />
              ) : (
                <p className="text-io-ink-2 m-0 text-[12.5px]">
                  No issued order document on this order can be reissued here.
                </p>
              )}
            </Card>
          ) : null}
          {taxInvoices.length && !v.exceptionId ? (
            <Card
              eyebrow="Tax invoices"
              text="Tax invoices are corrected by a credit note and a new invoice."
            >
              <Link
                href={`/orders/${v.orderRef}/invoices`}
                className="text-io-accent io-focus text-[12.5px] underline"
              >
                Raise credit note
              </Link>
            </Card>
          ) : null}
          {v.exceptionId && !v.undoUntil ? (
            <Card
              eyebrow="When it is done"
              text="Once the revision is approved and the correction has gone, mark it done."
            >
              <CloseReissue orderRef={v.orderRef} exceptionId={v.exceptionId} />
            </Card>
          ) : null}
        </div>
      }
      side={
        <div className="flex flex-col gap-3">
          {v.exceptionId ? (
            <ExceptionEmailCard
              eyebrow="Correction email"
              to={email?.to[0] ?? null}
              mailbox={email?.mailbox ?? 'sales'}
              body={email?.body ?? null}
              state={email?.state ?? null}
            >
              <CorrectionDraft
                orderRef={v.orderRef}
                exceptionId={v.exceptionId}
                redraft={!!email}
              />
            </ExceptionEmailCard>
          ) : null}
          <Card eyebrow="Rules">
            <List
              items={[
                {
                  key: 'works',
                  mark: 'todo',
                  title: 'Works for OA, PI, supplier PO, DN, packing list',
                  sub: 'Old file kept, watermarked Cancelled; the online link shows “replaced”',
                },
                {
                  key: 'tax',
                  mark: 'warn',
                  title: 'Tax invoices',
                  sub: 'Credit note and new invoice, never deleted',
                },
                {
                  key: 'quotation',
                  mark: 'todo',
                  title: 'Quotations',
                  sub: 'Revised from the quotation page (R<n>)',
                },
              ]}
            />
          </Card>
          {v.exceptionId ? <Chip tone="n" label="The email waits in Review for a person" /> : null}
        </div>
      }
    />
  )
}
