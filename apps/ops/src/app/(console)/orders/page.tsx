import { Choices } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { EmptyState } from '@indus/ops-ui/states'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import { T1Index } from '@indus/ops-ui/templates'
import type { Tone } from '@indus/ops-ui/types'
import type { Route } from 'next'
import Link from 'next/link'
import {
  listOrders,
  orderListParams,
  ORDER_VIEWS,
  type OrderRow,
  type OrderView,
} from '../../../data/orders'
import { requireOpsUser } from '../../../lib/access'
import { signInFor } from '../../../lib/page-access'
import ListEmpty from '../../../components/states/ListEmpty'

const LABEL: Record<OrderView, string> = {
  open: 'Open',
  advance: 'Advance',
  production: 'In production',
  shipping: 'Shipping',
  delivered: 'Delivered',
  invoiced: 'Invoiced',
  closed: 'Closed',
}
const TONE: Partial<Record<OrderRow['stage'], Tone>> = {
  advance: 'warn',
  delivered: 'ok',
  paid: 'ok',
  closed: 'n',
  cancelled: 'n',
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/**
 * Orders (T1, S22-T06; board 202 columns): every order after the win, by stage group, with its next step; a keyset
 * page of 50. Margin is shown only to a viewer who may see margins.
 */
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/orders'))
  const sp = await searchParams
  const params = orderListParams.parse({ view: one(sp.view), q: one(sp.q), cursor: one(sp.cursor) })
  const margins = user.role === 'owner' || user.canSeeMargins
  const list = await listOrders(params, margins)
  const href = (v: OrderView, c?: string) => {
    const p = new URLSearchParams()
    if (v !== 'open') p.set('view', v)
    if (params.q) p.set('q', params.q)
    if (c) p.set('cursor', c)
    const q = p.toString()
    return q ? `/orders?${q}` : '/orders'
  }
  const columns: Column<OrderRow>[] = [
    {
      key: 'ref',
      label: 'Order',
      type: 'text',
      value: (r) => (
        <span className="flex flex-col">
          <Link
            href={`/orders/${r.ref}/confirmation` as Route}
            className="io-focus rounded-io-tag font-medium hover:underline"
          >
            {r.ref}
          </Link>
          <span className="text-io-ink-3 text-[11.5px]">{r.clientPo}</span>
        </span>
      ),
    },
    { key: 'client', label: 'Client', type: 'text', value: (r) => r.client },
    {
      key: 'enquiry',
      label: 'Enquiry',
      type: 'text',
      value: (r) => (
        <Link
          href={`/enquiries/${r.enquiryRef}` as Route}
          className="io-focus rounded-io-tag hover:underline"
        >
          {r.enquiryRef}
        </Link>
      ),
    },
    { key: 'value', label: 'Value', type: 'num', value: (r) => r.value },
    {
      key: 'stage',
      label: 'Stage',
      type: 'text',
      value: (r) => <Chip tone={TONE[r.stage] ?? 'acc'} label={r.stageWord} />,
    },
    {
      key: 'advance',
      label: 'Advance',
      type: 'text',
      value: (r) => <Chip tone={r.advanceTone} label={r.advance} />,
    },
    {
      key: 'delivery',
      label: 'Client delivery',
      type: 'text',
      value: (r) => (
        <span className={r.late ? 'text-io-bad tabular-nums' : 'tabular-nums'}>{r.delivery}</span>
      ),
    },
    { key: 'next', label: 'Next step', type: 'text', value: (r) => r.nextStep },
    ...(margins
      ? [
          {
            key: 'margin',
            label: 'Margin',
            type: 'num' as const,
            value: (r: OrderRow) => r.margin ?? '—',
          },
        ]
      : []),
  ]
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Work"
          title="Orders"
          filters={
            <span className="flex flex-wrap items-center gap-3">
              <form action="/orders" role="search" className="flex items-center gap-2">
                {params.view !== 'open' ? (
                  <input type="hidden" name="view" value={params.view} />
                ) : null}
                <input
                  type="search"
                  name="q"
                  defaultValue={params.q ?? ''}
                  aria-label="Search orders by SO, client PO or client"
                  placeholder="SO, client PO or client"
                  className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 w-[220px] border px-3 text-[12.5px]"
                />
              </form>
              <Choices
                aria-label="Stage"
                value={params.view}
                options={ORDER_VIEWS.map((v) => ({
                  value: v,
                  label: LABEL[v],
                  count: list.counts[v],
                }))}
                hrefFor={(v) => href(v)}
              />
            </span>
          }
        />
      }
    >
      <div data-built="orders" className="flex flex-col gap-3">
        {list.rows.length ? (
          <DataTable
            caption="Orders"
            gridClass={
              margins
                ? 'grid-cols-[130px_minmax(0,1.3fr)_130px_120px_130px_130px_110px_minmax(0,1fr)_80px]'
                : 'grid-cols-[130px_minmax(0,1.3fr)_130px_120px_130px_130px_110px_minmax(0,1fr)]'
            }
            columns={columns}
            rows={list.rows}
            rowKey={(r) => r.id}
          />
        ) : Object.values(list.counts).every((n) => !n) ? (
          <ListEmpty k="orders" />
        ) : (
          <EmptyState
            title={params.view === 'open' ? 'No open orders' : `No orders in ${LABEL[params.view]}`}
            text="An order opens when a client's PO is checked against its quotation and the order is created."
            align="left"
          />
        )}
        <div className="flex gap-3 text-[12.5px]">
          {params.cursor ? (
            <Link
              href={href(params.view) as Route}
              className="text-io-accent io-focus rounded-io-tag"
            >
              First page
            </Link>
          ) : null}
          {list.nextCursor ? (
            <Link
              href={href(params.view, list.nextCursor) as Route}
              className="text-io-accent io-focus rounded-io-tag"
            >
              Next 50
            </Link>
          ) : null}
        </div>
      </div>
    </T1Index>
  )
}
