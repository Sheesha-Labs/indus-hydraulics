import Link from 'next/link'
import { Eyebrow } from '@indus/ui'
import type { InterchangeData, InterchangeListing } from '../../lib/interchangeable-data'
import type { ResourceContact, ResourceCtaCopy } from '../../lib/resources-content'
import {
  ANCHOR_OFFSET,
  HubSectionHead,
  RESOURCE_GUTTER,
  RESOURCE_WIDTH,
  ResourceBreadcrumbStrip,
  ResourceCtaBand,
} from '../resources/ResourceLayout'

/**
 * The designed `/interchangeable-valves` page.
 *
 * HEADING TREE: H1 in the hero; one H2 per section; an H3 per equivalence row and per OEM brand in
 * the chart. Every link is in the server-rendered HTML — the page exists to connect the
 * interchangeable listings, the genuine OEM listings, the shelves and the articles.
 */

export type InterchangeMatrixRow = {
  design: string
  oem: string
  equivalent: string
  basis: string | null
  equivalentSkus: string[]
  oemSkus: string[]
}

export type InterchangeCopy = {
  hero: {
    eyebrow: string | null
    heading: string | null
    headingEmphasis: string | null
    body: string | null
  }
  guide: { eyebrow: string | null; heading: string | null; body: string | null }
  matrix: {
    eyebrow: string | null
    heading: string | null
    body: string | null
    rows: InterchangeMatrixRow[]
  }
  chart: { eyebrow: string | null; heading: string | null; body: string | null }
  range: { eyebrow: string | null; heading: string | null }
  guides: { eyebrow: string | null; heading: string | null }
  faq: { eyebrow: string | null; heading: string | null; items: { q: string; a: string }[] }
  order: string[]
}

function ListingLinks({ listings, label }: { listings: InterchangeListing[]; label: string }) {
  if (listings.length === 0) return null
  return (
    <div>
      <p className="text-ih-muted text-[10.5px] tracking-[0.12em] uppercase">{label}</p>
      <ul className="mt-2 space-y-1.5">
        {listings.map((l) => (
          <li key={l.sku}>
            <Link
              href={`/p/${l.slug}`}
              className="text-ih-ink hover:text-ih-accent text-[13.5px] leading-[1.45] underline-offset-2 hover:underline"
            >
              {l.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export default function InterchangeableValves({
  copy,
  data,
  cta,
  contact,
}: {
  copy: InterchangeCopy
  data: InterchangeData
  cta: ResourceCtaCopy
  contact: ResourceContact
}) {
  const on = (key: string) => copy.order.includes(key)
  const resolve = (skus: string[]) => skus.flatMap((s) => (data.bySku[s] ? [data.bySku[s]!] : []))
  const chartBrands = [...new Set(data.chart.map((r) => r.oemBrand))]
  // A chip only for a section that will render.
  const hasContent: Record<string, boolean> = {
    matrix: copy.matrix.rows.length > 0,
    chart: data.chart.length > 0,
    range: data.shelves.length > 0,
    guides: data.guides.length > 0,
    faq: copy.faq.items.length > 0,
  }
  let n = 0
  const num = () => `/0${++n}`

  return (
    <div className="bg-ih-surface">
      <ResourceBreadcrumbStrip
        trail={[
          { label: 'Home', href: '/' },
          { label: 'Oilfield valves', href: '/c/oilfield-valve-suppliers-uae' },
          { label: 'Interchangeable valves' },
        ]}
        meta={
          data.listingCount > 0
            ? `${data.listingCount} listings · ${data.partCount.toLocaleString('en-US')} part numbers · ${data.chart.length} OEM numbers`
            : undefined
        }
      />

      {/* ─── Hero ─────────────────────────────────────────────────────── */}
      <section
        className={`border-ih-border bg-ih-surface border-b pt-10 pb-12 lg:pt-14 lg:pb-14 ${RESOURCE_GUTTER}`}
      >
        <div className={RESOURCE_WIDTH}>
          {copy.hero.eyebrow ? <Eyebrow>{copy.hero.eyebrow}</Eyebrow> : null}
          <h1 className="mt-[18px] max-w-[920px] font-serif text-[36px] leading-[1.04] font-normal tracking-[-0.01em] text-balance sm:text-[46px] lg:text-[56px]">
            {copy.hero.heading}{' '}
            {copy.hero.headingEmphasis ? <em>{copy.hero.headingEmphasis}</em> : null}
          </h1>
          {copy.hero.body ? (
            <p className="text-ih-ink-2 mt-5 max-w-[720px] text-[16px] leading-[1.6] text-pretty">
              {copy.hero.body}
            </p>
          ) : null}
          <nav aria-label="On this page" className="mt-[26px] flex flex-wrap gap-2">
            {[
              ['matrix', 'Equivalence table', '#matrix'],
              ['chart', 'Part-number chart', '#chart'],
              ['range', 'Full range', '#range'],
              ['guides', 'Guides', '#guides'],
              ['faq', 'FAQ', '#faq'],
            ]
              .filter(([key]) => on(key!) && hasContent[key!])
              .map(([key, label, href]) => (
                <a
                  key={key}
                  href={href}
                  className="border-ih-border bg-ih-surface text-ih-ink-2 hover:border-ih-accent hover:text-ih-accent inline-flex h-[40px] items-center rounded-full border px-4 text-[13px] transition-colors duration-150"
                >
                  {label}
                </a>
              ))}
            <Link
              href="/brands/odrill-mcm"
              className="border-ih-border bg-ih-surface text-ih-ink-2 hover:border-ih-accent hover:text-ih-accent inline-flex h-[40px] items-center rounded-full border px-4 text-[13px] transition-colors duration-150"
            >
              O’Drill MCM brand page
            </Link>
          </nav>
        </div>
      </section>

      {/* ─── Guide ────────────────────────────────────────────────────── */}
      {on('guide') && copy.guide.body ? (
        <section
          aria-labelledby="guide-heading"
          className={`bg-ih-bg py-14 lg:py-[72px] ${RESOURCE_GUTTER}`}
        >
          <div
            className={`${RESOURCE_WIDTH} grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:gap-16`}
          >
            <div id="guide-heading">
              <HubSectionHead
                number={num()}
                eyebrow={copy.guide.eyebrow}
                title={copy.guide.heading}
              />
            </div>
            {/* Author-written HTML, sanitised on save (sanitizeBlogProseHtml). */}
            <div
              className="ih-rich-text text-ih-ink-2 max-w-[760px] text-[15px] leading-[1.7]"
              dangerouslySetInnerHTML={{ __html: copy.guide.body }}
            />
          </div>
        </section>
      ) : null}

      {/* ─── Equivalence table ────────────────────────────────────────── */}
      {on('matrix') && copy.matrix.rows.length > 0 ? (
        <section
          id="matrix"
          aria-labelledby="matrix-heading"
          className={`${ANCHOR_OFFSET} py-14 lg:py-[72px] ${RESOURCE_GUTTER}`}
        >
          <div className={RESOURCE_WIDTH}>
            <div
              id="matrix-heading"
              className="border-ih-border grid grid-cols-1 items-end gap-6 border-b pb-[13px] lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:gap-14"
            >
              <HubSectionHead
                number={num()}
                eyebrow={copy.matrix.eyebrow}
                title={copy.matrix.heading}
              />
              {copy.matrix.body ? (
                <p className="text-ih-muted text-[13.5px] leading-[1.6]">{copy.matrix.body}</p>
              ) : null}
            </div>
            <ul className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-2">
              {copy.matrix.rows.map((row) => {
                const eq = resolve(row.equivalentSkus)
                const oem = resolve(row.oemSkus)
                return (
                  <li
                    key={row.design}
                    className="border-ih-border bg-ih-surface rounded-lg border px-6 pt-5 pb-6"
                  >
                    <p className="text-ih-steel text-[10.5px] tracking-[0.12em] uppercase">
                      {row.oem}
                    </p>
                    <h3 className="mt-2 text-[20px] leading-[1.25] font-medium tracking-[-0.015em]">
                      {row.design}
                    </h3>
                    {row.basis ? (
                      <p className="text-ih-muted mt-2 text-[13.5px] leading-[1.6]">{row.basis}</p>
                    ) : null}
                    <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
                      <ListingLinks listings={eq} label={`Interchangeable · ${row.equivalent}`} />
                      <ListingLinks listings={oem} label="Genuine OEM" />
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      ) : null}

      {/* ─── Part-number chart ────────────────────────────────────────── */}
      {on('chart') && data.chart.length > 0 ? (
        <section
          id="chart"
          aria-labelledby="chart-heading"
          className={`${ANCHOR_OFFSET} bg-ih-bg py-14 lg:py-[72px] ${RESOURCE_GUTTER}`}
        >
          <div className={RESOURCE_WIDTH}>
            <div
              id="chart-heading"
              className="border-ih-border grid grid-cols-1 items-end gap-6 border-b pb-[13px] lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:gap-14"
            >
              <HubSectionHead
                number={num()}
                eyebrow={copy.chart.eyebrow}
                title={copy.chart.heading}
              />
              {copy.chart.body ? (
                <p className="text-ih-muted text-[13.5px] leading-[1.6]">{copy.chart.body}</p>
              ) : null}
            </div>
            <nav aria-label="OEM brands in the chart" className="mt-6 flex flex-wrap gap-2">
              {chartBrands.map((b) => (
                <a
                  key={b}
                  href={`#chart-${slugify(b)}`}
                  className="border-ih-border text-ih-ink-2 hover:border-ih-accent hover:text-ih-accent inline-flex h-[40px] items-center rounded-full border px-4 text-[13px]"
                >
                  {b} · {data.chart.filter((r) => r.oemBrand === b).length}
                </a>
              ))}
            </nav>
            {chartBrands.map((b) => (
              <div key={b} id={`chart-${slugify(b)}`} className={`${ANCHOR_OFFSET} mt-10`}>
                <h3 className="text-[20px] font-medium tracking-[-0.015em]">
                  {b} part numbers{' '}
                  <Link
                    href={`/replacement/${slugify(b)}`}
                    className="text-ih-accent ml-2 text-[13px] font-normal hover:underline"
                  >
                    All {b} replacements
                  </Link>
                </h3>
                <div className="border-ih-border mt-3 overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
                    <thead className="bg-ih-surface">
                      <tr className="text-ih-muted text-[10.5px] tracking-[0.1em] uppercase">
                        <th
                          scope="col"
                          className="border-ih-border border-b px-4 py-2.5 font-medium"
                        >
                          {b} number
                        </th>
                        <th
                          scope="col"
                          className="border-ih-border border-b px-4 py-2.5 font-medium"
                        >
                          Interchangeable part
                        </th>
                        <th
                          scope="col"
                          className="border-ih-border border-b px-4 py-2.5 font-medium"
                        >
                          Description
                        </th>
                        <th
                          scope="col"
                          className="border-ih-border border-b px-4 py-2.5 font-medium"
                        >
                          Listing
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-ih-surface">
                      {data.chart
                        .filter((r) => r.oemBrand === b)
                        .map((r) => (
                          <tr
                            key={`${r.oemNumber}|${r.partNumber}`}
                            className="border-ih-border border-b last:border-b-0"
                          >
                            <td className="px-4 py-2 font-medium tabular-nums">{r.oemNumber}</td>
                            <td className="px-4 py-2 tabular-nums">{r.partNumber}</td>
                            <td className="text-ih-ink-2 px-4 py-2">{r.description}</td>
                            <td className="px-4 py-2">
                              <Link
                                href={`/p/${r.listing.slug}`}
                                className="text-ih-accent hover:underline"
                              >
                                {r.listing.title}
                              </Link>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* ─── Full range ───────────────────────────────────────────────── */}
      {on('range') && data.shelves.length > 0 ? (
        <section
          id="range"
          aria-labelledby="range-heading"
          className={`${ANCHOR_OFFSET} py-14 lg:py-[72px] ${RESOURCE_GUTTER}`}
        >
          <div className={RESOURCE_WIDTH}>
            <div id="range-heading" className="border-ih-border border-b pb-[13px]">
              <HubSectionHead
                number={num()}
                eyebrow={copy.range.eyebrow}
                title={copy.range.heading}
              />
            </div>
            <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
              {data.shelves.map((shelf) => (
                <div key={shelf.slug}>
                  <h3 className="text-[17px] font-medium tracking-[-0.01em]">
                    <Link href={`/c/${shelf.slug}`} className="hover:text-ih-accent">
                      {shelf.name}
                    </Link>
                  </h3>
                  <ul className="mt-3 space-y-1.5">
                    {shelf.listings.map((l) => (
                      <li key={l.sku}>
                        <Link
                          href={`/p/${l.slug}`}
                          className="text-ih-ink-2 hover:text-ih-accent text-[13.5px] leading-[1.45] hover:underline"
                        >
                          {l.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* ─── Guides ───────────────────────────────────────────────────── */}
      {on('guides') && data.guides.length > 0 ? (
        <section
          id="guides"
          aria-labelledby="guides-heading"
          className={`${ANCHOR_OFFSET} bg-ih-bg py-14 lg:py-[72px] ${RESOURCE_GUTTER}`}
        >
          <div className={RESOURCE_WIDTH}>
            <div id="guides-heading" className="border-ih-border border-b pb-[13px]">
              <HubSectionHead
                number={num()}
                eyebrow={copy.guides.eyebrow}
                title={copy.guides.heading}
              />
            </div>
            <ul className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {data.guides.map((g) => (
                <li
                  key={g.slug}
                  className="border-ih-border bg-ih-surface hover:border-ih-accent relative rounded-lg border px-6 pt-5 pb-6 transition-colors duration-150"
                >
                  <h3 className="text-[17px] leading-[1.3] font-medium tracking-[-0.01em]">
                    <Link
                      href={`/blog/${g.slug}`}
                      className="after:absolute after:inset-0 after:content-['']"
                    >
                      {g.title}
                    </Link>
                  </h3>
                  {g.excerpt ? (
                    <p className="text-ih-muted mt-2 line-clamp-3 text-[13.5px] leading-[1.6]">
                      {g.excerpt}
                    </p>
                  ) : null}
                  {g.readingMinutes ? (
                    <p className="text-ih-muted mt-3 text-[11px] tracking-[0.1em] uppercase">
                      {g.readingMinutes} min read
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      {/* ─── FAQ ──────────────────────────────────────────────────────── */}
      {on('faq') && copy.faq.items.length > 0 ? (
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className={`${ANCHOR_OFFSET} py-14 lg:py-[72px] ${RESOURCE_GUTTER}`}
        >
          <div
            className={`${RESOURCE_WIDTH} grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:gap-16`}
          >
            <div id="faq-heading">
              <HubSectionHead number={num()} eyebrow={copy.faq.eyebrow} title={copy.faq.heading} />
            </div>
            <dl className="border-ih-border divide-ih-border divide-y border-y">
              {copy.faq.items.map((item) => (
                <div key={item.q} className="py-5">
                  <dt className="text-[16px] font-medium tracking-[-0.01em]">{item.q}</dt>
                  <dd className="text-ih-ink-2 m-0 mt-2 text-[14.5px] leading-[1.65]">{item.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      ) : null}

      <ResourceCtaBand copy={cta} contact={contact} />
    </div>
  )
}
