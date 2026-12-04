import { CERTIFICATE_WORD, INSPECTION_WORD, type CertificateKind } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import type { Tone } from '@indus/ops-ui/types'
import type { InspectionView as View } from '../../../server/orders/inspection'
import {
  BookForm,
  CertificateForm,
  DecisionForm,
  ItpResult,
  NotApplicable,
} from './InspectionControls'

/**
 * Board 42 · Inspection check (S25-T02, T2 with a rail): one chip per supplier PO; the booking; the ITP points with
 * their results; the certificate checks as code wrote them; what a hold raised; and the decision.
 */
const STATUS_TONE: Record<string, Tone> = {
  planned: 'n',
  booked: 'acc',
  in_progress: 'acc',
  hold: 'warn',
  failed: 'bad',
  passed: 'ok',
  released: 'ok',
  released_with_exception: 'warn',
  cancelled: 'n',
}
const POINT: Record<string, string> = {
  review: 'Review',
  witness: 'Witness',
  hold_point: 'Hold point',
}
const RESULT: Record<string, { tone: Tone; label: string }> = {
  open: { tone: 'n', label: 'Open' },
  pass: { tone: 'ok', label: 'Pass' },
  fail: { tone: 'bad', label: 'Fail' },
  not_applicable: { tone: 'n', label: 'Not applicable' },
}
const INSPECTOR: Record<string, string> = {
  client_tpi: 'Client-nominated TPI',
  third_party: 'Third party',
  indus: 'Indus',
  supplier_self: 'Supplier’s own',
}
const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Dubai',
      })
    : '—'

export default function InspectionView({
  v,
  selected,
  isOwner,
}: {
  v: View
  selected: string | null
  isOwner: boolean
}) {
  const pick =
    v.pos.find((p) => p.poId === selected) ?? v.pos.find((p) => p.inspectionRequired) ?? v.pos[0]!
  const i = pick.inspection
  const lines = [
    ...new Set(
      i?.checks.map((c) => c.against).filter((a): a is string => !!a?.startsWith('Line ')) ?? []
    ),
  ].map((a) => Number(a.slice(5)))
  return (
    <div
      data-built="order-inspection"
      className="grid grid-cols-[minmax(0,1fr)_340px] gap-6 px-6 py-5"
    >
      <div className="flex min-w-0 flex-col gap-4">
        <nav aria-label="Supplier POs" className="flex flex-wrap gap-1.5">
          {v.pos.map((p) => (
            <a
              key={p.poId}
              href={`/orders/${v.ref}/inspection?po=${p.poId}`}
              aria-current={p.poId === pick.poId ? 'page' : undefined}
              className="io-focus rounded-io-pill"
            >
              <Chip
                tone={
                  p.poId === pick.poId
                    ? 'navy'
                    : p.inspection
                      ? (STATUS_TONE[p.inspection.status] ?? 'n')
                      : 'n'
                }
                label={`${p.supplierName.split(/\s+/)[0]} · ${p.inspection ? INSPECTION_WORD[p.inspection.status] : p.inspectionRequired ? 'Planned' : 'No inspection'}`}
              />
            </a>
          ))}
        </nav>
        {v.freightPausedReason ? (
          <output className="bg-io-warn-tint border-io-line rounded-io-card m-0 block border px-4 py-2.5 text-[12.5px]">
            Freight booking is paused: {v.freightPausedReason}
          </output>
        ) : null}
        {!pick.inspectionRequired ? (
          <Card
            eyebrow={pick.number ?? 'PO'}
            title="No inspection required on this order"
            text="The PO goes from ready to shipped directly."
          />
        ) : !i ? (
          <Card eyebrow={`${pick.number ?? 'PO'} · not booked`} title="Book the inspection">
            <BookForm orderRef={v.ref} poId={pick.poId} />
          </Card>
        ) : (
          <>
            <Card
              eyebrow={`${pick.number ?? 'PO'} · ${INSPECTION_WORD[i.status]}`}
              pairs={[
                { label: 'Location', value: i.location ?? '—' },
                { label: 'Date', value: day(i.scheduledAt) },
                {
                  label: 'Inspector',
                  value: `${INSPECTOR[i.inspectorKind]}${i.inspectorName ? ` · ${i.inspectorName}` : ''}`,
                  ...(i.inspectorKind === 'third_party' && /remote/i.test(i.inspectorName ?? '')
                    ? { sub: 'Remote witness' }
                    : {}),
                },
                { label: 'Booked', value: day(i.bookedAt) },
                ...(i.photoFileIds.length
                  ? [{ label: 'Photos', value: `Photos · ${i.photoFileIds.length}` }]
                  : []),
              ]}
            />
            <section aria-label="Inspection and test plan" className="flex flex-col gap-2">
              <h3 className="m-0 text-[13px] font-semibold">Inspection and test plan</h3>
              <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
                <thead>
                  <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
                    <th className="border-io-line border-b px-3 py-2 font-medium">Item</th>
                    <th className="border-io-line border-b px-3 py-2 font-medium">Point</th>
                    <th className="border-io-line border-b px-3 py-2 font-medium">Result</th>
                    <th className="border-io-line border-b px-3 py-2 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {i.items.map((x) => (
                    <tr key={x.id}>
                      <td className="border-io-line border-b px-3 py-2">{x.name}</td>
                      <td className="border-io-line border-b px-3 py-2">{POINT[x.pointType]}</td>
                      <td className="border-io-line border-b px-3 py-2">
                        <ItpResult
                          orderRef={v.ref}
                          itemId={x.id}
                          value={x.result}
                          label={RESULT[x.result]!.label}
                        />
                      </td>
                      <td className="text-io-ink-2 border-io-line border-b px-3 py-2">
                        {x.note ?? ''}
                      </td>
                    </tr>
                  ))}
                  {!i.items.length ? (
                    <tr>
                      <td colSpan={4} className="text-io-ink-2 px-3 py-2">
                        No ITP points yet. Add the client’s plan below.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </section>
            <section aria-label="Certificates" className="flex flex-col gap-2">
              <h3 className="m-0 text-[13px] font-semibold">Certificates</h3>
              <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
                <thead>
                  <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
                    <th className="border-io-line border-b px-3 py-2 font-medium">Document</th>
                    <th className="border-io-line border-b px-3 py-2 font-medium">Against</th>
                    <th className="border-io-line border-b px-3 py-2 font-medium">Status</th>
                    <th className="border-io-line border-b px-3 py-2 font-medium">Check</th>
                    <th aria-label="Change" className="border-io-line border-b px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {i.checks.map((c) => (
                    <tr key={c.id}>
                      <td className="border-io-line border-b px-3 py-2">
                        {CERTIFICATE_WORD[c.documentKind as CertificateKind] ?? c.documentKind}
                      </td>
                      <td className="border-io-line border-b px-3 py-2">{c.against ?? '—'}</td>
                      <td className="border-io-line border-b px-3 py-2">
                        <Chip
                          tone={
                            c.status === 'not_applicable'
                              ? 'n'
                              : c.ok
                                ? 'ok'
                                : c.status === 'missing'
                                  ? 'bad'
                                  : c.ok === false
                                    ? 'warn'
                                    : 'n'
                          }
                          label={
                            c.status === 'not_applicable'
                              ? 'Not applicable'
                              : c.ok
                                ? 'OK'
                                : c.status === 'missing'
                                  ? 'Missing'
                                  : c.ok === false
                                    ? 'Query'
                                    : 'Pending'
                          }
                        />
                      </td>
                      <td className="border-io-line border-b px-3 py-2">
                        {c.checkResult ?? '—'}
                        {c.dueAt ? <span className="text-io-ink-3"> · due {c.dueAt}</span> : null}
                      </td>
                      <td className="border-io-line border-b px-3 py-2 text-right">
                        <NotApplicable
                          orderRef={v.ref}
                          checkId={c.id}
                          on={c.status === 'not_applicable'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        )}
      </div>
      <aside aria-label="Decision" className="flex flex-col gap-3">
        {i && pick.inspectionRequired ? (
          <>
            <Card eyebrow="Decision" title={INSPECTION_WORD[i.status]}>
              <DecisionForm
                orderRef={v.ref}
                inspectionId={i.id}
                status={i.status}
                isOwner={isOwner}
              />
            </Card>
            {i.raised.length ? (
              <Card
                eyebrow="Raised on hold"
                items={i.raised.map((x, n) => ({
                  key: String(n),
                  title: x.label,
                  right: x.state,
                }))}
              />
            ) : null}
            <Card eyebrow="Record what arrived">
              <CertificateForm orderRef={v.ref} inspectionId={i.id} lines={lines} />
            </Card>
            {i.status === 'failed' ? (
              <Link
                href={`/orders/${v.ref}/exceptions/failed-inspection` as Route}
                className="io-focus rounded-io-tag text-io-accent text-[12.5px] font-medium hover:underline"
              >
                Open the failed-inspection loop →
              </Link>
            ) : null}
            <p className="text-io-ink-2 m-0 text-[12px]">
              Release with exception needs Krishan. A hold lifts when the reissued certificate is
              checked.
            </p>
          </>
        ) : null}
      </aside>
    </div>
  )
}
