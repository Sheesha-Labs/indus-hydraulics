'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { toHistoryMonths, type HistoryMonths, type ImportSourceKey } from '@indus/ops-core'
import { Button, Checkbox, Segmented } from '@indus/ops-ui/controls'
import { Dropzone } from '@indus/ops-ui/form'
import { Banner } from '@indus/ops-ui/status'
import {
  confirmImportUploadAction,
  createImportUploadAction,
  estimateImportScopeAction,
  saveImportDraftAction,
  startImportAction,
} from '../../app/(console)/history-import/actions/setup'
import type { ImportSetupData } from '../../data/history-import'
import type { ScopeEstimate } from '../../server/import/estimate'
import EstimateCard from './EstimateCard'
import ExclusionsDrawer from './ExclusionsDrawer'
import GuaranteesCard from './GuaranteesCard'
import SourceCard from './SourceCard'

/**
 * Board 116 · Bring in the history (S20-T03). Four sources with switches, dropped folders, what is skipped, a live
 * estimate against the one-time budget, the two promises, the "no storefront deploy in the last hour" tick and Start
 * import (the one primary). The draft is saved as the switches move; nothing starts until Start.
 */
const DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
})
const n = (v: number | null | undefined) =>
  v === null || v === undefined ? '…' : v.toLocaleString('en-US')

export default function ImportSetup({ data }: { data: ImportSetupData }) {
  const [jobId, setJobId] = useState<string | null>(data.draft.id)
  const [sources, setSources] = useState<ImportSourceKey[]>(data.draft.sources)
  const [months, setMonths] = useState<HistoryMonths>(data.draft.monthsBack)
  const [est, setEst] = useState<ScopeEstimate | null>(null)
  const [counts, setCounts] = useState({
    rules: data.draft.ruleCount,
    never: data.draft.neverCount,
  })
  const [folders, setFolders] = useState(data.draft.folders)
  const [tick, setTick] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const saving = useRef<Promise<string | null> | null>(null)

  const on = (s: ImportSourceKey) => sources.includes(s)
  const flip = (s: ImportSourceKey) => (v: boolean) =>
    setSources((cur) => (v ? [...new Set([...cur, s])] : cur.filter((x) => x !== s)))

  const ensureDraft = useCallback(async (): Promise<string | null> => {
    if (!sources.length) return null
    const r = await saveImportDraftAction({ jobId, sources, monthsBack: months })
    if (!r.success) {
      setError(r.error)
      return null
    }
    setJobId(r.data.id)
    return r.data.id
  }, [jobId, sources, months])

  useEffect(() => {
    if (!sources.length) return
    setEst(null)
    const t = setTimeout(() => {
      saving.current = ensureDraft()
      void estimateImportScopeAction({ sources, monthsBack: months }).then((r) => {
        if (r.success) setEst(r.data)
      })
    }, 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, months])

  const sales = est?.mailboxes.gmail_sales
  const purchase = est?.mailboxes.gmail_purchase
  const zoho = est?.zoho
  const legacy = est?.legacy
  const overBudget = !!est && est.usd > data.draft.budgetUsd
  const mailDown = (b: typeof sales) =>
    !!b &&
    !['live', 'backfilling', 'behind', 'limit_reached', 'backfill_paused', 'resyncing'].includes(
      b.status
    )

  return (
    <div data-built="history-import-setup" className="grid grid-cols-[1fr_400px] gap-5 px-7 py-6">
      <div className="flex min-w-0 flex-col gap-4">
        <p className="io-eyebrow m-0">Sources</p>
        <div className="grid grid-cols-2 gap-4">
          <SourceCard
            title={sales?.address ?? 'sales@ mailbox'}
            on={on('gmail_sales')}
            onChange={flip('gmail_sales')}
            disabled={!sales || mailDown(sales)}
            rows={[
              {
                label: mailDown(sales) ? 'Disconnected' : sales ? 'Connected' : 'Not connected',
                value: 'Client mailbox',
              },
              {
                label: 'Range',
                value: (
                  <Segmented
                    size="sm"
                    aria-label="Range"
                    value={String(months) as '3' | '12' | '24'}
                    onValueChange={(v) => setMonths(toHistoryMonths(v))}
                    options={[
                      { value: '3', label: '3 months' },
                      { value: '12', label: '12 months' },
                      { value: '24', label: '24 months' },
                    ]}
                  />
                ),
              },
            ]}
            foot={
              !sales || mailDown(sales) ? (
                <Link className="io-focus text-io-accent" href="/settings/mailboxes">
                  Connect the client mailbox in Settings › Mailboxes
                </Link>
              ) : sales.messages === 0 ? (
                'Nothing to read in this range'
              ) : (
                `About ${n(sales.threads)} threads`
              )
            }
          />
          <SourceCard
            title={purchase?.address ?? 'purchase@ mailbox'}
            on={on('gmail_purchase')}
            onChange={flip('gmail_purchase')}
            disabled={!purchase || mailDown(purchase)}
            rows={[
              {
                label: mailDown(purchase)
                  ? 'Disconnected'
                  : purchase
                    ? 'Connected'
                    : 'Not connected',
                value: 'Supplier mailbox',
              },
              { label: 'Range', value: `${months} months` },
            ]}
            foot={
              !purchase || mailDown(purchase) ? (
                <Link className="io-focus text-io-accent" href="/settings/mailboxes">
                  Connect the supplier mailbox in Settings › Mailboxes
                </Link>
              ) : (
                `About ${n(purchase.threads)} threads`
              )
            }
          />
          <SourceCard
            title="Zoho Books"
            on={on('zoho_books')}
            onChange={flip('zoho_books')}
            disabled={zoho ? !zoho.connected : false}
            rows={[
              {
                label: 'Connection',
                value: zoho?.connected
                  ? `Read-only · connected ${zoho.connectedAt ? DATE.format(new Date(zoho.connectedAt)) : ''}`
                  : 'Not connected',
              },
              {
                label: 'Found',
                value: zoho?.connected
                  ? `${zoho.estimates} estimates · ${zoho.invoices} invoices · ${zoho.contacts} contacts`
                  : '—',
              },
            ]}
            foot={
              zoho && !zoho.connected ? (
                <Link className="io-focus text-io-accent" href="/settings/integrations">
                  Connect read-only
                </Link>
              ) : (
                'INDUS/Q estimates, contacts, invoices'
              )
            }
          />
          <SourceCard
            title="Previous website-admin records"
            on={on('legacy_admin')}
            onChange={flip('legacy_admin')}
            disabled={est ? !legacy : false}
            rows={
              legacy
                ? [
                    { label: 'Enquiries', value: `${n(legacy.enquiries)} with lines` },
                    {
                      label: 'Suppliers (research)',
                      value: `${n(legacy.suppliers)} with contact evidence`,
                    },
                    { label: 'Supplier offers', value: n(legacy.supplierOffers) },
                    { label: 'INDUS/Q quotations', value: `${n(legacy.quotations)} with PDFs` },
                    {
                      label: 'Accounts · contacts',
                      value: `${n(legacy.accounts)} · ${n(legacy.contacts)}`,
                    },
                    { label: 'Call-backs', value: n(legacy.callbacks) },
                  ]
                : [
                    {
                      label: est ? 'Not available' : 'Counting…',
                      value: est ? 'the import role is not set up' : '',
                    },
                  ]
            }
            foot={
              data.previousLegacy
                ? `Last record ${DATE.format(new Date(data.previousLegacy.at))} · imported once`
                : undefined
            }
          />
        </div>
        <Dropzone
          title="Drop folders of old quotation PDFs, Excel trackers or directory lists"
          text={
            folders.length
              ? folders.map((f) => `${f.folder} (${f.files} files) added`).join(' · ')
              : 'PDF, Excel, CSV or Word, 20 MB a file. A sheet with the directory columns (name, type, domain …) adds companies.'
          }
          accept={['.pdf', '.xlsx', '.xls', '.docx', '.csv']}
          upload={async (file) => {
            const id = jobId ?? (await (saving.current ?? ensureDraft()))
            if (!id) return { success: false, error: 'Choose a source first.' }
            const folder =
              (file as File & { webkitRelativePath?: string }).webkitRelativePath?.split('/')[0] ||
              null
            const slot = await createImportUploadAction({
              jobId: id,
              name: file.name,
              size: file.size,
              folder,
            })
            if (!slot.success) return slot
            const put = await fetch(slot.data.uploadUrl, {
              method: 'PUT',
              body: file,
              headers: { 'content-type': file.type || 'application/octet-stream' },
            })
            if (!put.ok) return { success: false, error: 'The upload did not arrive. Try again.' }
            const done = await confirmImportUploadAction({
              jobId: id,
              key: slot.data.key,
              filename: file.name,
            })
            if (!done.success) return done
            const f = slot.data.key.split('/')[1] ?? 'files'
            setFolders((cur) => {
              const hit = cur.find((x) => x.folder === f)
              return hit
                ? cur.map((x) => (x.folder === f ? { ...x, files: x.files + 1 } : x))
                : [...cur, { folder: f, files: 1 }]
            })
            if (!on('uploaded_files')) setSources((cur) => [...cur, 'uploaded_files'])
            return { success: true, data: { fileId: done.data.fileId } }
          }}
        />
      </div>

      <aside aria-label="Before you start" className="flex flex-col gap-4">
        <section
          aria-label="Skip"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4.5 py-4"
        >
          <p className="io-eyebrow m-0">Skip</p>
          <div className="border-io-line border-t pt-3">
            <p className="text-io-ink m-0 text-[13px]">Senders and labels</p>
            <p className="text-io-ink-2 m-0 mt-0.5 text-[12px]">
              Banks, newsletters, personal, Indus/Ignore · {counts.rules} rules
            </p>
          </div>
          <div className="border-io-line border-t pt-3">
            <p className="text-io-ink m-0 text-[13px]">Never import</p>
            <p className="text-io-ink-2 m-0 mt-0.5 text-[12px]">
              Family threads · {counts.never} addresses · never shown in review
            </p>
          </div>
          <ExclusionsDrawer
            jobId={jobId}
            rules={data.draft.exclusions?.senderRules ?? []}
            never={data.draft.exclusions?.neverImport ?? null}
            neverDomains={data.draft.exclusions?.neverImportDomains ?? null}
            neverCount={counts.never}
            isOwner={data.isOwner}
            onBeforeOpen={() => saving.current ?? ensureDraft()}
            onSaved={(c) => setCounts({ rules: c.rules, never: c.neverImport })}
          />
        </section>
        <EstimateCard
          hours={est?.hours ?? null}
          usd={est?.usd ?? null}
          budgetUsd={data.draft.budgetUsd}
          loading={!est}
        />
        {overBudget ? (
          <Banner tone="warn" title="The estimate is above the one-time budget">
            The Owner can raise it in Settings › Data before you start.
          </Banner>
        ) : null}
        <GuaranteesCard />
        <Checkbox
          checked={tick}
          onChange={(e) => setTick(e.currentTarget.checked)}
          label="No storefront deploy or IndexNow submission in the last hour"
          sub="The import shares the database pooler with the website."
        />
        <Button
          variant="primary"
          className="h-12 w-full"
          disabled={pending || !tick || !sources.length || overBudget || !est}
          onClick={() =>
            start(async () => {
              const id = jobId ?? (await ensureDraft())
              if (!id) return
              const r = await startImportAction({ jobId: id, noDeployInLastHour: true })
              if (r && !r.success) setError(r.error)
            })
          }
        >
          Start import
        </Button>
        {error ? (
          <p role="alert" className="text-io-bad m-0 text-[12.5px]">
            {error}
          </p>
        ) : null}
      </aside>
    </div>
  )
}
