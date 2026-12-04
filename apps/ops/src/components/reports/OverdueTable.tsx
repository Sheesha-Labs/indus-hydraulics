import { basisOf, formatOverdue, OVERDUE_TYPE_TAG, overdueTone } from '@indus/ops-core'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { Route } from 'next'
import Link from 'next/link'
import type { OverdueRow } from '../../data/reports/overdue'
import CreateCallTask from './CreateCallTask'
import { reportMoney, shortName } from './format'
import { overdueAction } from './overdue-links'

interface Props {
  rows: readonly OverdueRow[]
  currency: string
  deskMinutes: number
  floorPct: number
  marginsHidden: boolean
}

/**
 * The item text: "<ref> · <label>". A proposal on a quotation prints its margin only for a viewer who may see
 * margins; otherwise "below floor" when it is under the floor, else nothing.
 */
export function overdueItemText(
  r: Pick<OverdueRow, 'itemType' | 'ref' | 'label' | 'marginPct'>,
  o: { marginsHidden: boolean; floorPct: number; belowFloor?: boolean }
): string {
  const parts = [r.ref ?? '—']
  if (r.itemType === 'proposal') {
    if (!o.marginsHidden && r.marginPct !== null) parts.push(`${r.marginPct.toFixed(1)}% margin`)
    else if (o.belowFloor) parts.push('below floor')
    else if (r.label) parts.push(r.label)
  } else if (r.label) parts.push(r.label)
  return parts.join(' · ')
}

/** Board 53 table: Type · Item · Value · Overdue · Owner · action. Longest overdue first. */
export default function OverdueTable({
  rows,
  currency,
  deskMinutes,
  floorPct,
  marginsHidden,
}: Props) {
  const columns: Column<OverdueRow>[] = [
    {
      key: 'type',
      label: 'Type',
      type: 'text',
      value: (r) => <Chip tone="n" label={OVERDUE_TYPE_TAG[r.itemType]} />,
    },
    {
      key: 'item',
      label: 'Item',
      type: 'text',
      value: (r) => overdueItemText(r, { marginsHidden, floorPct, belowFloor: r.belowFloor }),
    },
    {
      key: 'value',
      label: 'Value',
      type: 'text',
      value: (r) => (
        <span className="tabular-nums">
          {r.value !== null ? reportMoney(currency, r.value) : (r.valueNote ?? '—')}
        </span>
      ),
    },
    {
      key: 'overdue',
      label: 'Overdue',
      type: 'text',
      value: (r) => {
        const basis = basisOf(r.itemType)
        return (
          <Chip
            tone={overdueTone(r.overdueMinutes, basis, deskMinutes)}
            label={formatOverdue(r.overdueMinutes, basis, deskMinutes)}
          />
        )
      },
    },
    {
      key: 'owner',
      label: 'Owner',
      type: 'text',
      value: (r) => (r.waitsOn === 'assistant' ? 'Assistant' : shortName(r.waitsOnName)),
    },
    {
      key: 'action',
      label: '',
      srLabel: 'Action',
      type: 'text',
      value: (r) => {
        const a = overdueAction(r)
        return (
          <span className="flex flex-col items-end gap-0.5">
            {a ? (
              <Link
                href={a.href as Route}
                className="text-io-accent io-focus rounded-io-tag text-[12.5px]"
              >
                {a.label}
              </Link>
            ) : null}
            {r.itemType === 'invoice' || r.itemType === 'advance' ? (
              <CreateCallTask
                title={`Call accounts about ${r.ref ?? 'the payment'}`}
                enquiryId={r.enquiryId}
              />
            ) : null}
          </span>
        )
      },
    },
  ]
  return (
    <DataTable
      caption="Overdue work"
      gridClass="grid-cols-[130px_minmax(0,1fr)_130px_110px_130px_150px]"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.key}
    />
  )
}
