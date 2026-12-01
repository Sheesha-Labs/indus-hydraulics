import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import { T6Compare } from '@indus/ops-ui/templates'
import ManualDrop from '../../../../../components/quotes/ManualDrop'
import type { Route } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { listCapturedQuotes, type CapturedQuoteRow } from '../../../../../data/quotes'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 148 · Compare tab (T6). S16 builds the grid; until then (S15-T04) the tab lists the captured quotes, each
 * linking to its capture view (board 142). `?quote=<id>` and `?panel=validity|states` open the full pages under
 * Compare (boards 142, 145, 146, 144), which S16 keeps.
 */
const columns: Column<CapturedQuoteRow>[] = [
  {
    key: 'supplier',
    label: 'Supplier · quote',
    type: 'ref',
    value: (r) => `${r.supplier} · ${r.ref}`,
    href: () => undefined,
  },
  {
    key: 'status',
    label: 'Status',
    type: 'text',
    value: (r) => (
      <Chip
        tone={
          r.status === 'confirmed'
            ? 'ok'
            : r.status === 'needs_review'
              ? 'warn'
              : r.status === 'superseded' || r.status === 'rejected'
                ? 'n'
                : 'acc'
        }
        label={r.status === 'capturing' ? 'Captured' : r.statusWord}
      />
    ),
  },
  { key: 'ccy', label: 'Ccy', type: 'text', value: (r) => r.currency },
  { key: 'lines', label: 'Lines priced / asked', type: 'text', value: (r) => r.lines },
  { key: 'received', label: 'Received', type: 'muted', value: (r) => r.received },
  { key: 'fx', label: 'FX locked', type: 'muted', value: (r) => r.fx },
]

export default async function EnquiriesRefComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<{ quote?: string; panel?: string; v?: string }>
}) {
  const { ref } = await params
  const sp = await searchParams
  await requireOpsUser().catch(signInFor(`/enquiries/${ref}/compare`))
  routeParam(enquiryRef, ref)
  if (sp.quote)
    redirect(`/enquiries/${ref}/compare/quotes/${sp.quote}${sp.v ? `?v=${sp.v}` : ''}` as Route)
  if (sp.panel === 'validity') redirect(`/enquiries/${ref}/compare/validity` as Route)
  if (sp.panel === 'states') redirect(`/enquiries/${ref}/compare/states` as Route)
  const list = await listCapturedQuotes(ref)
  if (!list) notFound()
  const cols = columns.map((c) =>
    c.key === 'supplier'
      ? { ...c, href: (r: CapturedQuoteRow) => `/enquiries/${ref}/compare/quotes/${r.id}` }
      : c
  )
  return (
    <T6Compare
      grid={
        <div data-built="compare-captured" className="flex flex-col gap-3">
          <DataTable
            caption="Captured supplier quotes"
            gridClass="grid-cols-[minmax(0,1.5fr)_120px_56px_120px_110px_minmax(0,1fr)]"
            columns={cols}
            rows={list.rows}
            rowKey={(r) => r.id}
            rowTone={(r) =>
              r.status === 'superseded' || r.status === 'rejected' ? 'mute' : undefined
            }
            empty={
              <p className="text-io-ink-3 px-4 py-6 text-[13px]">
                No supplier quotes captured yet. Replies to the RFQs are read here as they arrive.
              </p>
            }
          />
          <ManualDrop enquiryRef={ref} recipients={list.recipients} />
          <p className="text-io-ink-3 m-0 text-[12px]">
            The side-by-side grid on landed cost arrives with Compare (S16).{' '}
            <Link
              href={`/enquiries/${ref}/compare/validity` as Route}
              className="text-io-accent hover:text-io-accent-hover io-focus underline underline-offset-2"
            >
              Validity and FX
            </Link>
            {' · '}
            <Link
              href={`/enquiries/${ref}/compare/states` as Route}
              className="text-io-accent hover:text-io-accent-hover io-focus underline underline-offset-2"
            >
              Partial, regret and alternative lines
            </Link>
          </p>
        </div>
      }
      aside={
        <Card eyebrow="Scenarios" text="Cheapest, fastest and fewest suppliers, with totals." />
      }
    />
  )
}
