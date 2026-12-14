import 'server-only'
import { cache } from 'react'
// A day: LAYOUT_CACHE_SECONDS (lib/cache-tags.ts).
//
// SiteHeader renders these on every storefront page, and a route's revalidate
// window is the SHORTEST of everything inside it, so a short entry here caps
// the entire storefront no matter what the pages themselves declare. At 60s
// `/p/[slug]` reported `1m` in the build output; at 3600s it regenerated every
// hour despite asking for a day.
//
// The timer is a backstop, not the freshness mechanism: every tag below is
// purged by the admin action that changes it (see invalidateNavigation,
// invalidateCategories, invalidateBrands, invalidateIndustries), so a menu edit
// is live immediately either way.

import { unstable_cache } from 'next/cache'
import { LAYOUT_CACHE_SECONDS } from './cache-tags'
import { db } from '@indus/db'
import {
  DESIGNED_INDUSTRY_PAGES,
  type MenuLinkType,
  type MenuLocation,
  type ResolvedNavItem,
  type ResolvedNavMenu,
} from '@indus/domain'

// Persistent cross-request cache keyed per location. Admin and storefront are
// one app with one Data Cache, so the admin's purge helpers reach it directly.
const loadRaw = unstable_cache(
  async (location: MenuLocation) => {
    return db.navMenu
      .findUnique({
        where: { location },
        include: {
          items: {
            where: { isVisible: true },
            orderBy: [{ parentId: 'asc' }, { position: 'asc' }],
            include: {
              category: { select: { slug: true, _count: { select: { products: true } } } },
              brand: { select: { slug: true } },
              industry: { select: { slug: true } },
              cmsPage: { select: { slug: true } },
              product: { select: { sku: true, slug: true } },
              promoImage: { select: { storagePath: true } },
            },
          },
        },
      })
      .catch(() => null)
  },
  ['nav-menu'],
  // See the note on cache windows below.
  { revalidate: LAYOUT_CACHE_SECONDS, tags: ['nav-menu'] }
)

type LoadedMenu = NonNullable<Awaited<ReturnType<typeof loadRaw>>>
type RawItem = LoadedMenu['items'][number]

function resolveHref(item: RawItem): string | null {
  switch (item.linkType as MenuLinkType) {
    case 'category':
      return item.category ? `/c/${item.category.slug}` : null
    case 'brand':
      return item.brand ? `/brands/${item.brand.slug}` : null
    case 'industry':
      return item.industry ? `/industries/${item.industry.slug}` : null
    case 'cms_page':
      return item.cmsPage ? `/${item.cmsPage.slug}` : null
    case 'product':
      return item.product ? `/p/${item.product.slug}` : null
    case 'custom_url':
      return item.customUrl ?? null
    case 'none':
    default:
      return null
  }
}

function buildTree(rawItems: RawItem[]): ResolvedNavItem[] {
  const byParent = new Map<string | null, RawItem[]>()
  for (const it of rawItems) {
    const arr = byParent.get(it.parentId) ?? []
    arr.push(it)
    byParent.set(it.parentId, arr)
  }
  for (const arr of byParent.values()) arr.sort((a, b) => a.position - b.position)

  function buildLevel(parentId: string | null): ResolvedNavItem[] {
    const rows = byParent.get(parentId) ?? []
    return rows
      .map<ResolvedNavItem | null>((row) => {
        const href = resolveHref(row)
        // For non-leaf items, allow null href (rendered as section header).
        // For leaves with broken FK targets, drop them.
        const children = buildLevel(row.id)
        const linkType = row.linkType as MenuLinkType
        const expectsHref = linkType !== 'none'
        if (expectsHref && !href && children.length === 0) return null
        return {
          id: row.id,
          parentId: row.parentId,
          position: row.position,
          label: row.label,
          iconName: row.iconName,
          badge: row.badge,
          description: row.description,
          href,
          openInNewTab: row.openInNewTab,
          productCount: row.category?._count?.products ?? null,
          promoImageUrl: row.promoImage?.storagePath ?? null,
          promoHeading: row.promoHeading,
          promoBody: row.promoBody,
          promoLinkUrl: row.promoLinkUrl,
          children,
        }
      })
      .filter((v): v is ResolvedNavItem => v !== null)
  }

  return buildLevel(null)
}

export const getNavMenu = cache(async (location: MenuLocation): Promise<ResolvedNavMenu | null> => {
  const menu = await loadRaw(location)
  if (!menu || !menu.isPublished) return null
  return {
    id: menu.id,
    slug: menu.slug,
    name: menu.name,
    location: menu.location as MenuLocation,
    isPublished: menu.isPublished,
    publishedAt: menu.publishedAt,
    items: buildTree(menu.items),
  }
})

export type NavListEntry = { slug: string; name: string }

const loadNavBrands = unstable_cache(
  async (): Promise<NavListEntry[]> => {
    return db.brand
      .findMany({
        where: { isPublished: true },
        orderBy: { name: 'asc' },
        select: { slug: true, name: true },
      })
      .catch(() => [])
  },
  ['nav-brands'],
  { revalidate: LAYOUT_CACHE_SECONDS, tags: ['nav-brands'] }
)

const loadNavIndustries = unstable_cache(
  async (): Promise<NavListEntry[]> => {
    return db.industry
      .findMany({
        where: { isPublished: true },
        orderBy: { name: 'asc' },
        select: { slug: true, name: true },
      })
      .catch(() => [])
  },
  ['nav-industries'],
  { revalidate: LAYOUT_CACHE_SECONDS, tags: ['nav-industries'] }
)

export const getNavBrands = cache(async (): Promise<NavListEntry[]> => {
  return loadNavBrands()
})

/**
 * The Industries dropdown: designed pages first, then the published table rows.
 *
 * The designed pages have no `industries` row — see `industry-pages.ts` — so
 * they have to be unioned in here or the header's Industries menu is the one
 * place on the site that does not know they exist.
 *
 * `navName` rather than `card.name`: the dropdown is a narrow column, and the
 * index card can afford a longer title than a menu row can.
 */
export const getNavIndustries = cache(async (): Promise<NavListEntry[]> => {
  const rows = await loadNavIndustries()
  const designed = DESIGNED_INDUSTRY_PAGES.map((page) => ({
    slug: page.slug,
    name: page.card.navName,
  }))
  return [...designed, ...rows]
})
