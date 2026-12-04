import type { WinLossClientRow } from '@indus/ops-core'
import { DataTable, type Column } from '@indus/ops-ui/table'
import { reportMoney } from './format'

/** Board 54 client table: top ten by quoted value, linking to each client. */
export default function ClientTable({
  rows,
  currency,
}: {
  rows: readonly WinLossClientRow[]
  currency: string
}) {
  const columns: Column<WinLossClientRow>[] = [
    {
      key: 'client',
      label: 'Client',
      type: 'ref',
      value: (r) => r.name,
      href: (r) => `/clients/${r.clientId}`,
    },
    { key: 'quoted', label: 'Quoted', type: 'num', value: (r) => r.quoted },
    { key: 'won', label: 'Won', type: 'num', value: (r) => r.won },
    {
      key: 'rate',
      label: 'Win rate',
      type: 'num',
      value: (r) => (r.winRatePct === null ? '—' : `${Math.round(r.winRatePct)}%`),
    },
    {
      key: 'value',
      label: 'Won value',
      type: 'num',
      value: (r) => (r.won ? reportMoney(currency, r.wonValue, true) : '—'),
    },
    { key: 'reason', label: 'Main loss reason', type: 'text', value: (r) => r.mainLossReason },
  ]
  return (
    <DataTable
      caption="Win and loss by client"
      gridClass="grid-cols-[minmax(0,1fr)_90px_90px_100px_120px_150px]"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.clientId}
    />
  )
}
