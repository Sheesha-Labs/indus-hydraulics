'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import {
  decideImportCandidateAction,
  keepCompaniesSeparateAction,
} from '../../app/(console)/history-import/actions/review'
import type { CompanyRow, MergePair } from '../../data/history-import-review'

/**
 * Board 118 · Review companies (S20-T05). The table (company, country, contacts, seen, volume, evidence, type with
 * confidence) with Accept · Merge · Skip per row; a merge pair card (Merge keeps the other as a site and alias, or
 * Keep separate); a "Not a company?" card (a contact under a company, a person, or skip).
 */
const TYPE: Record<string, string> = {
  client: 'Client',
  supplier: 'Supplier',
  forwarder: 'Forwarder',
  not_a_company: 'Not a company?',
}
const CONF: Record<string, string> = { sure: 'Sure', likely: 'Likely', unsure: 'Check' }

function typeChip(r: CompanyRow) {
  if (r.flag === 'not_a_company') return <Chip tone="warn" label="Not a company?" />
  if (r.flag === 'merge') return <Chip tone="warn" label="Merge?" />
  return (
    <Chip
      tone={r.confidence === 'sure' ? 'ok' : r.confidence === 'likely' ? 'acc' : 'warn'}
      label={`${TYPE[r.type] ?? r.type} · ${CONF[r.confidence]}`}
    />
  )
}

export default function ReviewCompanies({
  jobId,
  rows,
  pairs,
  notACompany,
  companies,
}: {
  jobId: string
  rows: CompanyRow[]
  pairs: MergePair[]
  notACompany: CompanyRow | null
  companies: Array<{ id: string; name: string }>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const [nac, setNac] = useState<'contact_under' | 'person' | 'skip'>('contact_under')
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? '')
  const act = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn()
      setMessage(r.success ? null : (r.error ?? 'That did not work.'))
      router.refresh()
    })
  const pair = pairs[0]
  return (
    <div className="flex flex-col gap-4 px-7 py-5">
      {rows.length ? (
        <table className="border-io-line bg-io-card rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
          <thead>
            <tr className="io-eyebrow text-left">
              {['Company', 'Country', 'Contacts', 'Seen', 'Volume', 'Evidence', 'Type', ''].map(
                (h) => (
                  <th
                    key={h || 'actions'}
                    scope="col"
                    className="px-3 py-3 font-normal first:pl-4.5"
                  >
                    {h}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.flag ? 'bg-io-flag-row' : ''}>
                <td className="border-io-line border-t py-3 pr-3 pl-4.5">
                  <span className="text-io-ink block text-[13px] font-medium">{r.name}</span>
                  <span className="text-io-ink-2 block">{r.domain ?? '—'}</span>
                </td>
                <td className="border-io-line border-t px-3">{r.country ?? '—'}</td>
                <td className="border-io-line border-t px-3 tabular-nums">{r.contacts}</td>
                <td className="border-io-line border-t px-3 tabular-nums">{r.seen ?? '—'}</td>
                <td className="border-io-line border-t px-3 tabular-nums">{r.volume}</td>
                <td className="border-io-line text-io-ink-2 max-w-[220px] border-t px-3">
                  {r.evidence ? `“${r.evidence}”` : '—'}
                </td>
                <td className="border-io-line border-t px-3">{typeChip(r)}</td>
                <td className="border-io-line border-t px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    className="io-focus text-io-accent"
                    disabled={pending}
                    onClick={() =>
                      act(() =>
                        decideImportCandidateAction({
                          jobId,
                          candidateId: r.id,
                          decision: 'accept',
                        })
                      )
                    }
                  >
                    Accept
                  </button>
                  <span className="text-io-ink-3"> · </span>
                  <button
                    type="button"
                    className="io-focus text-io-accent"
                    disabled={pending}
                    onClick={() =>
                      act(() =>
                        decideImportCandidateAction({ jobId, candidateId: r.id, decision: 'skip' })
                      )
                    }
                  >
                    Skip
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-io-ink-2 m-0 text-[13px]">Nothing left to check on this tab.</p>
      )}
      {message ? (
        <p role="alert" className="text-io-bad m-0 text-[12.5px]">
          {message}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-4">
        {pair ? (
          <section
            aria-label="Merge pair"
            className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <div className="flex items-center justify-between">
              <p className="io-eyebrow m-0">Merge pair</p>
              <Chip tone="acc" label="Likely" />
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3 text-[13px]">
              <div>
                <p className="text-io-ink m-0 font-medium">{pair.a.name}</p>
                <p className="text-io-ink-2 m-0 text-[12px]">
                  {pair.a.domain ?? '—'} · {pair.a.volume}
                </p>
              </div>
              <span aria-hidden="true" className="text-io-ink-3">
                ⇄
              </span>
              <div>
                <p className="text-io-ink m-0 font-medium">{pair.b.name}</p>
                <p className="text-io-ink-2 m-0 text-[12px]">
                  {pair.b.domain ?? '—'} · {pair.b.volume}
                </p>
              </div>
            </div>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              {pair.reason}. Merge, keeping {pair.b.name} as a site?
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  act(async () => {
                    const keep = await decideImportCandidateAction({
                      jobId,
                      candidateId: pair.a.id,
                      decision: 'accept',
                    })
                    if (!keep.success) return keep
                    return decideImportCandidateAction({
                      jobId,
                      candidateId: pair.b.id,
                      decision: 'merge',
                      mergeWith: pair.a.id,
                    })
                  })
                }
              >
                Merge
              </Button>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  act(() => keepCompaniesSeparateAction({ jobId, a: pair.a.id, b: pair.b.id }))
                }
              >
                Keep separate
              </Button>
            </div>
          </section>
        ) : (
          <div />
        )}
        {notACompany ? (
          <section
            aria-label="Not a company"
            className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
          >
            <div className="flex items-center justify-between">
              <p className="io-eyebrow m-0">Not a company</p>
              <Chip tone="warn" label="Check" />
            </div>
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              {notACompany.name} writes from {notACompany.domain ?? 'a personal address'}.
            </p>
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="sr-only">Keep this sender as</legend>
              {(
                [
                  ['contact_under', 'Keep as a contact under a company'],
                  ['person', 'Keep as a person'],
                  ['skip', 'Skip'],
                ] as const
              ).map(([v, label]) => (
                <label
                  key={v}
                  className={`rounded-io-ctl flex items-center gap-3 border px-3.5 py-3 text-[13px] ${nac === v ? 'border-io-accent' : 'border-io-line'}`}
                >
                  <input
                    type="radio"
                    name="nac"
                    className="io-focus accent-io-accent"
                    checked={nac === v}
                    onChange={() => setNac(v)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            {nac === 'contact_under' ? (
              <label className="flex flex-col gap-1 text-[12.5px]">
                <span className="text-io-ink-2">Company</span>
                <select
                  className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-9 border px-2"
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  act(() =>
                    nac === 'skip'
                      ? decideImportCandidateAction({
                          jobId,
                          candidateId: notACompany.id,
                          decision: 'skip',
                        })
                      : decideImportCandidateAction({
                          jobId,
                          candidateId: notACompany.id,
                          decision: 'accept',
                          choice:
                            nac === 'person'
                              ? { as: 'person' }
                              : { as: 'contact_under', companyId },
                        })
                  )
                }
              >
                Save
              </Button>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  )
}
