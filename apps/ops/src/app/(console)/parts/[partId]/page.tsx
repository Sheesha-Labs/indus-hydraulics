import { Card } from '@indus/ops-ui/card'
import { Segmented } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { T7Settings } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import PartNoteForm from '../../../../components/parts/PartNoteForm'
import PriceChart from '../../../../components/parts/PriceChart'
import { getPartPage } from '../../../../data/part-page'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'
import { recordId, routeParam } from '../../../../lib/route-params'

/**
 * Board 163 · Part page (T7, S29-T02): the part, its equivalents, the price history (each point at its own FX), the
 * supplier quotes and Indus quotations, who asked, the best suppliers, the typical margin (masked for a Helper
 * without margins), the website link and the notes. "Add note" is the only primary.
 */
const money = (v: string | null) =>
  v == null
    ? '—'
    : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const TH =
  'border-io-line text-io-ink-3 border-b px-3 py-2 text-left text-[10.5px] font-medium tracking-[0.1em] uppercase'
const TD = 'border-io-line border-b px-3 py-2 align-top'

export default async function PartPage({
  params,
  searchParams,
}: {
  params: Promise<{ partId: string }>
  searchParams: Promise<{ ccy?: string }>
}) {
  const { partId } = await params
  const user = await requireOpsUser().catch(signInFor(`/parts/${partId}`))
  routeParam(recordId, partId)
  const ccy = (await searchParams).ccy === 'USD' ? 'USD' : 'AED'
  const p = await getPartPage(partId, user)
  if (!p) notFound()
  if ('mergedInto' in p) redirect(`/parts/${p.mergedInto}` as Route)
  return (
    <T7Settings
      header={
        <PageHeader
          crumb="Directory · Parts"
          title={p.partNo}
          meta={[p.brand, p.description].filter(Boolean).join(' · ') || undefined}
          {...(p.trade ? { tag: p.trade } : {})}
        />
      }
      aside={
        <div className="flex flex-col gap-3 p-4">
          <Card
            eyebrow="Best suppliers"
            {...(p.best.length
              ? {
                  items: p.best.map((b) => ({
                    key: b.companyId,
                    mark: null,
                    title: `${b.label} · AED ${money(b.aed)}`,
                    sub: b.reasons.join(' · '),
                  })),
                }
              : { text: 'No supplier has quoted this part yet.' })}
          />
          {p.margin ? (
            <Card
              eyebrow="Typical margin"
              text={
                p.margin.medianPct == null
                  ? 'Not quoted yet.'
                  : `${p.margin.medianPct}% over ${p.margin.count} quotation${p.margin.count === 1 ? '' : 's'}, won ${p.margin.won}`
              }
            />
          ) : null}
          <Card
            eyebrow="Catalogue"
            {...(p.website.url
              ? { link: { label: 'On the website ↗', href: p.website.url, external: true } }
              : {
                  text: `Not on the website · asked ${p.website.asked12m} time${p.website.asked12m === 1 ? '' : 's'} in 12 months`,
                  link: { label: 'Catalogue suggestions', href: '/parts/catalogue-suggestions' },
                })}
          />
          <Card eyebrow="Notes">
            <PartNoteForm partId={p.id} />
            {p.notes.length ? (
              <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
                {p.notes.map((n) => (
                  <li key={n} className="text-io-ink-2">
                    {n}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>
      }
      asideLabel="About this part"
    >
      <div data-built="part" className="flex flex-col gap-4 p-5">
        <Card
          eyebrow="Equivalents"
          link={{ label: 'Manage equivalents →', href: '/parts/equivalents' }}
        >
          {p.equivalents.length ? (
            <span className="flex flex-wrap gap-2">
              {p.equivalents.map((e) =>
                e.relation === 'not_equivalent' ? (
                  <Chip key={e.id} tone="n" label={`${e.partNo} · do not offer`} strike />
                ) : (
                  <Link
                    key={e.id}
                    href={`/parts/${e.id}` as Route}
                    className="io-focus rounded-io-pill"
                  >
                    <Chip
                      tone={e.relation === 'equivalent' ? 'ok' : 'acc'}
                      label={`${e.partNo} · ${e.relation}`}
                    />
                  </Link>
                )
              )}
            </span>
          ) : (
            <p className="text-io-ink-3 m-0 text-[12.5px]">No equivalents decided.</p>
          )}
          {p.aliases.length ? (
            <p className="text-io-ink-3 m-0 mt-2 text-[12px]">
              Also written: {p.aliases.join(', ')}
            </p>
          ) : null}
        </Card>
        <Card eyebrow="Price history">
          <div className="mb-2">
            <Segmented
              aria-label="Currency"
              size="sm"
              value={ccy}
              options={[
                { value: 'AED', label: 'AED' },
                { value: 'USD', label: 'USD' },
              ]}
              hrefFor={(v) => (v === 'AED' ? `/parts/${p.id}` : `/parts/${p.id}?ccy=USD`)}
            />
          </div>
          <PriceChart series={ccy === 'USD' ? p.chart.usd : p.chart.aed} unit={ccy} />
          {p.chart.dropped ? (
            <p className="text-io-ink-3 m-0 mt-1 text-[12px]">
              {p.chart.dropped} price{p.chart.dropped === 1 ? '' : 's'} without an exchange rate are
              in the table only.
            </p>
          ) : null}
        </Card>
        <Card eyebrow={`Supplier quotes · ${p.supplierQuotes.length}`}>
          <table className="w-full border-separate border-spacing-0 text-[12.5px] tabular-nums">
            <thead>
              <tr>
                <th className={TH}>Date</th>
                <th className={TH}>Supplier</th>
                <th className={TH}>Price</th>
                <th className={TH}>FX used</th>
                <th className={TH}>AED</th>
                <th className={TH}>Lead</th>
              </tr>
            </thead>
            <tbody>
              {p.supplierQuotes.map((q, i) => (
                <tr key={`${q.ref ?? ''}${i}`}>
                  <td className={TD}>{q.on ?? '—'}</td>
                  <td className={TD}>
                    <Link
                      href={`/enquiries/${q.enquiryId}` as Route}
                      className="io-focus hover:underline"
                    >
                      {q.supplier}
                    </Link>
                  </td>
                  <td className={TD}>
                    {q.currency} {money(q.price)}
                  </td>
                  <td className={TD}>
                    {q.currency === 'AED'
                      ? '—'
                      : q.fx
                        ? `@ ${q.fx}${q.fxDate ? ` · ${q.fxDate}` : ''}`
                        : 'No rate'}
                  </td>
                  <td className={TD}>{money(q.aed)}</td>
                  <td className={TD}>{q.lead ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card eyebrow={`Indus quotations · ${p.quotations.length}`}>
          <table className="w-full border-separate border-spacing-0 text-[12.5px] tabular-nums">
            <thead>
              <tr>
                <th className={TH}>Date</th>
                <th className={TH}>Client</th>
                <th className={TH}>Price</th>
                <th className={TH}>Margin</th>
                <th className={TH}>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {p.quotations.map((q, i) => (
                <tr key={`${q.ref ?? ''}${i}`}>
                  <td className={TD}>{q.on ?? '—'}</td>
                  <td className={TD}>{q.client}</td>
                  <td className={TD}>
                    {q.currency} {money(q.price)}
                  </td>
                  <td className={TD}>{q.marginPct == null ? 'Hidden' : `${q.marginPct}%`}</td>
                  <td className={TD}>
                    {q.outcome ? (
                      <Chip tone={q.outcome === 'won' ? 'ok' : 'bad'} label={q.outcome} />
                    ) : (
                      'Open'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card eyebrow={`Who asked · ${p.asked.length}`}>
          <table className="w-full border-separate border-spacing-0 text-[12.5px] tabular-nums">
            <thead>
              <tr>
                <th className={TH}>Date</th>
                <th className={TH}>Client</th>
                <th className={TH}>Enquiry</th>
                <th className={TH}>Qty</th>
              </tr>
            </thead>
            <tbody>
              {p.asked.map((a) => (
                <tr key={`${a.enquiryRef}${a.qty}${a.on}`}>
                  <td className={TD}>{a.on}</td>
                  <td className={TD}>{a.client}</td>
                  <td className={TD}>
                    <Link
                      href={`/enquiries/${a.enquiryRef}` as Route}
                      className="io-focus hover:underline"
                    >
                      {a.enquiryRef}
                    </Link>
                  </td>
                  <td className={TD}>{a.qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </T7Settings>
  )
}
