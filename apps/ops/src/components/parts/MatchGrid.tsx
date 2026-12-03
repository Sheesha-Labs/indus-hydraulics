'use client'

import { Button } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { saveMatchesAction } from '../../app/(console)/parts/catalogue-match/[id]/actions/match'
import type { MatchCandidate, MatchLine } from '../../server/parts/catalogue-match'

/**
 * Board 59 · the match grid (S29-T06): # · Client line · SKU · Catalogue product (↗ the public page) · Note (why, never
 * stock) · Match %. Each line's product is chosen from its candidates or "No match"; "Match all high" marks every
 * line at or above the threshold (form state only); "Save matches" (the primary) saves them all.
 */
type Row = { productId: string | null; status: MatchLine['status'] }
const TONE: Record<MatchLine['status'], 'ok' | 'warn' | 'n' | 'bad'> = {
  matched: 'ok',
  to_check: 'warn',
  no_match: 'n',
  rejected: 'bad',
}
const WORD: Record<MatchLine['status'], string> = {
  matched: 'Matched',
  to_check: 'To check',
  no_match: 'No match',
  rejected: 'Rejected',
}
const TH =
  'border-io-line text-io-ink-3 border-b px-3 py-2 text-left text-[10.5px] font-medium tracking-[0.1em] uppercase'
const TD = 'border-io-line border-b px-3 py-2 align-top'

export default function MatchGrid({
  enquiryId,
  lines,
  thresholdPct,
  isOwner,
}: {
  enquiryId: string
  lines: MatchLine[]
  thresholdPct: number
  isOwner: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      lines.map((l) => [l.lineId, { productId: l.best?.productId ?? null, status: l.status }])
    )
  )
  const [anyway, setAnyway] = useState<Record<string, boolean>>({})
  const candOf = (l: MatchLine, id: string | null): MatchCandidate | null =>
    [l.best, ...l.alternatives].find((c) => c && c.productId === id) ?? null
  const set = (l: MatchLine, productId: string | null) => {
    const c = candOf(l, productId)
    setRows({
      ...rows,
      [l.lineId]: {
        productId,
        status: !c ? 'no_match' : c.confidencePct >= thresholdPct ? 'matched' : 'to_check',
      },
    })
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() =>
            setRows(
              Object.fromEntries(
                lines.map((l) => {
                  const r = rows[l.lineId]!
                  const c = candOf(l, r.productId)
                  return [
                    l.lineId,
                    c && c.confidencePct >= thresholdPct ? { ...r, status: 'matched' } : r,
                  ]
                })
              )
            )
          }
        >
          Match all high
        </Button>
        <Button
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setMessage(null)
              const r = await saveMatchesAction({
                enquiryId,
                decisions: lines.map((l) => {
                  const row = rows[l.lineId]!
                  const c = candOf(l, row.productId)
                  return {
                    lineId: l.lineId,
                    productId: c?.productId ?? null,
                    variantPartNo: c?.variantPartNo ?? null,
                    confidencePct: c?.confidencePct ?? null,
                    method: c ? c.method : 'none',
                    status: row.status,
                    ...(anyway[l.lineId] ? { suggestAnyway: true } : {}),
                  }
                }),
              })
              if (!r.success) return setMessage(r.error)
              setMessage(`Saved ${r.data.saved} line${r.data.saved === 1 ? '' : 's'}.`)
              router.refresh()
            })
          }
        >
          Save matches
        </Button>
        {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
      </div>
      <section className="border-io-line rounded-io-card bg-io-card overflow-hidden border">
        <table className="w-full border-separate border-spacing-0 text-[12.5px]">
          <thead>
            <tr>
              <th className={TH}>#</th>
              <th className={TH}>Client line</th>
              <th className={TH}>SKU</th>
              <th className={TH}>Catalogue product</th>
              <th className={TH}>Note</th>
              <th className={TH}>Match %</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const r = rows[l.lineId]!
              const c = candOf(l, r.productId)
              const options = [l.best, ...l.alternatives].filter((x): x is MatchCandidate => !!x)
              return (
                <tr key={l.lineId}>
                  <td className={`${TD} text-io-ink-3 tabular-nums`}>{l.lineNo}</td>
                  <td className={TD}>
                    {l.partNo ? <span className="font-medium">{l.partNo} </span> : null}
                    <span className="text-io-ink-2">{l.description}</span>
                  </td>
                  <td className={`${TD} tabular-nums`}>{c?.sku ?? '—'}</td>
                  <td className={TD}>
                    <select
                      aria-label={`Catalogue product for line ${l.lineNo}`}
                      value={r.productId ?? ''}
                      onChange={(e) => set(l, e.currentTarget.value || null)}
                      className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 max-w-72 border px-2 text-[12.5px]"
                    >
                      {options.map((o) => (
                        <option key={o.productId} value={o.productId}>
                          {o.title}
                        </option>
                      ))}
                      <option value="">No match</option>
                    </select>
                    {c ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-io-accent io-focus ml-2"
                        aria-label="Open on the website"
                      >
                        ↗
                      </a>
                    ) : null}
                    {options.length > 1 &&
                    options[1]!.confidencePct >= options[0]!.confidencePct - 5 ? (
                      <span className="text-io-warn block text-[12px]">
                        Several close candidates · check
                      </span>
                    ) : null}
                  </td>
                  <td className={`${TD} text-io-ink-3 text-[12px]`}>
                    {c?.reasons.join(' · ') ??
                      (options.length ? '' : 'No candidate in the catalogue')}
                    {r.status === 'no_match' && l.partId && isOwner ? (
                      <label className="text-io-ink-2 mt-1 flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={!!anyway[l.lineId]}
                          onChange={(e) =>
                            setAnyway({ ...anyway, [l.lineId]: e.currentTarget.checked })
                          }
                        />
                        Suggest anyway
                      </label>
                    ) : null}
                  </td>
                  <td className={TD}>
                    <Chip
                      tone={TONE[r.status]}
                      label={`${WORD[r.status]}${c ? ` · ${Math.round(c.confidencePct)}%` : ''}`}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
    </div>
  )
}
