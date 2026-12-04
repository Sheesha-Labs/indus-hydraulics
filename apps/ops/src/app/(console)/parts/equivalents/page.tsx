import { Card } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { T7Settings } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import Link from 'next/link'
import { DecidePair, OverrideWebsite } from '../../../../components/parts/EquivalentControls'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'
import { equivalentsPage } from '../../../../server/parts/equivalents'

/**
 * Board 165 · Equivalents manager (T7, S29-T04): pairs to decide (newest first; the first card's Apply is the one
 * primary), then every accepted pair: Ops decisions and the website's cross-references, read at query time and
 * never copied (a website row can be overridden in Ops).
 */
const SOURCE: Record<string, string> = {
  website: 'Website',
  learned: 'Learned',
  research: 'Research',
  manual: 'Manual',
  import: 'Import',
}
const TH =
  'border-io-line text-io-ink-3 border-b px-3 py-2 text-left text-[10.5px] font-medium tracking-[0.1em] uppercase'
const TD = 'border-io-line border-b px-3 py-2 align-middle'

export default async function EquivalentsPage() {
  const user = await requireOpsUser().catch(signInFor('/parts/equivalents'))
  const v = await equivalentsPage()
  return (
    <T7Settings
      header={
        <PageHeader
          crumb="Parts"
          title="Equivalents"
          meta={`${v.toDecide.length} to decide · ${v.accepted.length} accepted`}
        />
      }
    >
      <div data-built="equivalents" className="flex flex-col gap-4 p-5">
        {v.toDecide.length ? (
          v.toDecide.map((p, i) => (
            <Card key={p.id} eyebrow={`Equivalent? · ${SOURCE[p.source] ?? p.source}`}>
              <h3 className="m-0 text-[14px] font-medium">
                <Link href={`/parts/${p.a.id}` as Route} className="io-focus hover:underline">
                  {p.a.partNo}
                </Link>{' '}
                ≈{' '}
                <Link href={`/parts/${p.b.id}` as Route} className="io-focus hover:underline">
                  {p.b.partNo}
                </Link>
              </h3>
              {p.evidence.length || p.spellingVariant ? (
                <ul className="text-io-ink-2 m-0 mt-1 mb-2 list-none p-0 text-[12.5px]">
                  {p.spellingVariant ? (
                    <li>Spelling variant: the same number, written differently</li>
                  ) : null}
                  {p.evidence.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              ) : null}
              <DecidePair
                id={p.id}
                suggested={p.relation === 'not_equivalent' ? 'equivalent' : p.relation}
                primary={i === 0}
                merge={
                  p.spellingVariant
                    ? { survivorId: p.a.id, mergedId: p.b.id, isOwner: user.role === 'owner' }
                    : null
                }
              />
            </Card>
          ))
        ) : (
          <Card eyebrow="To decide" text="No pair waits for a decision." />
        )}
        <Card eyebrow={`Accepted · ${v.accepted.length}`}>
          {v.accepted.length ? (
            <table className="w-full border-separate border-spacing-0 text-[12.5px]">
              <thead>
                <tr>
                  <th className={TH}>Part</th>
                  <th className={TH}>Part</th>
                  <th className={TH}>Relation</th>
                  <th className={TH}>Source</th>
                  <th className={TH}>Decided</th>
                </tr>
              </thead>
              <tbody>
                {v.accepted.map((a) => (
                  <tr key={`${a.a.id}${a.b.id}`}>
                    <td className={TD}>
                      <Link href={`/parts/${a.a.id}` as Route} className="io-focus hover:underline">
                        {a.a.partNo}
                      </Link>
                    </td>
                    <td className={TD}>
                      <Link href={`/parts/${a.b.id}` as Route} className="io-focus hover:underline">
                        {a.b.partNo}
                      </Link>
                    </td>
                    <td className={TD}>{a.relation.replace('_', ' ')}</td>
                    <td className={TD}>
                      <Chip
                        tone={a.origin === 'website' ? 'acc' : 'n'}
                        label={SOURCE[a.origin] ?? a.origin}
                      />
                    </td>
                    <td className={TD}>
                      {a.origin === 'website' ? (
                        <OverrideWebsite partAId={a.a.id} partBId={a.b.id} />
                      ) : (
                        (a.decidedAt ?? '—')
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-io-ink-3 m-0 text-[12.5px]">No accepted pair yet.</p>
          )}
        </Card>
      </div>
    </T7Settings>
  )
}
