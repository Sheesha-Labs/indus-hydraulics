import { fromSearchRecord, parseReference, toSearchQuery, type SearchParams } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { ButtonLink, Segmented } from '@indus/ops-ui/controls'
import { SearchState } from '@indus/ops-ui/states'
import { PageHeader } from '@indus/ops-ui/shell'
import { T1Index } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import SavedSearches, { SaveSearch } from '../../../components/search/SavedSearches'
import {
  savedSearches,
  searchAttachmentsOrSlow,
  searchEmailsPage,
  searchRecordsPage,
} from '../../../data/search'
import { requireOpsUser } from '../../../lib/access'
import type { OpsUser } from '../../../lib/access-core'
import { signInFor } from '../../../lib/page-access'
import { answerQuestion } from '../../../server/search/answer-question'
import { didYouMean, noResultsSentence } from '../../../server/search/did-you-mean'
import {
  searchImportHistory,
  searchMailFor,
  zohoImportable,
} from '../../../server/search/not-imported'

const TYPES: ReadonlyArray<{ value: string; label: string; type?: SearchParams['type'] }> = [
  { value: 'all', label: 'All' },
  { value: 'enquiry', label: 'Enquiries', type: ['enquiry'] },
  { value: 'quotation', label: 'Quotations', type: ['quotation'] },
  { value: 'order', label: 'Orders', type: ['order'] },
  {
    value: 'supplier',
    label: 'Supplier side',
    type: ['supplier_rfq', 'supplier_quote', 'supplier_po'],
  },
  { value: 'part', label: 'Parts', type: ['part'] },
  { value: 'company', label: 'Companies', type: ['company', 'contact'] },
  { value: 'emails', label: 'Emails', type: ['emails'] },
  { value: 'attachments', label: 'Attachments', type: ['attachments'] },
]

function typeValue(p: SearchParams): string {
  const key = [...(p.type ?? [])].sort().join(',')
  return (
    TYPES.find((t) => [...(t.type ?? [])].sort().join(',') === key)?.value ??
    (key ? 'custom' : 'all')
  )
}

function yearStart(): string {
  return `${new Date().getUTCFullYear()}-01-01`
}

/**
 * Board 209 · Search (T1, S31-T03): records, then emails, then attachments for one query, every filter in the URL
 * (chips edit one parameter each). From a question (?ask=1) the Assistant's answer and the query it ran sit above
 * the results. Save search is secondary; there is no primary on this page.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/search'))
  const raw = await searchParams
  const p = fromSearchRecord(raw)
  const ask = raw.ask === '1' && p.q.length >= 3
  const [records, saved, answer] = await Promise.all([
    searchRecordsPage(p, user),
    savedSearches(user.id),
    ask ? answerQuestion(p.q, user) : Promise.resolve(null),
  ])
  const href = (patch: Partial<SearchParams>) =>
    `/search?${toSearchQuery({ ...p, cursor: undefined }, patch)}` as Route
  const tv = typeValue(p)
  const helperHidden =
    user.role !== 'owner' &&
    !user.canSeeMargins &&
    records.rows.some((r) => r.kind === 'quotation' || r.kind === 'order')
  const dateValue =
    p.dateFrom === yearStart() && !p.dateTo ? 'year' : p.dateFrom || p.dateTo ? 'custom' : 'any'
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Search"
          title={p.q ? `“${p.q}”` : 'Search'}
          meta={records.summary}
          actions={<SaveSearch params={p} defaultName={p.q || 'Search'} />}
          search={
            <form action="/search" method="get" role="search" className="flex items-center gap-3">
              <input
                type="search"
                name="q"
                defaultValue={p.q}
                aria-label="Search"
                placeholder="Any reference, name, part number or words"
                className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-9 w-[420px] border px-3 text-[13px]"
              />
            </form>
          }
          filters={
            <div className="flex flex-wrap items-center gap-3">
              <Segmented
                aria-label="Type"
                value={tv}
                options={TYPES.map((t) => ({ value: t.value, label: t.label }))}
                hrefFor={(v) => href({ type: TYPES.find((t) => t.value === v)?.type })}
              />
              <Segmented
                aria-label="Date"
                value={dateValue}
                options={[
                  { value: 'any', label: 'Any date' },
                  { value: 'year', label: 'This year' },
                ]}
                hrefFor={(v) =>
                  v === 'year'
                    ? href({ dateFrom: yearStart(), dateTo: undefined })
                    : href({ dateFrom: undefined, dateTo: undefined })
                }
              />
              <Segmented
                aria-label="Mailbox"
                value={p.mailbox ?? 'any'}
                options={[
                  { value: 'any', label: 'Any mailbox' },
                  { value: 'sales', label: 'sales@' },
                  { value: 'purchase', label: 'purchase@' },
                ]}
                hrefFor={(v) =>
                  href({ mailbox: v === 'any' ? undefined : (v as 'sales' | 'purchase') })
                }
              />
              {p.client ? <Chip label="Client" href={href({ client: undefined })} /> : null}
              {p.supplier ? <Chip label="Supplier" href={href({ supplier: undefined })} /> : null}
              {p.status?.length ? (
                <Chip
                  label={`Status · ${p.status.join(', ')}`}
                  href={href({ status: undefined })}
                />
              ) : null}
              {p.minValue !== undefined ? (
                <Chip
                  label={`Value ≥ ${p.currency ?? ''} ${p.minValue}`}
                  href={href({ minValue: undefined, currency: undefined })}
                />
              ) : null}
            </div>
          }
        />
      }
      preview={<SavedSearches rows={saved} />}
      previewLabel="Saved searches"
    >
      <div data-built="search" className="flex flex-col gap-4">
        {answer?.kind === 'fallback' ? (
          <SearchState
            variant="ai_unavailable"
            title="The Assistant could not answer that"
            text={answer.note}
          />
        ) : null}
        {records.total === 0 && p.q ? (
          <Missing q={p.q} mail={raw.mail === '1'} href={href} />
        ) : null}
        {helperHidden ? (
          <SearchState
            variant="helper_restricted"
            title="Margin hidden"
            text="Quotation opens with prices; margin, landed cost and gross profit are hidden."
            bare
            headingLevel={3}
          />
        ) : null}
        {answer?.kind === 'answer' ? (
          <Card eyebrow="Query the Assistant ran">
            <p className="text-io-ink m-0 text-[14px]">{answer.answer}</p>
            <p className="text-io-ink-3 m-0 mt-1 text-[12px]">{answer.queryText}</p>
          </Card>
        ) : null}
        {records.total > 0 ? (
          <RecordsTable rows={records.rows} hiddenMargin={helperHidden} />
        ) : null}
        {records.nextCursor ? (
          <Link
            href={href({ cursor: records.nextCursor })}
            className="io-focus rounded-io-tag text-io-accent text-[13px]"
          >
            Next 50 →
          </Link>
        ) : null}
        <p className="text-io-ink-3 m-0 text-[12px]">
          Emails and attachments are shown below records, with the matching text highlighted.
        </p>
        <Suspense
          fallback={
            <p className="text-io-ink-3 m-0 text-[12.5px]">Looking in mail and attachments…</p>
          }
        >
          <MailAndFiles p={p} user={user} />
        </Suspense>
      </div>
    </T1Index>
  )
}

function Chip({ label, href }: { label: string; href: Route }) {
  return (
    <Link
      href={href}
      aria-label={`Remove filter: ${label}`}
      className="io-focus rounded-io-pill bg-io-accent-tint text-io-accent px-2.5 py-1 text-[12px] font-medium"
    >
      {label} ×
    </Link>
  )
}

function RecordsTable({
  rows,
  hiddenMargin,
}: {
  rows: Awaited<ReturnType<typeof searchRecordsPage>>['rows']
  hiddenMargin: boolean
}) {
  if (rows.length === 0)
    return (
      <p className="text-io-ink-3 m-0 text-[13px]">
        No record matches. Try fewer words, or another spelling.
      </p>
    )
  return (
    <div className="border-io-line rounded-io-card bg-io-card overflow-hidden border">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-io-line border-b">
            {['Type', 'Reference', 'What', 'Status', 'Value', 'Date'].map((h) => (
              <th
                key={h}
                scope="col"
                className="text-io-ink-3 px-3 py-2 text-left text-[11px] font-medium tracking-[0.06em] uppercase"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-io-line border-b last:border-b-0">
              <td className="text-io-ink-3 px-3 py-2 whitespace-nowrap">{r.kindLabel}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                <Link href={r.href as Route} className="io-focus rounded-io-tag text-io-accent">
                  {r.ref || r.title}
                </Link>
              </td>
              <td className="text-io-ink max-w-[360px] truncate px-3 py-2">{r.title}</td>
              <td className="text-io-ink-2 px-3 py-2 whitespace-nowrap">
                {r.status ?? ''}
                {hiddenMargin && (r.kind === 'quotation' || r.kind === 'order') ? (
                  <span className="rounded-io-pill bg-io-fill text-io-ink-2 ml-2 px-2 text-[11px]">
                    Margin hidden
                  </span>
                ) : null}
              </td>
              <td className="text-io-ink-2 px-3 py-2 text-right whitespace-nowrap">
                {r.value ?? ''}
              </td>
              <td className="text-io-ink-3 px-3 py-2 whitespace-nowrap">{r.date ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** "a «b» c" with the match in a mark. */
function Highlighted({ text }: { text: string }) {
  const parts = text.split(/«([^»]*)»/)
  return (
    <>
      {parts.map((t, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="bg-io-warn-tint text-io-ink rounded-io-tag px-0.5">
            {t}
          </mark>
        ) : (
          <span key={i}>{t}</span>
        )
      )}
    </>
  )
}

async function MailAndFiles({ p, user: _user }: { p: SearchParams; user: OpsUser }) {
  const emails = await searchEmailsPage(p)
  // Attachments run with a 3 s statement budget; a timeout keeps the records and emails on screen (null).
  const files = await searchAttachmentsOrSlow(p)
  if (files === null)
    return (
      <>
        <EmailsCard emails={emails} />
        <SearchState
          variant="slow"
          title="Looking inside attachments took too long"
          text="Record and email results are shown."
          actions={
            <ButtonLink href={`/search?${toSearchQuery(p)}` as Route} variant="secondary" size="sm">
              Try again
            </ButtonLink>
          }
        />
      </>
    )
  return (
    <>
      <EmailsCard emails={emails} />
      <Card title={`Attachments · ${files.length}`} titleAs="h2">
        {files.length === 0 ? (
          <p className="text-io-ink-3 m-0 text-[12.5px]">No attachment matches.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-[13px]">
            {files.map((f) => (
              <li key={f.id} className="flex flex-col">
                <Link
                  href={f.href as Route}
                  className="io-focus rounded-io-tag text-io-ink font-medium hover:underline"
                >
                  {f.filename}
                </Link>
                <span className="text-io-ink-2 text-[12.5px]">
                  Page {f.page} · <Highlighted text={f.snippet} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

/** Board 211: a known reference that is not in Operations, or nothing at all with "Did you mean". */
async function Missing({
  q,
  mail,
  href,
}: {
  q: string
  mail: boolean
  href: (patch: Partial<SearchParams>) => Route
}) {
  const parsed = parseReference(q)
  if (parsed && parsed.match === 'known_format') {
    const [history, zoho, found] = await Promise.all([
      searchImportHistory(parsed, q),
      zohoImportable(parsed),
      mail ? searchMailFor(parsed.canonical) : Promise.resolve(null),
    ])
    return (
      <SearchState
        variant="not_imported"
        title={
          zoho
            ? `${parsed.canonical} is a Zoho estimate not imported yet.`
            : `${parsed.canonical} is not in Operations yet`
        }
        text="It may be older than the history import, or still in its review."
        actions={
          <>
            <ButtonLink
              href={`/search?q=${encodeURIComponent(q)}&mail=1` as Route}
              variant="primary"
              size="sm"
            >
              Search mail
            </ButtonLink>
            <ButtonLink href={'/history-import' as Route} size="sm">
              Search history import
            </ButtonLink>
            {zoho ? (
              <ButtonLink
                href={`/history-import?find=${encodeURIComponent(parsed.canonical)}` as Route}
                size="sm"
              >
                Import this one
              </ButtonLink>
            ) : null}
          </>
        }
      >
        {history.length ? (
          <Card title="In the history import" titleAs="h2">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
              {history.map((h) => (
                <li key={h.id}>
                  <Link href={h.href as Route} className="io-focus rounded-io-tag text-io-accent">
                    {h.entity.replace(/_/g, ' ')} · {h.status.replace(/_/g, ' ')}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        {found ? (
          <Card title={`In mail · ${found.hits.length}`} titleAs="h2">
            {found.failed ? (
              <p className="text-io-warn m-0 text-[12.5px]">
                A mailbox could not be searched just now.
              </p>
            ) : null}
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[13px]">
              {found.hits.map((h) => (
                <li key={`${h.mailbox}:${h.gmailId}`} className="flex flex-col">
                  <span className="text-io-ink font-medium">{h.subject}</span>
                  <span className="text-io-ink-3 text-[12px]">
                    {h.from} · {h.date} · {h.mailbox}
                  </span>
                  <span className="flex gap-3 text-[12.5px]">
                    <a
                      href={h.gmailUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="io-focus rounded-io-tag text-io-accent"
                    >
                      Open in Gmail ↗
                    </a>
                    {h.threadId ? (
                      <Link
                        href={`/mail/all/${h.threadId}` as Route}
                        className="io-focus rounded-io-tag text-io-accent"
                      >
                        Link to…
                      </Link>
                    ) : (
                      <span className="text-io-ink-3">Not synced into Operations yet</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </SearchState>
    )
  }
  const suggestions = await didYouMean(q)
  return (
    <SearchState
      variant="no_results"
      title={noResultsSentence(q, suggestions)}
      actions={
        suggestions.length ? (
          <>
            {suggestions.map((sg, i) => (
              <ButtonLink
                key={sg.text}
                href={href({ q: sg.text })}
                variant={i === 0 ? 'primary' : 'secondary'}
                size="sm"
              >
                {sg.text}
              </ButtonLink>
            ))}
          </>
        ) : undefined
      }
    />
  )
}

function EmailsCard({ emails }: { emails: Awaited<ReturnType<typeof searchEmailsPage>> }) {
  return (
    <Card title={`Emails · ${emails.length}`} titleAs="h2">
      {emails.length === 0 ? (
        <p className="text-io-ink-3 m-0 text-[12.5px]">No email matches.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-[13px]">
          {emails.map((m) => (
            <li key={m.id} className="flex flex-col">
              <Link
                href={m.href as Route}
                className="io-focus rounded-io-tag text-io-ink font-medium hover:underline"
              >
                {m.subject}
              </Link>
              <span className="text-io-ink-3 text-[12px]">
                {m.from} · {m.date}
              </span>
              <span className="text-io-ink-2 text-[12.5px]">
                <Highlighted text={m.snippet} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
