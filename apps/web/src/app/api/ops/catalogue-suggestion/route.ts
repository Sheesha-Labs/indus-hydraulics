import { NextResponse } from 'next/server'
import { db } from '@indus/db'
import { catalogueSuggestionSchema, verifySuggestion } from '@indus/intake'
import { createDraftProduct } from '../../../../lib/products/create-draft'

/**
 * POST /api/ops/catalogue-suggestion (S21-T05, ADR-03): Indus Operations proposes a product; this creates an
 * UNPUBLISHED draft for a person to finish in the admin. Dark until S29: without OPS_WEBSITE_SIGNING_SECRET it is a
 * 404, as if it did not exist. Signed (X-Ops-Timestamp, X-Ops-Signature over `${ts}.${body}`); idempotent on the
 * suggestion id (the draft's SKU is derived from it, so a replay returns the same draft). Never publishes, never
 * calls revalidatePath and never purges a cache tag: a draft is not on the site.
 */
export const dynamic = 'force-dynamic'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export async function POST(req: Request) {
  const secret = process.env.OPS_WEBSITE_SIGNING_SECRET
  if (!secret) return new NextResponse('Not found', { status: 404 })
  const body = await req.text()
  if (body.length > 64_000) return NextResponse.json({ error: 'too_large' }, { status: 413 })
  const verdict = verifySuggestion(
    body,
    req.headers.get('x-ops-timestamp'),
    req.headers.get('x-ops-signature'),
    secret
  )
  if (!verdict.ok) return NextResponse.json({ error: verdict.reason }, { status: 401 })
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return NextResponse.json({ error: 'invalid' }, { status: 400 })
  }
  const parsed = catalogueSuggestionSchema.safeParse(json)
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 400 })
  const s = parsed.data
  try {
    const category = s.categorySlug
      ? await db.category.findUnique({ where: { slug: s.categorySlug }, select: { id: true } })
      : null
    const specs = Object.entries(s.specs)
    const descriptionLong = [
      s.description ? `<p>${escape(s.description)}</p>` : '',
      specs.length
        ? `<table><tbody>${specs.map(([k, v]) => `<tr><th>${escape(k)}</th><td>${escape(v)}</td></tr>`).join('')}</tbody></table>`
        : '',
    ].join('')
    const out = await createDraftProduct({
      sku: `OPS-SUG-${s.suggestionId.replace(/-/g, '').slice(-12).toUpperCase()}`,
      title: s.title,
      mpn: s.partNo,
      categoryId: category?.id ?? null,
      descriptionLong: descriptionLong || null,
    })
    return NextResponse.json({ productId: out.id, created: out.created }, { status: 202 })
  } catch (e) {
    console.error('[catalogue-suggestion] draft not created', e)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
