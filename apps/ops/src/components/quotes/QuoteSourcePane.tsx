'use client'

import { useEffect, useRef } from 'react'
import type { SpanLocation } from '../../data/quotes'
import type { SourcePaneData } from '../../data/intake-review'
import PageSvg, { type PageBox } from '../intake/PageSvg'

/**
 * Board 142's left pane (S15-T04): the supplier's original as received, every captured value marked where it was
 * read, the selected one outlined. A PDF is drawn from its text layer (boxes in PDF units, so no scaling of their
 * own); a sheet marks the cell; an email or Word text marks the characters; a scan shows the page and says so.
 * Received documents are shown as originals, never re-rendered as ours.
 */
const MARK = 'bg-io-warn-tint'
const ACTIVE = 'bg-io-accent-tint outline outline-1 outline-io-accent'

export default function QuoteSourcePane({
  source,
  spans,
  active,
  follow = false,
}: {
  source: SourcePaneData
  spans: readonly SpanLocation[]
  active: string | null
  /** Scroll the marked value into view: only after a person picked one, never on first paint. */
  follow?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!active || !follow) return
    ref.current
      ?.querySelector(`[data-span="${active}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [active, follow])

  if (source.kind === 'pdf') {
    return (
      <div ref={ref} className="flex flex-col gap-3">
        {source.scanned ? (
          <p className="text-io-ink-3 m-0 text-[12px]">
            Read from a scanned page: values are shown on the page they came from.
          </p>
        ) : null}
        {source.pages.map((p) => {
          const boxes: PageBox[] = spans
            .filter((s) => s.page === p.page && s.box)
            .map((s) => ({
              key: s.id,
              ord: null,
              box: s.box!,
              tone: s.id === active ? 'acc' : 'warn',
              active: s.id === active,
            }))
          return (
            <div
              key={p.page}
              data-span={spans.find((s) => s.page === p.page && s.id === active)?.id}
            >
              <PageSvg page={p} boxes={boxes} label={`${source.name}, page ${p.page}`} />
            </div>
          )
        })}
      </div>
    )
  }
  if (source.kind === 'text') {
    const marks = spans
      .filter((s) => s.charStart !== null && s.charEnd !== null)
      .sort((a, b) => a.charStart! - b.charStart!)
    const parts: Array<{ text: string; id: string | null }> = []
    let at = 0
    for (const s of marks) {
      if (s.charStart! < at) continue
      parts.push({ text: source.text.slice(at, s.charStart!), id: null })
      parts.push({ text: source.text.slice(s.charStart!, s.charEnd!), id: s.id })
      at = s.charEnd!
    }
    parts.push({ text: source.text.slice(at), id: null })
    return (
      <div ref={ref} className="text-io-ink text-[12.5px] leading-[1.6] whitespace-pre-wrap">
        {parts.map((p, i) =>
          p.id ? (
            <mark
              key={i}
              data-span={p.id}
              className={`rounded-io-tag text-io-ink px-0.5 ${p.id === active ? ACTIVE : MARK}`}
            >
              {p.text}
            </mark>
          ) : (
            <span key={i}>{p.text}</span>
          )
        )}
      </div>
    )
  }
  if (source.kind === 'sheet') {
    const byCell = new Map(
      spans.filter((s) => s.cell).map((s) => [`${s.sheet ?? ''}!${s.cell}`, s.id])
    )
    return (
      <div ref={ref} className="flex flex-col gap-3 overflow-x-auto">
        {source.sheets
          .filter((s) => !s.hidden)
          .map((sh) => (
            <table
              key={sh.name}
              className="text-io-ink border-io-line border-collapse text-[11.5px]"
            >
              <caption className="text-io-ink-3 py-1 text-left text-[11px]">{sh.name}</caption>
              <tbody>
                {sh.rows.slice(0, 120).map((r) => (
                  <tr key={r.r}>
                    <th
                      scope="row"
                      className="text-io-ink-3 border-io-line border px-1.5 font-normal tabular-nums"
                    >
                      {r.r}
                    </th>
                    {r.cells.map((c) => {
                      const id =
                        byCell.get(`${sh.name}!${c.c}${r.r}`) ?? byCell.get(`!${c.c}${r.r}`) ?? null
                      return (
                        <td
                          key={c.c}
                          data-span={id ?? undefined}
                          className={`border-io-line border px-1.5 py-0.5 ${id ? (id === active ? ACTIVE : MARK) : ''}`}
                        >
                          {c.v}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
      </div>
    )
  }
  if (source.kind === 'image')
    return (
      <figure className="m-0 flex flex-col gap-2">
        <img
          src={source.url}
          alt={`${source.name} as received`}
          className="rounded-io-paper border-io-line block w-full border"
        />
        <figcaption className="text-io-ink-3 text-[12px]">Read from a scanned page</figcaption>
      </figure>
    )
  return <p className="text-io-ink-3 m-0 text-[13px]">{source.note}</p>
}
