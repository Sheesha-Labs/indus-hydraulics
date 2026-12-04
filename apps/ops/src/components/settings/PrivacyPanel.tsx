'use client'

import { Note } from '@indus/ops-ui/card'
import { Button, ButtonLink } from '@indus/ops-ui/controls'
import { ConfirmDialog, useToast } from '@indus/ops-ui/overlay'
import { Chip, SignoffTag } from '@indus/ops-ui/status'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import {
  confirmDataRegionAction,
  saveAiStatementAction,
  setPurgeModeAction,
  startExportAction,
  updateRetentionAction,
} from '../../app/(console)/settings/privacy/actions/privacy'
import {
  requestRekeyAction,
  runPurgeNowAction,
} from '../../app/(console)/settings/privacy/actions/security'
import type { PrivacyView } from '../../data/settings-privacy'

const CARD = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4'
const FRAME =
  'io-focus-field border-io-stroke bg-io-card text-io-ink rounded-io-ctl h-io-field min-w-0 border px-3 text-[13px]'
const DAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const size = (n: number | null) =>
  n === null
    ? ''
    : n < 1024 * 1024
      ? `${Math.max(1, Math.round(n / 1024))} KB`
      : `${(n / 1024 / 1024).toFixed(1)} MB`

function Card({ title, children, tag }: { title: string; children: ReactNode; tag?: ReactNode }) {
  return (
    <section className={CARD}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="io-eyebrow m-0 font-normal">{title}</h2>
        {tag}
      </div>
      {children}
    </section>
  )
}

/**
 * Board 217 · Data and privacy (S34-T04). Export everything (Owner), retention (at least 5 years) and the purge
 * mode, links to mailbox deletion and the Assistant log export, and where the data lives with the AI provider
 * statement, confirmed only with the date and pages it was checked against.
 */
export default function PrivacyPanel({ v, isOwner }: { v: PrivacyView; isOwner: boolean }) {
  const [pending, start] = useTransition()
  const { toast } = useToast()
  const router = useRouter()
  const [ai, setAi] = useState({
    text: v.aiStatement.text,
    checkedAt: v.aiStatement.checkedAt ?? '',
    urls: v.aiStatement.sourceUrls.join('\n'),
  })
  const [confirmLive, setConfirmLive] = useState(false)
  const run = (fn: () => Promise<{ success: boolean; error?: string }>, ok: string) =>
    start(async () => {
      const r = await fn()
      if (!r.success) toast({ kind: 'error', title: r.error ?? 'That did not work.' })
      else {
        toast({ kind: 'success', title: ok })
        router.refresh()
      }
    })
  const last = v.exports.find((e) => e.status === 'done')
  const active = v.exports.find((e) => e.status === 'queued' || e.status === 'running')
  return (
    <div
      data-built="settings-privacy"
      className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-start gap-4"
    >
      <div className="flex flex-col gap-4">
        <Card title="Export everything">
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
            CSV for every record type and links to the Gmail threads, as a ZIP. Emailed to you when
            ready; the link works for a day and needs you to be signed in.
          </p>
          {isOwner ? (
            <Button
              variant="primary"
              size="sm"
              className="self-start"
              busy={pending}
              disabled={!!active}
              onClick={() =>
                run(
                  () => startExportAction({}),
                  'Export started. You will get an email when it is ready.'
                )
              }
            >
              {active ? 'Export running…' : 'Start export'}
            </Button>
          ) : (
            <Chip tone="n" label="Owner only" />
          )}
          <span className="text-io-ink-3 text-[12px]">
            {last
              ? `Last export ${DAY.format(new Date(last.finishedAt ?? last.createdAt))} · ${size(last.sizeBytes)}`
              : 'No export yet'}
          </span>
        </Card>
        <Card title="Retention" tag={v.retention.awaiting ? <SignoffTag /> : undefined}>
          <label className="flex items-center gap-3 text-[13px]">
            Keep email bodies and attachments for
            <select
              aria-label="Retention in years"
              disabled={!isOwner || pending}
              defaultValue={String(v.retention.years)}
              onChange={(e) =>
                run(
                  () =>
                    updateRetentionAction({
                      years: Number(e.target.value),
                      version: v.retention.version,
                    }),
                  'Retention saved'
                )
              }
              className={FRAME}
            >
              {[5, 6, 7, 8, 10, 15, 20].map((y) => (
                <option key={y} value={y}>
                  {y} years
                </option>
              ))}
            </select>
          </label>
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
            After that, only the extracted data and a link to Gmail are kept. Gmail itself is not
            touched.
          </p>
          <div className="flex items-center justify-between gap-3 text-[12.5px]">
            <span className="text-io-ink-2">
              Purge:{' '}
              {v.purgeMode.mode === 'live'
                ? 'removes old bodies and files weekly'
                : 'reports only (dry run)'}
              {v.lastPurge ? ` · last run ${DAY.format(new Date(v.lastPurge.at))}` : ''}
            </span>
            {isOwner ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() =>
                  v.purgeMode.mode === 'live'
                    ? run(
                        () => setPurgeModeAction({ mode: 'dry_run', version: v.purgeMode.version }),
                        'Purge set to report only'
                      )
                    : setConfirmLive(true)
                }
              >
                {v.purgeMode.mode === 'live' ? 'Switch to report only' : 'Turn purge on'}
              </Button>
            ) : null}
          </div>
          <ConfirmDialog
            open={confirmLive}
            onOpenChange={setConfirmLive}
            title="Turn the retention purge on?"
            consequences={[
              `Each week, email bodies and attachments older than ${v.retention.years} years are removed from Operations.`,
              'Extracted data and the Gmail links stay; Gmail itself is not touched.',
              'What a run removes cannot be brought back from Operations.',
            ]}
            confirmLabel="Turn purge on"
            onConfirm={async () => {
              const r = await setPurgeModeAction({ mode: 'live', version: v.purgeMode.version })
              if (r.success) router.refresh()
              return r
            }}
          />
        </Card>
        {isOwner ? (
          <Card title="Keys and purge">
            <div className="flex items-center justify-between gap-3 text-[12.5px]">
              <span className="text-io-ink-2">
                {v.lastPurge?.note ?? 'The purge has not run yet.'}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() => run(() => runPurgeNowAction({}), 'Purge started')}
              >
                Run purge now
              </Button>
            </div>
            <div className="flex items-center justify-between gap-3 text-[12.5px]">
              <span className="text-io-ink-2">
                {v.lastRekey?.note ?? 'Secrets are sealed with the active key.'}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() =>
                  run(() => requestRekeyAction({}), 'Re-encrypting with the active key')
                }
              >
                Re-encrypt with the active key
              </Button>
            </div>
            <span className="text-io-ink-3 text-[12px]">
              Client link secret:{' '}
              {v.docToken.rotatedAt
                ? `rotated ${v.docToken.rotatedAt}; ${v.docToken.linksSignedWithPrevious} live link${v.docToken.linksSignedWithPrevious === 1 ? '' : 's'} still need the previous secret${v.docToken.safeToDropPreviousAfter ? ` until ${DAY.format(new Date(v.docToken.safeToDropPreviousAfter))}` : ''}`
                : 'not rotated yet'}
              {v.docToken.previousConfigured ? ' · previous secret set' : ''}
            </span>
          </Card>
        ) : null}
        <Card title="Delete data from a mailbox">
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
            Removes everything read from one mailbox. Records created from it stay unless you choose
            otherwise.
          </p>
          <ButtonLink
            href="/settings/mailboxes"
            variant="secondary"
            size="sm"
            className="self-start"
          >
            Delete mailbox data…
          </ButtonLink>
        </Card>
        <Card title="Audit export">
          <p className="text-io-ink-2 m-0 text-[12.5px]">The Assistant log as CSV. Owner only.</p>
          <ButtonLink href="/assistant/log" variant="secondary" size="sm" className="self-start">
            Export log
          </ButtonLink>
        </Card>
      </div>
      <Card
        title="Where your data goes"
        tag={v.dataRegion.awaiting || v.aiStatement.awaiting ? <SignoffTag /> : undefined}
      >
        <p className="m-0 text-[13px] leading-[1.6]">
          Records and files are stored in Indus Operations&rsquo; own database (
          {v.dataRegion.database}) and file store; the app runs on {v.dataRegion.functions}. Email
          stays in Gmail; Operations keeps a copy of what it reads.
        </p>
        {isOwner && !v.dataRegion.confirmedAt ? (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            disabled={pending}
            onClick={() =>
              run(
                () =>
                  confirmDataRegionAction({
                    database: v.dataRegion.database,
                    functions: v.dataRegion.functions,
                    version: v.dataRegion.version,
                  }),
                'Data region confirmed'
              )
            }
          >
            Confirm the region
          </Button>
        ) : null}
        <Note
          tone={v.aiStatement.checkedAt ? 'plain' : 'warn'}
          title={v.aiStatement.checkedAt ? 'AI provider ·' : 'Text to confirm ·'}
        >
          {v.aiStatement.text}{' '}
          {v.aiStatement.checkedAt
            ? `Checked against Anthropic’s terms on ${DAY.format(new Date(v.aiStatement.checkedAt))}.`
            : 'Not yet checked against the provider’s current terms.'}
        </Note>
        {isOwner ? (
          <details className="flex flex-col gap-2 text-[12.5px]">
            <summary className="text-io-accent io-focus cursor-pointer">Record the check</summary>
            <div className="mt-2 flex flex-col gap-2">
              <textarea
                aria-label="Statement"
                rows={5}
                value={ai.text}
                onChange={(e) => setAi((s) => ({ ...s, text: e.target.value }))}
                className={`${FRAME} h-auto py-2`}
              />
              <label className="flex flex-col gap-1">
                <span className="text-io-ink-2 font-medium">Checked on</span>
                <input
                  type="date"
                  value={ai.checkedAt}
                  onChange={(e) => setAi((s) => ({ ...s, checkedAt: e.target.value }))}
                  className={FRAME}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-io-ink-2 font-medium">Pages checked (one per line)</span>
                <textarea
                  rows={2}
                  value={ai.urls}
                  onChange={(e) => setAi((s) => ({ ...s, urls: e.target.value }))}
                  className={`${FRAME} h-auto py-2`}
                />
              </label>
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                disabled={pending}
                onClick={() =>
                  run(
                    () =>
                      saveAiStatementAction({
                        text: ai.text,
                        checkedAt: ai.checkedAt,
                        sourceUrls: ai.urls.split(/\s+/).filter(Boolean),
                        version: v.aiStatement.version,
                      }),
                    'Statement saved'
                  )
                }
              >
                Save the statement
              </Button>
            </div>
          </details>
        ) : null}
      </Card>
    </div>
  )
}
