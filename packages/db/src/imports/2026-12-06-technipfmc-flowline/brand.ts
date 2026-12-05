/**
 * TechnipFMC brand page.
 *
 * The site already had a brand row `fmc-technologies` ("FMC Technologies") carrying 55 seed listings. Ayush
 * decided on 2026-12-06 to rename that row to TechnipFMC with the slug `technipfmc` and 301 the old brand URL,
 * so every existing FMC listing follows. The flowline catalogue (Weco, Chiksan, Coflexip) is loaded from
 * `data/catalogue-technipfmc-*`.
 *
 * Wording rule (Ayush, 2026-10-10, re-confirmed 2026-12-06): the site lists TechnipFMC as a make we supply and
 * never calls Indus an authorised TechnipFMC representative or distributor. `isAuthorizedDistributor` stays false.
 *
 * This runner:
 *   - `--write` renames `fmc-technologies` to `technipfmc` / "TechnipFMC" (or creates the row if neither
 *     exists), writes description and SEO, writes the Pages & Blocks document `brand/technipfmc`, and adds the
 *     `/brands/fmc-technologies` → `/brands/technipfmc` redirect;
 *   - `--logo=<png>` uploads the logo to `product-images/brands/logos/technipfmc-logo.png` and links it;
 *   - `--publish` publishes the brand, and refuses while it has no active product.
 *
 *   bun run --cwd packages/db tsx src/imports/2026-12-06-technipfmc-flowline/brand.ts              # dry run
 *   bun run --cwd packages/db tsx src/imports/2026-12-06-technipfmc-flowline/brand.ts --write --logo=<png>
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BRAND_SECTIONS, brandPageDef, subPageContentKey, validateSections, type StoredSection } from '@indus/domain'
import type { Prisma } from '@prisma/client'
import { createClient } from '@supabase/supabase-js'

import { db } from '../../index'

const OLD_SLUG = 'fmc-technologies'
const SLUG = 'technipfmc'
const NAME = 'TechnipFMC'
const LOGO_KEY = 'brands/logos/technipfmc-logo.png'

const BRAND = {
  name: NAME,
  description:
    'TechnipFMC makes the Weco® and Chiksan® flowline equipment that sets the standard for high-pressure well-service iron — Weco ULT plug valves, top-entry, in-line flapper and dart check valves, the ePRV electronic relief valve, butterfly valves, wing unions from Figure 100 to Figure 2002, integral fittings and pup joints, Chiksan Longsweep and TripleStep swivel joints and cementing hoses — plus Coflexip® flexible pipe, frac manifold trailers and the TPR pipe restraint. Its flowline plant in Stephenville, Texas is API Q1 and ISO 9001 approved. Indus Hydraulics supplies genuine TechnipFMC flowline products, wellhead and valve equipment from Dubai across the Middle East and Africa.',
  seoTitle: 'TechnipFMC Weco & Chiksan Flowline Supplier UAE',
  seoDescription:
    'Genuine TechnipFMC Weco plug and check valves, wing unions, fittings, pup joints, Chiksan swivel joints and Coflexip flexible pipe, quoted from Dubai.',
  focusKeyword: 'TechnipFMC Weco Chiksan supplier',
  isAuthorizedDistributor: false,
  country: 'United States',
}

const FAQ: { q: string; a: string }[] = [
  {
    q: 'Which TechnipFMC products does Indus Hydraulics supply?',
    a: 'The TechnipFMC flowline range — Weco® ULT and DR plug valves, top-entry, in-line flapper and dart check valves with their repair kits, Weco pressure relief valves and the ePRV, Weco butterfly valves with handles and actuators, Weco wing unions, integral fittings and pup joints, Chiksan® swivel joints and cementing and circulating hoses, Coflexip® flexible pipe, frac manifold trailers and the TPR pipe restraint — as well as TechnipFMC wellhead and valve equipment. We quote from Dubai for the GCC, the wider Middle East and Africa.',
  },
  {
    q: 'What are Weco and Chiksan?',
    a: 'They are TechnipFMC\'s flowline brands. Weco® covers the wing unions and the valves, fittings and pup joints built with Weco union ends; Chiksan® covers the swivel joints and the all-steel cementing and circulating hoses made from them. Both are made at TechnipFMC\'s flowline plant in Stephenville, Texas.',
  },
  {
    q: 'Can I order with a TechnipFMC part number?',
    a: 'Yes — it is the fastest way. Every listing gives the TechnipFMC part numbers in its size table, prefixed IH-FMC- on our site: IH-FMC-P516114 is TechnipFMC P516114. Send the number from the nameplate or your parts list and we confirm the part and quote.',
  },
  {
    q: 'What does the -LT suffix mean?',
    a: 'It marks TechnipFMC\'s low-temperature version: the standard part number with -LT added, Charpy tested to −40 °F (−40 °C) and fitted with low-temperature seals. Where TechnipFMC publishes an -LT number we list it beside the standard part; some are consult-factory.',
  },
  {
    q: 'Do you supply sour gas (NACE) flowline equipment?',
    a: 'Yes. TechnipFMC makes sour gas wing unions, swivel joints, valves and iron to NACE MR0175 and API RP 14E, painted olive green and stamped for identification. Sour gas ratings are lower than standard ratings for most figures — see the sour gas listings — and sour and standard parts must never be mixed.',
  },
  {
    q: 'Why must Weco union figures never be mixed?',
    a: 'Unions of different figure numbers or pressure ratings can appear to engage and still fail under pressure. TechnipFMC requires every union and component to be positively identified before make-up; all parts of the same figure, size and pressure rating interchange, and the 2-inch Figure 602 and 1002 female subs are made so they cannot engage a 2-inch Figure 1502 nut.',
  },
  {
    q: 'What certification comes with TechnipFMC flowline products?',
    a: 'TechnipFMC\'s flowline quality system is approved by API (Q1) and to ISO 9001, and by DNV GL to Module H of the Pressure Equipment Directive, with CE marking on most products. Material certification and traceability are available, and Chiksan and Weco products can be supplied with type and case approval from DNV, Lloyd\'s, ABS and others. Tell us what your job requires when you enquire.',
  },
  {
    q: 'What should I send for a quotation?',
    a: 'The TechnipFMC part number is quickest. Otherwise send the product, size, union figure or end connection, pressure, service (standard, sour gas or low temperature), quantity and delivery point. We reply within one business day with availability, lead time and a fixed price.',
  },
]

const COPY: Record<string, Record<string, unknown>> = {
  series: { heading: 'TechnipFMC product families' },
  top_skus: { heading: 'TechnipFMC flowline products', cta_label: 'All TechnipFMC products' },
  faq: { eyebrow: 'TechnipFMC FAQ', heading: 'Buying TechnipFMC flowline equipment', items: FAQ },
  lead: {
    heading: 'Send us the TechnipFMC part number',
    body: 'Send the TechnipFMC (Weco or Chiksan) part number, or the product, size, figure, pressure and service. We reply within one business day with availability, lead time and a fixed-price quote.',
  },
}

function loadWebEnv() {
  const file = resolve(__dirname, '../../../../../apps/web/.env.local')
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
    if (!m || process.env[m[1]!]) continue
    process.env[m[1]!] = m[2]!.trim().replace(/^["'](.*)["']$/, '$1')
  }
}

function pngSize(buf: Buffer): { width: number; height: number } {
  if (buf.readUInt32BE(12) !== 0x49484452) throw new Error('not a PNG')
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

async function main() {
  const write = process.argv.includes('--write')
  const publish = process.argv.includes('--publish')
  const logoPath = process.argv.find((a) => a.startsWith('--logo='))?.slice('--logo='.length)

  const sel = { id: true, slug: true, isPublished: true } as const
  let brand = (await db.brand.findUnique({ where: { slug: SLUG }, select: sel })) ?? (await db.brand.findUnique({ where: { slug: OLD_SLUG }, select: sel }))
  console.log(`[technipfmc] brand row: ${brand ? `${brand.slug} (${brand.isPublished ? 'published' : 'unpublished'})` : 'missing'}`)

  const def = brandPageDef({ name: NAME, slug: SLUG })
  const doc = BRAND_SECTIONS.map((d) => ({ key: d.key, enabled: true, values: { ...(COPY[d.key] ?? {}) } }) as StoredSection)
  const result = validateSections(def, doc)
  if (!result.ok) {
    console.error(result.issues)
    throw new Error('page document failed validation')
  }
  const stored = result.sections
  const faqItems = (stored.find((s) => s.key === 'faq')?.values.items ?? []) as unknown[]
  if (faqItems.length !== FAQ.length) throw new Error(`FAQ lost in validation: ${faqItems.length}/${FAQ.length}`)
  const key = subPageContentKey('brand', SLUG)
  console.log(`[technipfmc] ${key}: ${stored.map((s) => s.key).join(', ')}; ${FAQ.length} FAQs`)

  if (publish) {
    if (!brand || brand.slug !== SLUG) throw new Error('run --write first')
    const live = await db.product.count({ where: { brandId: brand.id, status: 'active' } })
    if (live === 0) throw new Error('no active TechnipFMC products')
    await db.brand.update({ where: { id: brand.id }, data: { isPublished: true } })
    console.log(`[technipfmc] published (${live} active products)`)
    return
  }
  if (!write) {
    console.log('[technipfmc] dry run — pass --write to apply')
    return
  }

  if (!brand) {
    brand = await db.brand.create({ data: { slug: SLUG, name: NAME, isPublished: false }, select: sel })
    console.log('[technipfmc] created brand row (unpublished)')
  } else if (brand.slug === OLD_SLUG) {
    await db.brand.update({ where: { id: brand.id }, data: { slug: SLUG } })
    console.log(`[technipfmc] renamed slug ${OLD_SLUG} → ${SLUG}`)
  }
  await db.redirect.upsert({
    where: { fromPath: `/brands/${OLD_SLUG}` },
    create: { fromPath: `/brands/${OLD_SLUG}`, toPath: `/brands/${SLUG}`, statusCode: 301, notes: 'FMC Technologies brand renamed TechnipFMC (2026-12-06)' },
    update: { toPath: `/brands/${SLUG}`, statusCode: 301, isActive: true },
  })
  console.log(`[technipfmc] redirect /brands/${OLD_SLUG} → /brands/${SLUG}`)

  if (logoPath) {
    loadWebEnv()
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const skey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !skey) throw new Error('Supabase env missing')
    const sb = createClient(url, skey, { auth: { persistSession: false, autoRefreshToken: false } })
    const buf = readFileSync(logoPath)
    const { width, height } = pngSize(buf)
    const { error } = await sb.storage.from('product-images').upload(LOGO_KEY, buf, { upsert: true, contentType: 'image/png', cacheControl: '31536000' })
    if (error) throw new Error(`logo upload failed: ${error.message}`)
    const storagePath = sb.storage.from('product-images').getPublicUrl(LOGO_KEY).data.publicUrl
    const media =
      (await db.media.findFirst({ where: { storagePath }, select: { id: true } })) ??
      (await db.media.create({
        data: {
          kind: 'image', mimeType: 'image/png', originalFilename: 'technipfmc-logo.png', storagePath, bytes: buf.length, width, height,
          alt: 'TechnipFMC logo',
          caption: 'Maker logo from technipfmc.com (SVG rendered to transparent PNG); maker image use permitted (Ayush, 2026-10-08)',
        },
        select: { id: true },
      }))
    await db.brand.update({ where: { id: brand.id }, data: { logoId: media.id } })
    console.log(`[technipfmc] logo ${width}×${height} linked (media ${media.id})`)
  }

  await db.brand.update({ where: { id: brand.id }, data: BRAND })
  const sections = stored as unknown as Prisma.InputJsonValue
  await db.pageContent.upsert({ where: { key }, create: { key, kind: 'brand', sections }, update: { sections } })
  console.log('[technipfmc] brand record and page document written')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
