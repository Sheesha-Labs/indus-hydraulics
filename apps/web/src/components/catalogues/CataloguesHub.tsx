import Image from 'next/image'
import Link from 'next/link'
import { Button, Eyebrow, SpecList } from '@indus/ui'
import type { Catalogue } from '@indus/domain'
import { ArrowRightIcon, DocIcon, MailIcon } from '../designed/icons'
import {
  HubSectionHead,
  RESOURCE_GUTTER,
  RESOURCE_WIDTH,
  ResourceBreadcrumbStrip,
  ResourceCtaBand,
} from '../resources/ResourceLayout'
import type { ResourceContact, ResourceCtaCopy } from '../../lib/resources-content'
import CatalogueDownloadButton from './CatalogueDownloadButton'

/**
 * The `/catalogues` hub: the two catalogues, what is inside each, and how a
 * part number is read. "Download PDF" asks for name, email, company and phone, then opens
 * the tracked `/catalogues/{slug}/download` redirect in a new tab; outreach emails link
 * to that redirect directly.
 *
 * Built from the same furniture as `/resources` (gutter, breadcrumb strip,
 * numbered section heads, the navy closing band) so the two hubs read as a set.
 *
 * `#download` jumps straight to the catalogue cards (outreach emails link to
 * `/catalogues#download`, so a click lands on the Download buttons, not the hero;
 * the scroll margin clears the sticky site header).
 *
 * HEADING TREE: H1 in the hero; one H2 per numbered section and the closing
 * band; each catalogue card is an H3. The only client boundary is the download
 * button, which opens the details form before the PDF.
 *
 * `available` is false until the PDFs are configured (CATALOGUE_FILES_BASE_URL):
 * the buttons then say "Request" and open an email, never a dead download.
 */

const EXAMPLE = [
  { part: 'IH', note: 'Indus' },
  { part: 'MF', note: 'Series: two-piece, braid and textile hose' },
  { part: 'JF', note: 'Connection: JIC female, 37° seat' },
  { part: '90', note: 'Angle in degrees, 00 is straight' },
  { part: '16', note: 'Hose size, dash' },
  { part: '16', note: 'Port size, dash' },
] as const

export default function CataloguesHub({
  catalogues,
  totals,
  available,
  cta,
  contact,
  requestHref,
}: {
  catalogues: readonly Catalogue[]
  totals: { pages: number; constructions: number; partNumbers: number }
  available: boolean
  cta: ResourceCtaCopy
  contact: ResourceContact
  requestHref: (title: string) => string
}) {
  const hose = catalogues.find((c) => c.slug === 'hose')
  const fittings = catalogues.find((c) => c.slug === 'fittings')

  return (
    <div className="bg-ih-surface">
      <ResourceBreadcrumbStrip
        trail={[{ label: 'Home', href: '/' }, { label: 'Catalogues' }]}
        meta={`${catalogues.length} catalogues · ${totals.pages} pages · edition 2026`}
      />

      {/* ─── Hero ──────────────────────────────────────────────────────── */}
      <section
        className={`border-ih-border bg-ih-surface border-b pt-10 pb-12 lg:pt-14 lg:pb-16 ${RESOURCE_GUTTER}`}
      >
        <div
          className={`${RESOURCE_WIDTH} grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] lg:gap-16`}
        >
          <div>
            <Eyebrow>Catalogues</Eyebrow>
            <h1 className="mt-[18px] max-w-[760px] font-serif text-[38px] leading-[1.02] font-normal tracking-[-0.01em] text-balance sm:text-[48px] lg:text-[60px]">
              Every hose, every fitting, <em>every size on file.</em>
            </h1>
            <p className="text-ih-ink-2 mt-5 max-w-[620px] text-[16px] leading-[1.6] text-pretty">
              Two catalogues, free to download: the hose range with its pressures and standards, and
              the fittings range with a dimensioned part number for every size. Keep them with your
              purchasing file.
            </p>
            <div className="mt-[26px] flex flex-wrap gap-2">
              {catalogues.map((c) => (
                <a
                  key={c.slug}
                  href={`#${c.slug}`}
                  className="border-ih-border bg-ih-surface text-ih-ink-2 hover:border-ih-accent hover:text-ih-accent inline-flex h-[30px] items-center rounded-full border px-3 text-[12.5px] transition-colors duration-150"
                >
                  {c.title}
                </a>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:gap-5" aria-hidden="true">
            {catalogues.map((c, i) => (
              <div
                key={c.slug}
                className={`border-ih-border bg-ih-bg overflow-hidden rounded-lg border ${i === 1 ? 'mt-8 sm:mt-10' : ''}`}
              >
                <Image
                  src={c.cover.src}
                  alt=""
                  width={c.cover.width}
                  height={c.cover.height}
                  sizes="(max-width: 1024px) 45vw, 230px"
                  priority
                  className="h-auto w-full"
                />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── Manifest strip ────────────────────────────────────────────── */}
      <div className={`bg-ih-navy ${RESOURCE_GUTTER}`}>
        <dl
          className={`${RESOURCE_WIDTH} grid grid-cols-2 gap-px bg-white/15 sm:grid-cols-3 lg:grid-cols-6`}
        >
          {[
            ['Hose constructions', String(totals.constructions)],
            ['Bore range', '3–102 mm'],
            ['Pressure up to', '1,450 bar'],
            ['Fitting part numbers', totals.partNumbers.toLocaleString('en-GB')],
            ['Fitting families', '14'],
            ['Pages', String(totals.pages)],
          ].map(([label, value]) => (
            <div key={label} className="bg-ih-navy px-5 pt-[22px] pb-6">
              <dt className="text-ih-steel text-[9px] tracking-[0.16em] uppercase">{label}</dt>
              <dd className="m-0 mt-2 text-[16px] leading-[1.3] font-medium tracking-[-0.01em] text-white tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {/* ─── 01 · The catalogues ───────────────────────────────────────── */}
      <section
        id="download"
        aria-label="The catalogues"
        className={`bg-ih-bg scroll-mt-[84px] py-14 lg:scroll-mt-[68px] lg:py-[72px] ${RESOURCE_GUTTER}`}
      >
        <div className={RESOURCE_WIDTH}>
          <div className="border-ih-border border-b pb-[13px]">
            <HubSectionHead number="/01" eyebrow="Download" title="The catalogues" />
          </div>

          <ul className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-2">
            {catalogues.map((c) => (
              <li key={c.slug} id={c.slug} className="scroll-mt-[124px]">
                <article className="border-ih-border bg-ih-surface flex h-full flex-col overflow-hidden rounded-lg border sm:flex-row">
                  <div className="border-ih-border bg-ih-surface-2 shrink-0 border-b p-5 sm:w-[210px] sm:border-r sm:border-b-0">
                    <Image
                      src={c.cover.src}
                      alt={c.cover.alt}
                      width={c.cover.width}
                      height={c.cover.height}
                      sizes="(max-width: 640px) 60vw, 170px"
                      className="border-ih-border mx-auto h-auto w-[60%] rounded-[4px] border sm:w-full"
                    />
                  </div>
                  <div className="flex flex-1 flex-col px-6 pt-5 pb-6">
                    <p className="text-ih-steel text-[10px] tracking-[0.12em] uppercase tabular-nums">
                      Edition {c.edition} · {c.year} · {c.pages} pages · PDF
                    </p>
                    <h3 className="mt-2.5 text-[22px] leading-[1.2] font-medium tracking-[-0.02em]">
                      {c.title}
                    </h3>
                    <p className="text-ih-muted mt-2 text-[13.5px] leading-[1.6]">{c.summary}</p>
                    <SpecList
                      rows={c.facts.map((f) => [f.label, f.value] as [string, string])}
                      className="mt-4"
                    />
                    <div className="mt-6 flex flex-wrap gap-2.5">
                      {available ? (
                        <CatalogueDownloadButton slug={c.slug} title={c.title} edition={c.edition}>
                          <DocIcon />
                          Download PDF
                        </CatalogueDownloadButton>
                      ) : (
                        <Button asChild kind="primary">
                          <a href={requestHref(c.title)}>
                            <MailIcon />
                            Request this catalogue
                          </a>
                        </Button>
                      )}
                      <Button asChild kind="outline">
                        <a href={requestHref(`${c.title} (printed copy)`)}>
                          Ask for a printed copy
                        </a>
                      </Button>
                    </div>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ─── 02 · What is inside ───────────────────────────────────────── */}
      <section
        aria-label="What is inside"
        className={`bg-ih-surface py-14 lg:py-[72px] ${RESOURCE_GUTTER}`}
      >
        <div className={RESOURCE_WIDTH}>
          <div className="border-ih-border border-b pb-[13px]">
            <HubSectionHead number="/02" eyebrow="Contents" title="What is inside" />
          </div>
          <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
            {[hose, fittings].map((c) =>
              c ? (
                <div key={c.slug}>
                  <h3 className="text-[18px] font-medium tracking-[-0.015em]">{c.groupsHeading}</h3>
                  <table className="mt-4 w-full border-collapse text-left text-[13px]">
                    <caption className="sr-only">
                      {c.groupsHeading}, with the number of {c.countUnit} in each
                    </caption>
                    <thead>
                      <tr className="border-ih-border text-ih-muted border-b text-[10px] tracking-[0.12em] uppercase">
                        <th scope="col" className="py-2 pr-3 font-medium">
                          {c.slug === 'hose' ? 'Group' : 'Series'}
                        </th>
                        <th scope="col" className="py-2 pr-3 font-medium">
                          Covers
                        </th>
                        <th scope="col" className="py-2 text-right font-medium">
                          {c.countUnit}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.groups.map((g) => (
                        <tr
                          key={g.code}
                          className="border-ih-border border-b align-top last:border-b-0"
                        >
                          <th
                            scope="row"
                            className="text-ih-accent py-3 pr-3 text-[12px] font-medium whitespace-nowrap"
                          >
                            {g.code}
                          </th>
                          <td className="py-3 pr-3">
                            <span className="text-ih-ink block font-medium">{g.name}</span>
                            <span className="text-ih-muted mt-0.5 block text-[12.5px] leading-[1.5]">
                              {g.detail}
                            </span>
                          </td>
                          <td className="text-ih-ink-2 py-3 text-right tabular-nums">
                            {g.count.toLocaleString('en-GB')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null
            )}
          </div>
        </div>
      </section>

      {/* ─── 03 · Reading a part number ────────────────────────────────── */}
      <section
        aria-label="Reading a part number"
        className={`bg-ih-bg py-14 lg:py-[72px] ${RESOURCE_GUTTER}`}
      >
        <div className={RESOURCE_WIDTH}>
          <div className="border-ih-border border-b pb-[13px]">
            <HubSectionHead number="/03" eyebrow="Ordering" title="Reading a part number" />
          </div>
          <div className="border-ih-border bg-ih-surface mt-8 rounded-lg border px-6 py-7 sm:px-8">
            <p
              className="text-ih-navy font-medium tracking-[0.02em] tabular-nums"
              aria-label="IH-MF-JF-90-16-16"
            >
              <span className="text-[26px] sm:text-[34px]">IH-MF-JF-90-16-16</span>
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
              {EXAMPLE.map((seg, i) => (
                <div key={i}>
                  <dt className="text-ih-accent text-[20px] font-medium tabular-nums">
                    {seg.part}
                  </dt>
                  <dd className="text-ih-muted m-0 mt-1 text-[12.5px] leading-[1.45]">
                    {seg.note}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-ih-ink-2 mt-6 max-w-[760px] text-[14px] leading-[1.65]">
              A 90° swept elbow with a JIC female swivel nut, for -16 hose, with a -16 thread. Where
              two variants share a size a letter follows the port size, and stainless parts have
              their own series code, such as IH-HSS. Hose part numbers are the construction and the
              dash size, for example IH-4SH-12.
            </p>
            <div className="mt-5">
              <Link
                href="/resources/thread-chart"
                className="text-ih-accent inline-flex items-center gap-1.5 text-[13px] font-medium"
              >
                Thread and connection reference
                <ArrowRightIcon size={14} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <ResourceCtaBand copy={cta} contact={contact} />
    </div>
  )
}
