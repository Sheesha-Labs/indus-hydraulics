import { buildBreadcrumbLd, buildCollectionLd, buildFaqLd, list, str } from '@indus/domain'
import { JsonLd } from '@indus/ui'
import InterchangeableValves, {
  type InterchangeCopy,
  type InterchangeMatrixRow,
} from '../../../components/interchangeable/InterchangeableValves'
import { getInterchangeData } from '../../../lib/interchangeable-data'
import { getMasterPageContent } from '../../../lib/page-content'
import { getResourcesShared } from '../../../lib/resources-content'
import { pageMetadata, urlFor } from '../../../lib/seo'

/**
 * `/interchangeable-valves` — DEMCO, OTECO, Cameron, Retsco, Baker and Halliburton-type valves
 * (O'Drill MCM) beside the genuine OEM ranges.
 *
 * Copy, equivalence rows and FAQ: Pages & Blocks · Interchangeable valves. Listings, the
 * part-number chart and the articles are live reads (`lib/interchangeable-data`). The closing
 * band is the shared resources CTA.
 */

const PATH = '/interchangeable-valves'

export const metadata = pageMetadata({
  title: 'DEMCO & OTECO Interchangeable Valves — Equivalents & Cross-Reference',
  description:
    "DEMCO DM, OTECO Model 72, Cameron, Baker and Halliburton-type gate, relief, float, plug and butterfly valves from O'Drill MCM, with an OEM part-number chart. UAE supply.",
  path: PATH,
})

export const revalidate = 3600

const skuList = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export default async function InterchangeableValvesPage() {
  const [content, shared] = await Promise.all([
    getMasterPageContent('interchangeable-valves'),
    getResourcesShared('Interchangeable valve enquiry'),
  ])
  const v = (key: string) => content.values(key)

  const rows: InterchangeMatrixRow[] = list<Record<string, string | undefined>>(v('matrix'), 'rows')
    .map((r) => ({
      design: (r.design ?? '').trim(),
      oem: (r.oem ?? '').trim(),
      equivalent: (r.equivalent ?? '').trim(),
      basis: r.basis?.trim() || null,
      equivalentSkus: skuList(r.equivalent_skus),
      oemSkus: skuList(r.oem_skus),
    }))
    .filter((r) => r.design !== '')
  const data = await getInterchangeData(rows.flatMap((r) => [...r.equivalentSkus, ...r.oemSkus]))

  const faqItems = list<{ q?: string; a?: string }>(v('faq'), 'items')
    .map((i) => ({ q: (i.q ?? '').trim(), a: (i.a ?? '').trim() }))
    .filter((i) => i.q && i.a)

  const sec = (key: string) => ({
    eyebrow: str(v(key), 'eyebrow'),
    heading: str(v(key), 'heading'),
  })
  const copy: InterchangeCopy = {
    hero: {
      ...sec('hero'),
      headingEmphasis: str(v('hero'), 'heading_emphasis'),
      body: str(v('hero'), 'body'),
    },
    guide: { ...sec('guide'), body: str(v('guide'), 'body') },
    matrix: { ...sec('matrix'), body: str(v('matrix'), 'body'), rows },
    chart: { ...sec('chart'), body: str(v('chart'), 'body') },
    range: sec('range'),
    guides: sec('guides'),
    faq: { ...sec('faq'), items: faqItems },
    order: content.order,
  }

  const url = urlFor(PATH)
  const ld = [
    buildBreadcrumbLd({
      items: [
        { name: 'Home', url: urlFor('/') },
        { name: 'Oilfield valves', url: urlFor('/c/oilfield-valve-suppliers-uae') },
        { name: 'Interchangeable valves', url },
      ],
    }),
    buildCollectionLd({
      name: 'Interchangeable oilfield valves',
      description: copy.hero.body ?? undefined,
      url,
    }),
    content.isOn('faq')
      ? buildFaqLd({ faqs: faqItems.map((i) => ({ question: i.q, answer: i.a })) })
      : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null)

  return (
    <>
      <JsonLd data={ld} />
      <InterchangeableValves copy={copy} data={data} cta={shared.cta} contact={shared.contact} />
    </>
  )
}
