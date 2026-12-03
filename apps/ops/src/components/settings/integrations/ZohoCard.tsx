import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { ZohoCardData } from '../../../data/zoho'
import ZohoCardControls from './ZohoCardControls'

/**
 * Settings › Integrations · Zoho Books (S20-T01, board 218 slot; board 116's "Read-only · connected 14 Nov").
 * States: not configured · not connected (Connect read-only) · pick the organisation · connected read-only with
 * the data centre, organisation and last sync · disconnected (Reconnect). The recent pushes list shows the dry-run
 * rows; their payloads are the Owner's only.
 */
const DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
})
const DATETIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function stateLine(z: ZohoCardData): {
  tone: 'ok' | 'warn' | 'bad' | 'n'
  label: string
  line: string
} {
  if (!z.configured)
    return {
      tone: 'n',
      label: 'Not configured',
      line: 'The Zoho Books client is not set up on this server yet.',
    }
  if (z.status === 'connected' && !z.pinned)
    return {
      tone: 'warn',
      label: 'Pick organisation',
      line: 'Connected. Pick the organisation Operations reads.',
    }
  if (z.status === 'connected')
    return {
      tone: 'ok',
      label: z.readOnly ? 'Read-only' : 'Connected',
      line: `${z.readOnly ? 'Read-only' : 'Read and write'} · connected ${z.connectedAt ? DATE.format(new Date(z.connectedAt)) : ''}${z.dataCentre ? ` · ${z.dataCentre.toUpperCase()}` : ''}`,
    }
  if (z.status === 'disconnected' || z.status === 'error')
    return {
      tone: 'bad',
      label: 'Disconnected',
      line: 'Zoho no longer accepts the saved access. Reconnect it.',
    }
  return {
    tone: 'n',
    label: 'Not connected',
    line: 'Connect read-only to bring estimates, invoices and contacts into the history import.',
  }
}

export default function ZohoCard({ zoho }: { zoho: ZohoCardData }) {
  const s = stateLine(zoho)
  return (
    <Card title="Zoho Books" titleAs="h2" className="max-w-[720px]">
      <div data-built="zoho-card" className="flex flex-col gap-3">
        <p className="m-0 flex items-center gap-2 text-[12.5px]">
          <Chip tone={s.tone} label={s.label} />
          <span className="text-io-ink-2">{s.line}</span>
        </p>
        {zoho.status === 'connected' && zoho.pinned ? (
          <dl className="m-0 grid grid-cols-[130px_1fr] gap-x-3.5 gap-y-2 text-[12.5px]">
            <dt className="text-io-ink-2">Organisation</dt>
            <dd className="m-0">{zoho.orgName}</dd>
            <dt className="text-io-ink-2">Last sync</dt>
            <dd className="m-0 tabular-nums">
              {zoho.lastSyncAt ? DATETIME.format(new Date(zoho.lastSyncAt)) : 'Not yet'}
            </dd>
            <dt className="text-io-ink-2">Pushes</dt>
            <dd className="m-0">
              {zoho.pushMode === 'dry_run'
                ? 'Dry run: payloads are built, checked and logged; nothing is written to Zoho until the cutover.'
                : 'Live'}
            </dd>
          </dl>
        ) : null}
        {zoho.isOwner ? <ZohoCardControls zoho={zoho} /> : null}
        {zoho.recent.length ? (
          <section aria-label="Recent pushes" className="border-io-line border-t pt-3">
            <h3 className="io-eyebrow m-0 mb-2">Recent pushes</h3>
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[12.5px]">
              {zoho.recent.map((r) => (
                <li key={r.id} className="flex flex-col gap-1">
                  <span className="flex items-center gap-2">
                    <Chip
                      tone={r.status === 'done' ? 'ok' : r.status === 'error' ? 'bad' : 'n'}
                      label={
                        r.status === 'dry_run'
                          ? 'Dry run'
                          : r.status === 'done'
                            ? 'Done'
                            : r.status === 'error'
                              ? 'Failed'
                              : r.status
                      }
                    />
                    <span>{r.summary}</span>
                    <span className="text-io-ink-3 ml-auto tabular-nums">
                      {DATETIME.format(new Date(r.at))}
                    </span>
                  </span>
                  {r.payload ? (
                    <details>
                      <summary className="io-focus text-io-ink-2 cursor-pointer">Payload</summary>
                      <p className="bg-io-fill rounded-io-ctl m-0 mt-1 max-h-[240px] overflow-auto p-2 text-[11.5px] break-all whitespace-pre-wrap tabular-nums">
                        {r.payload}
                      </p>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </Card>
  )
}
