import type { Route } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { LinkTabs } from '@indus/ops-ui/controls'
import { Banner, Chip, Tag } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import { cn } from '@indus/ops-ui/lib/cn'
import { T6Compare } from '@indus/ops-ui/templates'
import AskPricePanel from '../../../../../components/compare/AskPricePanel'
import CompareGrid from '../../../../../components/compare/CompareGrid'
import CompareStates from '../../../../../components/compare/CompareStates'
import LessonCards from '../../../../../components/compare/LessonCards'
import CoveragePanel from '../../../../../components/compare/CoveragePanel'
import LandedBreakdown from '../../../../../components/compare/LandedBreakdown'
import LandedDrawer from '../../../../../components/compare/LandedDrawer'
import RecomputeLanded from '../../../../../components/compare/RecomputeLanded'
import ScenarioCards from '../../../../../components/compare/ScenarioCards'
import ManualDrop from '../../../../../components/quotes/ManualDrop'
import {
  COMPARE_VIEWS,
  getCompare,
  getCoverage,
  getLandedBreakdown,
  getPriceAsk,
  type CompareViewKey,
} from '../../../../../data/compare'
import { listCapturedQuotes, type CapturedQuoteRow } from '../../../../../data/quotes'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 148 · Compare (S16-T02, T6): scenario cards, the view tabs (As quoted, Landed in AED, Landed in the
 * quotation currency; Lead time and Coverage added after them), the grid of landed unit costs with the current
 * pick and a person's overrides, and the pick column. Search params: ?view=, ?landed=<quoteLineId> (board 149
 * drawer, S16-T03), ?why=<lineId> (S16-T04), ?ask=<quoteId> (S16-T06). The captured quotes (board 142) and the
 * S15 pages (validity 146, states 144) stay linked under the grid.
 */
const columns: Column<CapturedQuoteRow>[] = [
  {
    key: 'supplier',
    label: 'Supplier · quote',
    type: 'ref',
    value: (r) => `${r.supplier} · ${r.ref}`,
    href: () => undefined,
  },
  {
    key: 'status',
    label: 'Status',
    type: 'text',
    value: (r) => (
      <Chip
        tone={
          r.status === 'confirmed'
            ? 'ok'
            : r.status === 'needs_review'
              ? 'warn'
              : r.status === 'superseded' || r.status === 'rejected'
                ? 'n'
                : 'acc'
        }
        label={r.status === 'capturing' ? 'Captured' : r.statusWord}
      />
    ),
  },
  { key: 'ccy', label: 'Ccy', type: 'text', value: (r) => r.currency },
  { key: 'lines', label: 'Lines priced / asked', type: 'text', value: (r) => r.lines },
  { key: 'received', label: 'Received', type: 'muted', value: (r) => r.received },
  { key: 'fx', label: 'FX locked', type: 'muted', value: (r) => r.fx },
]

const VIEW_LABEL = (ccy: string): Record<CompareViewKey, string> => ({
  quoted: 'As quoted',
  landed_aed: 'Landed in AED',
  landed_quote: `Landed in ${ccy}`,
  lead: 'Lead time',
  coverage: 'Coverage',
})

export default async function EnquiriesRefComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<{
    quote?: string
    panel?: string
    v?: string
    view?: string
    landed?: string
    why?: string
    ask?: string
  }>
}) {
  const { ref } = await params
  const sp = await searchParams
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/compare`))
  routeParam(enquiryRef, ref)
  if (sp.quote)
    redirect(`/enquiries/${ref}/compare/quotes/${sp.quote}${sp.v ? `?v=${sp.v}` : ''}` as Route)
  if (sp.panel === 'validity') redirect(`/enquiries/${ref}/compare/validity` as Route)
  if (sp.panel === 'states') redirect(`/enquiries/${ref}/compare/states` as Route)
  const view: CompareViewKey = (COMPARE_VIEWS as readonly string[]).includes(sp.view ?? '')
    ? (sp.view as CompareViewKey)
    : 'landed_aed'
  const [c, list] = await Promise.all([getCompare(ref, user, view), listCapturedQuotes(ref)])
  if (!c || !list) notFound()
  const base = `/enquiries/${ref}/compare`
  const keep = (extra: Record<string, string>) => {
    const q = new URLSearchParams({ ...(view !== 'landed_aed' ? { view } : {}), ...extra })
    const s = q.toString()
    return s ? `${base}?${s}` : base
  }
  const landed =
    sp.landed && /^[0-9a-f-]{36}$/.test(sp.landed) ? await getLandedBreakdown(ref, sp.landed) : null
  const ask =
    !landed && sp.ask && /^[0-9a-f-]{36}$/.test(sp.ask) ? await getPriceAsk(ref, sp.ask) : null
  const coverage = view === 'coverage' && !landed && !ask ? await getCoverage(c, ref) : null
  const labels = VIEW_LABEL(c.quotationCurrency)
  const canPick = user.role === 'owner' || user.role === 'helper'
  const cols = columns.map((col) =>
    col.key === 'supplier'
      ? { ...col, href: (r: CapturedQuoteRow) => `${base}/quotes/${r.id}` }
      : col
  )

  return (
    <T6Compare
      grid={
        <div data-built="compare" className="flex flex-col gap-[14px]">
          {c.fx?.stale ? (
            <Banner
              tone="warn"
              title="Rates are old."
              actions={
                <Link href={`${base}/validity` as Route} className="io-focus">
                  Refresh rates
                </Link>
              }
            >
              {c.fx.stale}
            </Banner>
          ) : null}
          <CompareStates enquiryRef={ref} states={c.states} />
          {c.notLanded ? (
            <Banner
              tone="info"
              title={`${c.notLanded} quote${c.notLanded === 1 ? ' is' : 's are'} not landed yet.`}
              actions={<RecomputeLanded enquiryRef={ref} enquiryId={c.enquiryId} />}
            >
              Landed costs are worked out when a quote is confirmed.
            </Banner>
          ) : null}
          {c.noQuotes ? (
            <Banner tone="info" title="No quotes yet.">
              The grid shows who was asked and where each RFQ stands; prices appear as quotes are
              confirmed.
            </Banner>
          ) : landed ? null : (
            <ScenarioCards enquiryRef={ref} cards={c.scenarios} canPick={canPick} />
          )}
          <div
            className={cn('flex flex-wrap items-center justify-between gap-2', landed && 'hidden')}
          >
            <LinkTabs
              aria-label="Compare view"
              tabsStyle="pane"
              active={view}
              items={COMPARE_VIEWS.map((k) => ({
                key: k,
                label: labels[k],
                href: k === 'landed_aed' ? base : `${base}?view=${k}`,
              }))}
            />
            <span className="text-io-ink-3 text-[12px] leading-[1.45]">{c.summary}</span>
          </div>
          <div
            className={cn(
              'grid items-start gap-4',
              landed
                ? 'grid-cols-[minmax(0,1fr)_480px]'
                : coverage || ask
                  ? 'grid-cols-[minmax(0,1fr)_440px]'
                  : 'grid-cols-1'
            )}
          >
            <CompareGrid c={c} canPick={canPick} href={(k, v) => keep({ [k]: v })} />
            {landed ? (
              <LandedDrawer closeHref={keep({})} eyebrow={landed.eyebrow} title={landed.title}>
                <LandedBreakdown
                  b={landed}
                  enquiryRef={ref}
                  enquiryId={c.enquiryId}
                  canEdit={canPick}
                />
              </LandedDrawer>
            ) : ask ? (
              <AskPricePanel enquiryRef={ref} a={ask} closeHref={keep({})} />
            ) : coverage ? (
              <CoveragePanel c={coverage} enquiryRef={ref} canAct={canPick} />
            ) : null}
          </div>
          {landed ? null : <LessonCards lessons={c.lessons} />}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-io-ink-3 text-[12px]">{c.footnote}</span>
            {c.fx ? <Tag kind="level">{c.fx.tag}</Tag> : null}
          </div>
          <section aria-label="Captured supplier quotes" className="flex flex-col gap-3">
            <DataTable
              caption="Captured supplier quotes"
              gridClass="grid-cols-[minmax(0,1.5fr)_120px_56px_120px_110px_minmax(0,1fr)]"
              columns={cols}
              rows={list.rows}
              rowKey={(r) => r.id}
              rowTone={(r) =>
                r.status === 'superseded' || r.status === 'rejected' ? 'mute' : undefined
              }
              empty={
                <p className="text-io-ink-3 px-4 py-6 text-[13px]">
                  No supplier quotes captured yet.
                </p>
              }
            />
            <ManualDrop enquiryRef={ref} recipients={list.recipients} />
            <p className="text-io-ink-3 m-0 text-[12px]">
              <Link
                href={`${base}/validity` as Route}
                className="text-io-accent hover:text-io-accent-hover io-focus underline underline-offset-2"
              >
                Validity and FX
              </Link>
              {' · '}
              <Link
                href={`${base}/states` as Route}
                className="text-io-accent hover:text-io-accent-hover io-focus underline underline-offset-2"
              >
                Partial, regret and alternative lines
              </Link>
            </p>
          </section>
        </div>
      }
    />
  )
}
