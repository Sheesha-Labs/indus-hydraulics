'use client'

import { useState } from 'react'
import type { ClientQuotationView } from '@indus/ops-core'
import { cn } from '@indus/ops-ui/lib/cn'

type Table = ClientQuotationView['table']

/** Above this many lines the middle folds into one "Lines 11–40 · show all" row (board 228). */
const FOLD_AFTER = 15
const KEEP = 10

/**
 * The quotation's lines with the client columns of the issued document (C36): never a supplier, line state, cost
 * or margin. "Price to follow" and "Not quoted · reason" span the price columns. At 640 and wider a table; below,
 * stacked rows (part and description on top, quantity × rate = amount below) so a 40-line quotation never scrolls
 * sideways on a phone.
 */
export default function ClientQuotationTable({ table }: { table: Table }) {
  const [all, setAll] = useState(table.rows.length <= FOLD_AFTER)
  const rows = all ? table.rows : table.rows.slice(0, KEEP)
  const hidden = table.rows.length - rows.length
  const showAll = (
    <button
      type="button"
      onClick={() => setAll(true)}
      className="io-focus text-io-ink-3 hover:text-io-ink rounded-io-tag text-left text-[13px]"
    >
      Lines {KEEP + 1}–{table.rows.length} · show all
    </button>
  )
  const d = table.descCol
  return (
    <div data-part="client-lines" className="flex flex-col">
      <table
        aria-label="Quotation lines"
        className="hidden w-full border-collapse text-[13.5px] sm:table"
      >
        <thead>
          <tr className="bg-io-navy text-white">
            {table.cols.map((c, i) => (
              <th
                key={c}
                scope="col"
                className={cn(
                  'px-3 py-2.5 text-[10.5px] font-medium tracking-[0.08em] uppercase',
                  table.numeric[i] ? 'text-right' : 'text-left'
                )}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={k} className="border-io-line border-b align-top">
              {r.cells.map((c, i) => (
                <td
                  key={i}
                  colSpan={c.span}
                  className={cn(
                    'px-3 py-3 tabular-nums',
                    r.pending && i === r.cells.length - 1
                      ? 'text-io-banner-warn-ink text-left'
                      : table.numeric[i]
                        ? 'text-right'
                        : 'text-left'
                  )}
                >
                  <span className="block">{c.v}</span>
                  {c.sub ? (
                    <span className="text-io-ink-3 mt-1 block text-[12.5px]">{c.sub}</span>
                  ) : null}
                </td>
              ))}
            </tr>
          ))}
          {hidden > 0 ? (
            <tr className="border-io-line border-b">
              <td className="text-io-ink-3 px-3 py-3 text-[13px]">…</td>
              <td colSpan={table.cols.length - 1} className="px-3 py-3">
                {showAll}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      <ol aria-label="Quotation lines" className="m-0 flex list-none flex-col p-0 sm:hidden">
        {rows.map((r, k) => {
          const no = r.cells[0]?.v ?? String(k + 1)
          const desc = r.cells[d]
          const rest = r.cells.filter((_, i) => i !== 0 && i !== d)
          return (
            <li key={k} className="border-io-line flex flex-col gap-1.5 border-b py-3 text-[14px]">
              <span className="flex gap-2">
                <span className="text-io-ink-3 w-6 flex-none tabular-nums">{no}</span>
                <span className="min-w-0">
                  <span className="block">{desc?.v}</span>
                  {desc?.sub ? (
                    <span className="text-io-ink-3 block text-[12.5px]">{desc.sub}</span>
                  ) : null}
                </span>
              </span>
              <span
                className={cn(
                  'flex flex-wrap gap-x-3 gap-y-1 pl-8 tabular-nums',
                  r.pending ? 'text-io-banner-warn-ink' : 'text-io-ink-2'
                )}
              >
                {rest.map((c, i) => {
                  const col = r.cells.indexOf(c)
                  const label = c.span ? '' : (table.cols[col] ?? '')
                  return (
                    <span key={i}>
                      {label && !r.pending ? <span className="text-io-ink-3">{label} </span> : null}
                      {c.v}
                    </span>
                  )
                })}
              </span>
            </li>
          )
        })}
        {hidden > 0 ? <li className="py-3">{showAll}</li> : null}
      </ol>
    </div>
  )
}
