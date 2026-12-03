import { Card } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { T1Index } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import Link from 'next/link'
import {
  SendSuggestions,
  SuggestionRowActions,
} from '../../../../components/parts/SuggestionControls'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'
import { suggestionsView } from '../../../../server/parts/catalogue-suggest'

/**
 * Board 166 · Catalogue suggestions (T1, S29-T05): parts asked often and not on the website, with the hand-off
 * Sent → Drafted → Published. The primary sends the suggested ones to the website team (the Owner); each row can
 * preview the exact, supplier-free payload. Ops only reads the catalogue and posts suggestions.
 */
const STATUS: Record<string, { tone: 'ok' | 'warn' | 'n' | 'acc' | 'bad'; label: string }> = {
  suggested: { tone: 'acc', label: 'Suggested' },
  sent: { tone: 'warn', label: 'Sent' },
  drafted: { tone: 'warn', label: 'Drafted' },
  published: { tone: 'ok', label: 'Published' },
  declined: { tone: 'n', label: 'Declined' },
  not_suggested: { tone: 'n', label: 'Not suggested' },
}
const TH =
  'border-io-line text-io-ink-3 border-b px-3 py-2 text-left text-[10.5px] font-medium tracking-[0.1em] uppercase'
const TD = 'border-io-line border-b px-3 py-2 align-top'

export default async function CatalogueSuggestionsPage() {
  const user = await requireOpsUser().catch(signInFor('/parts/catalogue-suggestions'))
  const v = await suggestionsView()
  const reason = !v.sendable
    ? 'Nothing at the threshold'
    : !v.configured
      ? 'The website endpoint is not live yet (S21 cutover)'
      : user.role !== 'owner'
        ? 'The Owner sends suggestions'
        : null
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Parts"
          title="Catalogue suggestions"
          actions={<SendSuggestions n={v.sendable} disabledReason={reason} />}
        />
      }
    >
      <div
        data-built="catalogue-suggestions"
        className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-4"
      >
        <section className="border-io-line rounded-io-card bg-io-card overflow-hidden border">
          {v.rows.length ? (
            <table className="w-full border-separate border-spacing-0 text-[12.5px]">
              <thead>
                <tr>
                  <th className={TH}>Part</th>
                  <th className={TH}>Asked</th>
                  <th className={TH}>Status</th>
                  <th className={TH}>When</th>
                  <th className={TH}>Payload</th>
                </tr>
              </thead>
              <tbody>
                {v.rows.map((r) => (
                  <tr key={r.id}>
                    <td className={TD}>
                      <Link
                        href={`/parts/${r.partId}` as Route}
                        className="io-focus font-medium hover:underline"
                      >
                        {r.partNo}
                      </Link>
                      {r.description ? (
                        <span className="text-io-ink-3 block text-[12px]">{r.description}</span>
                      ) : null}
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      asked {r.asked} times by {r.clients} clients in {v.threshold.windowMonths}{' '}
                      months
                    </td>
                    <td className={TD}>
                      <Chip tone={STATUS[r.status]!.tone} label={STATUS[r.status]!.label} />
                      {r.lastError ? (
                        <span className="text-io-bad block text-[12px]">{r.lastError}</span>
                      ) : null}
                    </td>
                    <td className={TD}>{r.when ?? '—'}</td>
                    <td className={TD}>
                      <SuggestionRowActions id={r.id} canDecline={r.status === 'suggested'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-io-ink-3 m-0 p-4 text-[12.5px]">No part is at the threshold yet.</p>
          )}
        </section>
        <div className="flex flex-col gap-3">
          <Card
            eyebrow="Only two connections"
            items={[
              {
                key: 'read',
                mark: null,
                title: 'Read the catalogue',
                sub: 'Through the catalogue views',
              },
              {
                key: 'send',
                mark: null,
                title: 'Send suggestions',
                sub: 'Signed, supplier-free, to the website team',
              },
            ]}
          />
          <Card
            eyebrow="Threshold"
            text={`${v.threshold.minAsks} asks by ${v.threshold.minClients} clients in ${v.threshold.windowMonths} months${v.threshold.awaiting ? ' · Default · awaiting sign-off' : ''}`}
          />
          <Card
            eyebrow="Hand-off"
            text="Sent → Drafted (a hidden product draft on the website) → Published (live on the website). The website team finishes and publishes it."
          />
        </div>
      </div>
    </T1Index>
  )
}
