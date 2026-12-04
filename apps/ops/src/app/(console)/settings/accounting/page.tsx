import type { Route } from 'next'
import { Card } from '@indus/ops-ui/card'
import { ButtonLink } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import {
  AccountantEmail,
  MappingSelect,
  PauseSync,
  RefreshReference,
  RetryItem,
} from '../../../../components/settings/accounting/AccountingControls'
import { getAccountingView } from '../../../../data/settings/accounting'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Board 205 · Settings › Accounting (T7 body, S27-T01): Zoho Books is the ledger. The connection's state and its
 * pause, the mapping every push needs (tax rates, accounts, items, currencies, client contacts), the sync direction,
 * the sync log with "Fix mapping · retry", and the accountant's address for the month pack. Connecting, picking the
 * organisation and granting write access stay on Settings › Integrations. The Owner edits; a Helper reads.
 */
const DATETIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const STATE = {
  connected: { tone: 'ok', label: 'Connected' },
  paused: { tone: 'warn', label: 'Paused' },
  disconnected: { tone: 'bad', label: 'Disconnected' },
  not_connected: { tone: 'n', label: 'Not connected' },
} as const

const LOG_TONE = {
  done: 'ok',
  error: 'bad',
  retrying: 'warn',
  paused: 'warn',
  waiting: 'n',
  skipped: 'n',
  dry_run: 'n',
} as const

export default async function SettingsAccountingPage() {
  const user = await requireOpsUser().catch(signInFor('/settings/accounting'))
  const v = await getAccountingView(user)
  const c = v.connection
  const s = STATE[c.status]
  return (
    <div data-built="settings-accounting" className="flex flex-col gap-5">
      <Card eyebrow="Zoho Books">
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <Chip
            tone={s.tone}
            label={c.orgName && c.status === 'connected' ? `${s.label} · ${c.orgName}` : s.label}
          />
          <span className="text-io-ink-2">
            {c.readOnly ? 'Read-only' : 'Read and write'} · pushes{' '}
            {c.pushMode === 'live' ? 'live' : 'in dry run'}
            {c.lastSyncAt ? ` · last read ${DATETIME.format(new Date(c.lastSyncAt))}` : ''}
          </span>
          <span className="flex-1" />
          {v.isOwner && c.status !== 'not_connected' ? (
            <PauseSync paused={c.status === 'paused'} />
          ) : null}
          <ButtonLink size="sm" variant="ghost" href={'/settings/integrations' as Route}>
            Connection and access
          </ButtonLink>
        </div>
        <p className="text-io-ink-2 m-0 mt-2 text-[12.5px]">
          {v.waiting.queued} waiting · {v.waiting.errors} need you · {v.waiting.paused} paused. No
          bank feed in v1. Zoho stays the only ledger.
        </p>
      </Card>

      <Card eyebrow="Mapping">
        <div className="flex flex-col gap-4 text-[12.5px]">
          {v.mapping.sections.map((sec) => (
            <section key={sec.section} aria-label={sec.title} className="flex flex-col gap-2">
              <h3 className="m-0 flex items-center gap-2 text-[13px] font-semibold">
                {sec.title}
                <Chip
                  tone={sec.mapped === sec.total ? 'ok' : 'warn'}
                  label={`${sec.mapped} of ${sec.total}`}
                />
              </h3>
              {sec.rows.length ? (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {sec.rows.map((r) => (
                    <li key={r.key} className="flex flex-wrap items-center gap-3">
                      <span className="w-[220px]">{r.label}</span>
                      {v.isOwner ? (
                        <MappingSelect
                          section={sec.section}
                          localKey={r.key}
                          label={r.label}
                          value={r.zohoId}
                          options={sec.options}
                          disabled={c.status === 'not_connected'}
                        />
                      ) : (
                        <span className="text-io-ink-2">{r.zohoLabel ?? 'Not mapped'}</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-io-ink-2 m-0">Nothing to map yet.</p>
              )}
            </section>
          ))}
          <section aria-label="Contacts" className="flex flex-col gap-2">
            <h3 className="m-0 flex items-center gap-2 text-[13px] font-semibold">
              Contacts
              <Chip
                tone={v.mapping.contacts.linked === v.mapping.contacts.total ? 'ok' : 'warn'}
                label={`${v.mapping.contacts.linked} of ${v.mapping.contacts.total}`}
              />
            </h3>
            <p className="text-io-ink-2 m-0">
              Clients with an open order or invoice. A client not linked yet is linked or created in
              Zoho before its first invoice is pushed (by email domain, TRN, then name). Bank
              details never sync.
            </p>
            {v.mapping.contacts.missing.length ? (
              <p className="m-0">
                Not linked yet: {v.mapping.contacts.missing.map((m) => m.name).join(', ')}
              </p>
            ) : null}
          </section>
          {v.isOwner ? <RefreshReference /> : null}
        </div>
      </Card>

      <Card eyebrow="Sync direction">
        <table className="w-full border-separate border-spacing-0 text-[12.5px]">
          <tbody>
            {[
              ['Quotations', '→', 'Estimates', 'Keep INDUS/Q numbers'],
              [
                'Tax invoices and credit notes',
                '→',
                'Invoices, credit notes',
                'Numbered in step with Zoho',
              ],
              ['Payments', '←', 'Payments received and made', 'Zoho wins on money'],
              ['Clients', '↔', 'Contacts', 'Never bank details'],
            ].map(([a, dir, b, note]) => (
              <tr key={a}>
                <td className="border-io-line border-b px-2 py-1.5">{a}</td>
                <td
                  className="border-io-line border-b px-2 py-1.5 text-center"
                  aria-label={dir === '→' ? 'to Zoho' : dir === '←' ? 'from Zoho' : 'both ways'}
                >
                  {dir}
                </td>
                <td className="border-io-line border-b px-2 py-1.5">{b}</td>
                <td className="text-io-ink-2 border-io-line border-b px-2 py-1.5">{note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card eyebrow="Sync log">
        {v.log.length ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
            {v.log.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2">
                <span className="text-io-ink-3 w-[110px] tabular-nums">
                  {DATETIME.format(new Date(l.at))}
                </span>
                <span aria-label={l.direction === 'push' ? 'to Zoho' : 'from Zoho'}>
                  {l.direction === 'push' ? '→' : '←'}
                </span>
                <span className="w-[110px] capitalize">{l.object}</span>
                <span className="min-w-0 flex-1">{l.summary}</span>
                <Chip
                  tone={LOG_TONE[l.status]}
                  label={
                    l.status === 'dry_run'
                      ? 'Dry run'
                      : l.status.replace(/^\w/, (x) => x.toUpperCase())
                  }
                />
                {v.isOwner && l.status === 'error' && l.itemId ? (
                  <RetryItem itemId={l.itemId} mapping={l.errorKind === 'mapping'} />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-io-ink-2 m-0 text-[12.5px]">Nothing pushed or read yet.</p>
        )}
      </Card>

      <Card eyebrow="Month pack">
        <div className="flex flex-col gap-2 text-[12.5px]">
          <p className="text-io-ink-2 m-0">
            Accountant’s email for the month pack. Empty keeps “Send month pack” off with the
            reason.
          </p>
          {v.isOwner ? (
            <AccountantEmail value={v.accountantEmail} version={v.moneyVersion} />
          ) : (
            <p className="m-0">{v.accountantEmail ?? 'Not set'}</p>
          )}
        </div>
      </Card>
    </div>
  )
}
