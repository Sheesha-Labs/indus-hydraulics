import { ButtonLink, Segmented } from '@indus/ops-ui/controls'
import { DocumentPage, DocumentViewer } from '@indus/ops-ui/document'
import { EmptyState } from '@indus/ops-ui/states'
import { T2Record, T5Document } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import type { RfqPreview } from '../../data/rfq-preview'
import StateRecordHeader, { RecordStrip } from '../record/StateRecordHeader'
import { RfqSwitches } from './RfqDraftControls'

/**
 * Board 63 · Supplier RFQ preview (S12-T05): the enquiry header on the Suppliers tab ("n RFQs ready", Send n RFQs),
 * the A4 RFQ on the well, and the side panel: one segment per supplier, the client identifiers (what each was and
 * what the supplier sees instead), the switches "On this RFQ", and the note that the check runs again on send.
 */
const card = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-5 py-4'

export default function RfqPreviewPage({ p }: { p: RfqPreview }) {
  const d = p.draft
  const base = `/enquiries/${d.enquiryRef}/rfqs/${d.rfqRef}`
  const current = d.current?.recipientId ?? d.recipients[0]?.id ?? ''
  const body = (
    <T5Document
      well={
        p.doc ? (
          <DocumentViewer
            fileName={`${d.rfqRef}.pdf`}
            pageCount={1}
            caption="A4 · as attached"
            className="h-full w-full"
          >
            <DocumentPage data={p.doc.data} letterhead={p.doc.letterhead} scale="m" />
          </DocumentViewer>
        ) : (
          <div className="p-6">
            <EmptyState
              title="No lines on this RFQ"
              text="Group the lines on the Suppliers tab first."
              align="left"
            />
          </div>
        )
      }
      sideLabel="Identifier check and switches"
      side={
        <div data-built="rfq-preview" className="flex flex-col gap-3.5">
          {d.recipients.length ? (
            <Segmented
              aria-label="Supplier"
              size="sm"
              value={current}
              options={d.recipients.map((r) => ({
                value: r.id,
                label: `${r.short} · ${d.lines.length}`,
              }))}
              hrefFor={(v) => `${base}?preview=${v}`}
            />
          ) : null}
          <section aria-labelledby="client-ids-title" className={card}>
            <header className="flex items-center justify-between gap-3">
              <h2 id="client-ids-title" className="io-eyebrow m-0">
                Client identifiers
              </h2>
              <span
                className={`${p.found ? 'bg-io-bad-tint text-io-bad' : 'bg-io-ok-tint text-io-ok'} rounded-io-pill px-2.5 py-0.5 text-[12px]`}
              >
                {p.found ? `${p.found} found` : '0 found in the document and attachment'}
              </span>
            </header>
            <ul className="m-0 flex list-none flex-col p-0">
              {p.rows.map((r) => (
                <li
                  key={r.label}
                  className="border-io-line grid grid-cols-[20px_120px_minmax(0,1fr)_minmax(0,1fr)] items-start gap-3 border-t py-3 text-[13px] first:border-t-0"
                >
                  <span
                    role="img"
                    aria-label={r.ok ? 'Clear' : 'Found'}
                    className={`${r.ok ? 'bg-io-ok-tint text-io-ok' : 'bg-io-bad-tint text-io-bad'} rounded-io-pill grid size-5 place-items-center text-[11px] font-semibold`}
                  >
                    {r.ok ? '✓' : '!'}
                  </span>
                  <span className="text-io-ink-2">{r.label}</span>
                  <span className="text-io-ink-3 truncate">
                    {r.original ? <s>{r.original}</s> : '—'}
                  </span>
                  <span className="text-io-ink">{r.shown}</span>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="on-rfq-title" className={card}>
            <h2 id="on-rfq-title" className="io-eyebrow m-0">
              On this RFQ
            </h2>
            <RfqSwitches view={d} />
          </section>
          <footer className="border-io-line flex items-center justify-between gap-3 border-t pt-3">
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              The check runs again on send; a client identifier blocks sending.
            </p>
            {d.recipients[0] ? (
              <ButtonLink
                size="md"
                href={`${base}?supplier=${d.recipients[0].supplierId}` as Route}
              >
                Preview all {d.recipients.length}
              </ButtonLink>
            ) : null}
          </footer>
        </div>
      }
    />
  )
  if (!p.header || !p.strip) return body
  return (
    <T2Record
      header={<StateRecordHeader state={p.header} />}
      strip={<RecordStrip state={p.strip} />}
      body="bleed"
    >
      {body}
    </T2Record>
  )
}
