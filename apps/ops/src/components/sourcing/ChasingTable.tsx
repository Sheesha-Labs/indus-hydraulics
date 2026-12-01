'use client'

import { RECIPIENT_STATUS_WORD } from '@indus/ops-core'
import { Button } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { approveChasersAction } from '../../app/(console)/enquiries/[ref]/rfqs/actions/chasing'
import type { ChasingView } from '../../data/chasing'

/**
 * Board 138 · the RFQs tab's Chasing view (S14-T02): every supplier still being chased with its reply-by, chasers
 * sent, and the next chaser in their zone with the Dubai time. Rows whose chaser card is waiting can be selected and
 * approved together ("Approve n chasers"); nothing else can be in the batch (the server refuses any other card).
 * A row opens that supplier's chasing detail.
 */
export default function ChasingTable({ view }: { view: ChasingView }) {
  const router = useRouter()
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const cards = useMemo(() => {
    const m = new Map<string, { actionId: string; version: number }>()
    for (const r of view.rows)
      if (r.card && picked.has(r.key))
        m.set(r.card.actionId, { actionId: r.card.actionId, version: r.card.version })
    return [...m.values()]
  }, [picked, view.rows])
  const approvable = view.rows.filter((r) => r.card)

  const toggle = (key: string) =>
    setPicked((cur) => {
      const next = new Set(cur)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const approve = () =>
    start(async () => {
      const r = await approveChasersAction({ enquiryRef: view.enquiryRef, items: cards })
      if (r.success) {
        const refused = r.data.results.find((x) => !x.ok)
        setMessage(
          `${r.data.approved} chaser card${r.data.approved === 1 ? '' : 's'} approved; each has 5 minutes to undo in Review.${refused?.error ? ` Not approved: ${refused.error}` : ''}`
        )
        setPicked(new Set())
        router.refresh()
      } else setMessage(r.error)
    })

  return (
    <section data-part="chasing" aria-label="Chasing" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <p className="text-io-ink-3 m-0 text-[12.5px]">
          Chasers go from purchase@ in each supplier’s thread, in their morning: never a Friday
          afternoon or the weekend. At most {view.max}, then you decide.
        </p>
        <Button variant="primary" size="sm" disabled={!cards.length || pending} onClick={approve}>
          {`Approve ${cards.length || ''} chaser${cards.length === 1 ? '' : 's'}`.replace(
            '  ',
            ' '
          )}
        </Button>
      </div>
      {message ? (
        <p role="status" className="text-io-ink-2 m-0 text-[12.5px]">
          {message}
        </p>
      ) : null}
      <div className="rounded-io-card border-io-line bg-io-card overflow-hidden border">
        <table className="text-io-ink w-full border-collapse text-[13px]">
          <caption className="sr-only">Suppliers being chased</caption>
          <thead className="bg-io-paper">
            <tr>
              <th scope="col" className="border-io-line w-10 border-b px-3.5 py-2.5">
                <span className="sr-only">Select</span>
              </th>
              {['Ref · supplier', 'Status', 'Reply by', 'Chasers', 'Next chaser', 'Card'].map(
                (h) => (
                  <th
                    key={h}
                    scope="col"
                    className="io-eyebrow border-io-line border-b px-3.5 py-2.5 text-left"
                  >
                    {h}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {view.rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-io-ink-3 px-4 py-6">
                  Nobody is being chased on this enquiry.
                </td>
              </tr>
            ) : (
              view.rows.map((r) => (
                <tr key={r.key} className="border-io-line border-b last:border-b-0">
                  <td className="px-3.5 py-3 align-top">
                    {r.card ? (
                      <input
                        type="checkbox"
                        aria-label={`Select the chaser to ${r.supplier}`}
                        checked={picked.has(r.key)}
                        onChange={() => toggle(r.key)}
                        className="io-focus accent-io-accent size-4"
                      />
                    ) : null}
                  </td>
                  <td className="px-3.5 py-3 align-top">
                    <span className="text-io-accent block text-[11.5px]">{r.rfqRef}</span>
                    <Link
                      href={
                        `/enquiries/${view.enquiryRef}/rfqs/${r.rfqRef}/${r.supplierId}` as Route
                      }
                      className="text-io-ink hover:text-io-accent io-focus rounded-io-tag font-medium"
                    >
                      {r.supplier}
                    </Link>
                  </td>
                  <td className="px-3.5 py-3 align-top">
                    <Chip family="recipient" status={RECIPIENT_STATUS_WORD[r.status] as never} />
                  </td>
                  <td className="text-io-ink-3 px-3.5 py-3 align-top tabular-nums">{r.replyBy}</td>
                  <td className="px-3.5 py-3 align-top tabular-nums">{r.chasers}</td>
                  <td className="px-3.5 py-3 align-top tabular-nums">{r.nextChaser}</td>
                  <td className="text-io-ink-3 px-3.5 py-3 align-top">
                    {r.card
                      ? `Chaser ${r.card.n} · ${r.card.ref}`
                      : r.escalated
                        ? 'Escalation'
                        : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {approvable.length ? null : (
        <p className="text-io-ink-3 m-0 text-[12px]">No chaser is waiting for approval.</p>
      )}
    </section>
  )
}
