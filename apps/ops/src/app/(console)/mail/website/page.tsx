import type { Route } from 'next'
import Link from 'next/link'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { T7Settings } from '@indus/ops-ui/templates'
import NotSpamButton from '../../../../components/intake/NotSpamButton'
import { listWebsiteFolder, type WebsiteRow } from '../../../../data/website-submissions'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * /mail/website · the "Website" folder (S19-T03, board 233's list): every website RFQ and call-back Operations
 * recorded, newest first; spam collapsed under "Auto-closed spam · n this week · Show".
 */
const STATUS: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'n' | 'acc' }> = {
  enquiry_created: { label: 'Enquiry', tone: 'ok' },
  merged: { label: 'Merged', tone: 'acc' },
  received: { label: 'Received', tone: 'n' },
  spam: { label: 'Spam', tone: 'warn' },
  rejected: { label: 'Refused', tone: 'bad' },
}

function Rows({ rows }: { rows: readonly WebsiteRow[] }) {
  return (
    <ol className="m-0 flex list-none flex-col p-0">
      {rows.map((r) => {
        const st = STATUS[r.status] ?? STATUS.received!
        return (
          <li key={r.id} className="border-io-line border-b last:border-b-0">
            <Link
              href={`/mail/website/${r.id}` as Route}
              className="hover:bg-io-row-hover io-focus grid grid-cols-[110px_minmax(0,220px)_minmax(0,1fr)_130px_90px] items-center gap-4 px-5 py-3 text-[12.5px]"
            >
              <span className="text-io-ink-3 tabular-nums">{r.receivedLabel}</span>
              <span className="min-w-0 truncate">
                <span className="font-medium">{r.name}</span>
                {r.company ? <span className="text-io-ink-3"> · {r.company}</span> : null}
              </span>
              <span className="text-io-ink-2 min-w-0 truncate">{r.summary}</span>
              <span className="text-io-ink-3 tabular-nums">{r.enquiryRef ?? ''}</span>
              <Chip tone={st.tone} label={st.label} />
            </Link>
          </li>
        )
      })}
    </ol>
  )
}

export default async function MailWebsitePage() {
  await requireOpsUser().catch(signInFor('/mail/website'))
  const f = await listWebsiteFolder()
  return (
    <T7Settings
      header={
        <PageHeader
          crumb="Mail / sales@"
          title="Website"
          chip={{ label: 'Website', tone: 'acc' }}
        />
      }
    >
      <div data-built="website-folder" className="flex flex-col gap-5">
        <section
          aria-label="Website submissions"
          className="bg-io-card border-io-line rounded-io-card border"
        >
          {f.rows.length ? (
            <Rows rows={f.rows} />
          ) : (
            <p className="text-io-ink-3 m-0 px-5 py-4 text-[12.5px]">
              No website submissions yet. While the website route is “admin”, forms reach the
              website only.
            </p>
          )}
        </section>
        {f.spamThisWeek ? (
          <details className="bg-io-card border-io-line rounded-io-card border">
            <summary className="io-focus text-io-ink-2 cursor-pointer px-5 py-3 text-[12.5px]">
              Auto-closed spam · {f.spamThisWeek} this week · Show
            </summary>
            <ol className="m-0 flex list-none flex-col p-0">
              {f.spam.map((r) => (
                <li
                  key={r.id}
                  className="border-io-line flex items-center justify-between gap-4 border-t px-5 py-3 text-[12.5px]"
                >
                  <Link
                    href={`/mail/website/${r.id}` as Route}
                    className="io-focus rounded-io-tag min-w-0 truncate hover:underline"
                  >
                    <span className="text-io-ink-2 tabular-nums">{r.receivedLabel}</span> ·{' '}
                    <span className="font-medium">{r.name}</span> · {r.summary}
                  </Link>
                  <NotSpamButton id={r.id} name={r.name} />
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>
    </T7Settings>
  )
}
