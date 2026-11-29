import 'server-only'
import { unstable_cache } from 'next/cache'
import { db } from '@indus/db'
import { INTERCHANGEABLE_BLOG_CATEGORY, INTERCHANGEABLE_BRANDS } from '@indus/domain'
import { STOREFRONT_TAGS } from './cache-tags'

/**
 * Live data behind `/interchangeable-valves`: the listings of the interchangeable brands, the
 * per-size cross-references that make the part-number chart, the listings the equivalence rows
 * name by SKU, and the articles of the interchangeable-valves blog category.
 *
 * TOTAL, like the page-content reads: a failed query renders the page with the copy and without
 * the live sections, never an error page.
 */

export type InterchangeListing = { sku: string; slug: string; title: string; brand: string | null }

export type InterchangeChartRow = {
  oemBrand: string
  oemNumber: string
  partNumber: string
  description: string
  listing: { slug: string; title: string }
}

export type InterchangeShelf = { slug: string; name: string; listings: InterchangeListing[] }

export type InterchangeGuide = {
  slug: string
  title: string
  excerpt: string | null
  readingMinutes: number | null
}

export type InterchangeData = {
  shelves: InterchangeShelf[]
  chart: InterchangeChartRow[]
  bySku: Record<string, InterchangeListing>
  guides: InterchangeGuide[]
  listingCount: number
  partCount: number
}

const EMPTY: InterchangeData = {
  shelves: [],
  chart: [],
  bySku: {},
  guides: [],
  listingCount: 0,
  partCount: 0,
}

/** A size-table row in words: the item for a part, else model · size · class/range · ends. */
function describe(dimensions: unknown): string {
  const d = (dimensions ?? {}) as Record<string, unknown>
  const s = (k: string) =>
    typeof d[k] === 'string' || typeof d[k] === 'number' ? String(d[k]) : ''
  if (s('item')) return s('item')
  return [
    s('model'),
    s('type'),
    s('size'),
    s('pressureClass') || s('setRange'),
    s('ends'),
    s('service'),
  ]
    .filter(Boolean)
    .join(' · ')
}

const load = unstable_cache(
  async (skus: string[]): Promise<InterchangeData> => {
    const brandSlugs = [...INTERCHANGEABLE_BRANDS]
    const [own, named, refs, posts] = await Promise.all([
      db.product.findMany({
        where: { status: 'active', brand: { slug: { in: brandSlugs } } },
        select: {
          sku: true,
          slug: true,
          title: true,
          brand: { select: { name: true } },
          category: { select: { slug: true, name: true, position: true } },
          _count: { select: { variants: true } },
        },
        orderBy: { sku: 'asc' },
      }),
      db.product.findMany({
        where: { status: 'active', sku: { in: skus } },
        select: { sku: true, slug: true, title: true, brand: { select: { name: true } } },
      }),
      db.productCrossReference.findMany({
        where: {
          variantPartNumber: { not: null },
          product: { status: 'active', brand: { slug: { in: brandSlugs } } },
        },
        select: {
          competitorBrand: true,
          competitorMpn: true,
          variantPartNumber: true,
          product: { select: { id: true, slug: true, title: true } },
        },
      }),
      db.blogPost.findMany({
        where: {
          status: 'published',
          deletedAt: null,
          category: { slug: INTERCHANGEABLE_BLOG_CATEGORY },
        },
        select: { slug: true, title: true, excerpt: true, readingMinutes: true },
        orderBy: { publishedAt: 'asc' },
      }),
    ])

    const variants = await db.productVariant.findMany({
      where: { partNumber: { in: [...new Set(refs.map((r) => r.variantPartNumber!))] } },
      select: { partNumber: true, dimensions: true, productId: true },
    })
    const variantByKey = new Map(variants.map((v) => [`${v.productId}|${v.partNumber}`, v]))

    const chart: InterchangeChartRow[] = refs
      .map((r) => ({
        oemBrand: r.competitorBrand,
        oemNumber: r.competitorMpn,
        partNumber: r.variantPartNumber!,
        description: describe(
          variantByKey.get(`${r.product.id}|${r.variantPartNumber}`)?.dimensions
        ),
        listing: { slug: r.product.slug, title: r.product.title },
      }))
      .sort(
        (a, b) =>
          a.oemBrand.localeCompare(b.oemBrand) ||
          a.oemNumber.localeCompare(b.oemNumber, 'en', { numeric: true })
      )

    const shelvesBySlug = new Map<string, InterchangeShelf & { position: number }>()
    for (const p of own) {
      const c = p.category
      if (!c) continue
      const shelf = shelvesBySlug.get(c.slug) ?? {
        slug: c.slug,
        name: c.name,
        position: c.position,
        listings: [],
      }
      shelf.listings.push({
        sku: p.sku,
        slug: p.slug,
        title: p.title,
        brand: p.brand?.name ?? null,
      })
      shelvesBySlug.set(c.slug, shelf)
    }
    const shelves = [...shelvesBySlug.values()]
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
      .map(({ position: _position, ...rest }) => rest)

    const bySku: Record<string, InterchangeListing> = {}
    for (const p of [...own, ...named])
      bySku[p.sku] = { sku: p.sku, slug: p.slug, title: p.title, brand: p.brand?.name ?? null }

    return {
      shelves,
      chart,
      bySku,
      guides: posts,
      listingCount: own.length,
      partCount: own.reduce((n, p) => n + p._count.variants, 0),
    }
  },
  ['interchangeable-valves'],
  { revalidate: 3600, tags: [STOREFRONT_TAGS.products] }
)

export async function getInterchangeData(skus: readonly string[]): Promise<InterchangeData> {
  try {
    return await load([...new Set(skus)].sort())
  } catch (error) {
    console.error('[interchangeable] failed to load live data', error)
    return EMPTY
  }
}
