import 'server-only'
import { db } from '@indus/db'
import { recomputeContentScore } from '../recompute-content-score'

/**
 * An unpublished draft product, made the way the admin's "New product" makes one (unique slug from the title, the
 * category's default spec template attached), WITHOUT purging any cache or notifying IndexNow: a draft is not on
 * the site. Used by the signed catalogue-suggestion endpoint (S21-T05, dark until S29).
 */
function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || `product-${Date.now()}`
  )
}

async function uniqueSlug(base: string): Promise<string> {
  const baseSlug = slugify(base)
  let slug = baseSlug
  for (let n = 2; await db.product.findUnique({ where: { slug }, select: { id: true } }); n += 1)
    slug = `${baseSlug}-${n}`
  return slug
}

export async function createDraftProduct(input: {
  sku: string
  title: string
  mpn?: string | null
  categoryId?: string | null
  descriptionLong?: string | null
}): Promise<{ id: string; created: boolean }> {
  const existing = await db.product.findUnique({ where: { sku: input.sku }, select: { id: true } })
  if (existing) return { id: existing.id, created: false }
  const template = input.categoryId
    ? await db.category.findUnique({
        where: { id: input.categoryId },
        select: { defaultSpecTemplateId: true },
      })
    : null
  const product = await db.product.create({
    data: {
      sku: input.sku,
      title: input.title,
      slug: await uniqueSlug(input.title),
      mpn: input.mpn ?? null,
      categoryId: input.categoryId ?? null,
      specTemplateId: template?.defaultSpecTemplateId ?? null,
      descriptionLong: input.descriptionLong ?? null,
      status: 'draft',
    },
    select: { id: true },
  })
  await recomputeContentScore(product.id)
  return { id: product.id, created: true }
}
