import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { Route } from 'next'
import Link from 'next/link'
import type { TenderVendorsView, VendorRow } from '../../data/tender-vendors'
import { CheckAgainButton, VendorDecision } from './VendorDecision'

/**
 * Board 175 · Approved-vendor check (S32-T04, T6 compare grid inside T2): per offer, the line, the buyer's
 * approved makes (with their source), the offer (make · supplier, console only) and the result. The selected
 * not-listed offer gets the decision panel; an offer excluded automatically says which listed offer covers it.
 */
const RESULT = {
  listed: { tone: 'ok', label: 'Listed' },
  not_listed: { tone: 'bad', label: 'Not on list' },
  excluded: { tone: 'n', label: 'Excluded' },
  offered_as_alternative: { tone: 'warn', label: 'Alternative' },
} as const

export default function VendorsSection({
  v,
  selectedId,
  editable,
}: {
  v: TenderVendorsView
  selectedId: string | null
  editable: boolean
}) {
  const open = v.rows.filter((r) => r.result === 'not_listed' && !r.decision)
  const sel = v.rows.find((r) => r.id === selectedId) ?? open[0] ?? null
  const covered = v.rows.filter((r) => r.result === 'excluded' && r.coveredBy && !r.decision)
  const columns: Column<VendorRow>[] = [
    {
      key: 'line',
      label: 'Line',
      type: 'text',
      value: (r) => (
        <Link
          href={`/enquiries/${v.enquiryRef}/tender/vendors?check=${r.id}` as Route}
          scroll={false}
          className="io-focus rounded-io-tag text-io-ink hover:underline"
        >
          Line {r.lineNo} · {r.lineDesc.slice(0, 40)}
        </Link>
      ),
    },
    {
      key: 'listed',
      label: 'Approved makes',
      type: 'muted',
      value: (r) => r.listed,
      sub: (r) =>
        r.listSource ? (
          r.listSource.href ? (
            <Link
              href={r.listSource.href as Route}
              scroll={false}
              className="text-io-accent io-focus rounded-io-tag hover:underline"
            >
              {r.listSource.label} ↗
            </Link>
          ) : (
            r.listSource.label
          )
        ) : undefined,
    },
    {
      key: 'offer',
      label: 'Offered',
      type: 'text',
      value: (r) => `${r.offer} · ${r.supplierShort}`,
    },
    {
      key: 'check',
      label: 'Check',
      type: 'text',
      value: (r) => <Chip tone={RESULT[r.result].tone} label={RESULT[r.result].label} />,
    },
  ]
  const suppliersOnLine = (lineNo: number) =>
    [
      ...new Set(
        v.rows
          .filter((r) => r.lineNo === lineNo && r.result !== 'listed')
          .map((r) => r.supplierShort)
      ),
    ].join(' and ')
  return (
    <div data-built="tender-vendors" className="grid grid-cols-[minmax(0,1fr)_400px] gap-5">
      <div className="flex min-w-0 flex-col gap-3">
        {editable ? (
          <div className="flex justify-end">
            <CheckAgainButton enquiryRef={v.enquiryRef} />
          </div>
        ) : null}
        <section
          aria-label="Approved-make check"
          className="rounded-io-card border-io-line bg-io-card overflow-hidden border"
        >
          <DataTable
            caption="Approved-make check"
            bare
            hover={false}
            gridClass="grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_110px]"
            columns={columns}
            rows={v.rows}
            rowKey={(r) => r.id}
            rowTone={(r) => (r.result === 'not_listed' && !r.decision ? 'bad' : undefined)}
            {...(sel ? { selectedKey: sel.id } : {})}
            empty={
              <p className="text-io-ink-3 m-0 px-[14px] py-6 text-[12.5px]">
                No confirmed offers checked yet. Offers are checked as quotes are confirmed.
              </p>
            }
          />
        </section>
        <p className="text-io-ink-3 m-0 text-[12px]">
          {v.lists.length
            ? `Lists for ${v.lists.map((l) => l.commodity).join(', ')}. For past tenders with this buyer, the list is remembered per commodity.`
            : 'No approved-make list found; all makes allowed.'}
          {v.unchecked
            ? ` ${v.unchecked} offer${v.unchecked === 1 ? '' : 's'} not checked yet.`
            : ''}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {sel && sel.result === 'not_listed' && !sel.decision && editable ? (
          <section
            aria-labelledby="vendor-decision"
            className="rounded-io-card border-io-bad-hover-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
          >
            <h2 id="vendor-decision" className="io-eyebrow">
              Line {sel.lineNo} · {sel.offer}
            </h2>
            <p className="text-io-ink m-0 text-[13px]">
              Not on the buyer’s list for this commodity — likely rejected.
            </p>
            <VendorDecision
              enquiryRef={v.enquiryRef}
              checkId={sel.id}
              listed={sel.listed.split(', ').join(' or ')}
              suppliers={suppliersOnLine(sel.lineNo) || sel.supplierShort}
            />
          </section>
        ) : sel?.decision ? (
          <section className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-[18px] py-4">
            <h2 className="io-eyebrow">
              Line {sel.lineNo} · {sel.offer}
            </h2>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              {sel.decision === 'deviate'
                ? 'Offered as an alternative; the deviation prints on the deviation list.'
                : sel.decision === 'exclude'
                  ? 'Excluded; it can no longer be picked on Compare.'
                  : 'Excluded; the suppliers are asked for a listed make (in Review).'}
            </p>
          </section>
        ) : null}
        {covered.map((r) => (
          <section
            key={r.id}
            className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-[18px] py-4"
          >
            <h2 className="io-eyebrow">
              Line {r.lineNo} · {r.offer}
            </h2>
            <p className="text-io-ink-3 m-0 text-[12.5px]">
              Excluded automatically: the listed {r.coveredBy!.make} offer from{' '}
              {r.coveredBy!.supplierShort} covers the line.
            </p>
          </section>
        ))}
      </div>
    </div>
  )
}
