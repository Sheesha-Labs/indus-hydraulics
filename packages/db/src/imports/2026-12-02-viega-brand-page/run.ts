/**
 * Viega brand page.
 *
 * Indus Hydraulics holds a Viega agency / authorised-distributor agreement (Ayush, 2026-12-02). Viega GmbH & Co. KG
 * of Attendorn, Germany, makes press fitting systems for building services; Viega Middle East Trading FZE in Dubai
 * sells the MegaPressG gas system in the UAE. Its catalogue starts with `data/catalogue-viega-gas-press`.
 *
 * This runner:
 *   - creates the `viega` brand row when it is missing (unpublished);
 *   - `--logo=<png>` uploads the logo to `product-images/brands/logos/viega-logo.png` and links it;
 *   - `--write` writes the brand record (description, SEO, partner year) and its Pages & Blocks document
 *     `brand/viega`: every BRAND_SECTIONS band in template order, the series heading, an eight-question FAQ and
 *     the closing call to action;
 *   - `--publish` publishes the brand, and refuses while it has no active product.
 *
 *   bun run --cwd packages/db tsx src/imports/2026-12-02-viega-brand-page/run.ts                 # dry run
 *   bun run --cwd packages/db tsx src/imports/2026-12-02-viega-brand-page/run.ts --write --logo=<png>
 *   bun run --cwd packages/db tsx src/imports/2026-12-02-viega-brand-page/run.ts --publish
 *
 * Facts are Viega's own: company figures from Viega's 2026 UAE catalogue and Topics brochure, MegaPressG ratings
 * from its product instructions (PI-MP 531441) and engineering specification (ES-MP 0223). No Civil Defence
 * approval is claimed: the copy says what Viega states (IMQ test to ANSI LC 4 with UAE pipe) and offers certificates.
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BRAND_SECTIONS, brandPageDef, subPageContentKey, validateSections, type StoredSection } from '@indus/domain'
import type { Prisma } from '@prisma/client'
import { createClient } from '@supabase/supabase-js'

import { db } from '../../index'

const SLUG = 'viega'
const NAME = 'Viega'
const LOGO_KEY = 'brands/logos/viega-logo.png'

const BRAND = {
  description:
    'Viega is a family-owned German maker of piping and installation systems for buildings, founded in 1899 in Attendorn and the world leader in metallic press connecting technology. It employs more than 5,500 people and makes over 17,000 products: press fitting systems in carbon steel, stainless steel, copper, bronze, copper-nickel and multilayer pipe, press valves and press tools, drainage, pre-wall and flushing systems and radiant heating. Its MegaPressG system joins carbon steel pipe for natural gas and LPG without welding or threading. Indus Hydraulics is an authorised Viega distributor and supplies Viega press fittings, valves and tools to MEP and gas contractors across the UAE and the GCC.',
  seoTitle: 'Viega Distributor UAE — MegaPressG Gas Press Fittings',
  seoDescription:
    'Authorised Viega distributor in the UAE: MegaPressG press fittings and valves for LPG and natural gas, MegaPress tools, and Viega press systems for building services.',
  focusKeyword: 'viega distributor uae',
  isAuthorizedDistributor: true,
  country: 'Germany',
  partnerSince: 2026,
}

const FAQ: { q: string; a: string }[] = [
  {
    q: 'Is Indus Hydraulics an authorised Viega distributor?',
    a: 'Yes. Indus Hydraulics holds a Viega distribution agreement and supplies Viega press fittings, press valves and press tools from Dubai to contractors in the UAE, the GCC and export projects.',
  },
  {
    q: 'What is Viega MegaPressG?',
    a: 'MegaPressG is Viega’s press fitting system for fuel gas on carbon steel pipe. Fittings from ½" to 4" join ASTM A53 or A106 pipe, Schedule 10 to 40, with a cold press connection. They have an HNBR sealing element marked yellow, a stainless steel grip ring and Viega’s Smart Connect feature, and Viega rates them for fuel gas at 0 to 125 psi.',
  },
  {
    q: 'Can MegaPressG be used for LPG in UAE buildings?',
    a: 'MegaPressG meets ANSI LC 4 / CSA 6.32, the standard for press-connect fittings in fuel gas systems, and Viega’s instructions cover propane (LPG) and natural gas. For the UAE market, Viega Middle East had the system tested to ANSI LC 4 by IMQ using UAE pipe. Gas installations are approved by Civil Defence, so tell us what your submission needs and we send the matching Viega certificates.',
  },
  {
    q: 'Why press gas pipe instead of welding or threading it?',
    a: 'A press joint is made cold with a battery tool in seconds, so there is no hot work permit, fire watch, threading oil or weld inspection, and the line can be worked on in occupied buildings. Viega cites a BSRIA time-and-motion study in which pressing was much faster than welding, threading or grooving the same pipework.',
  },
  {
    q: 'Which press tools do I need for MegaPressG?',
    a: 'A Viega press tool such as the Pressgun 6 Plus, with MegaPress press jaws for ½–1", MegaPress press rings and the V2 actuator for 1¼–2", and MegaPress XL rings with the XL PressBooster or Z3 actuator for 2½–4". The MegaPress jaw and ring set (Model 2880.71) covers ½–2" in one case.',
  },
  {
    q: 'What other Viega systems can you supply?',
    a: 'MegaPress for carbon steel heating, chilled water, fire and compressed air; MegaPress stainless and Sanpress Inox for stainless steel; ProPress and Profipress for copper; Seapress and MegaPress CuNi for copper-nickel marine piping; Raxofix and Smartpress multilayer systems; press valves; drainage and pre-wall systems. Send the system and part numbers and we quote.',
  },
  {
    q: 'How are Viega part numbers shown on this site?',
    a: 'Each Viega row carries our prefix IH-VGA- followed by the Viega part or article number, for example IH-VGA-25201 for the ½" MegaPressG 90° elbow, Viega part no. 25201. Search by the Viega number, the Viega model number (6616 for the elbow) or the size.',
  },
  {
    q: 'What documents come with Viega products?',
    a: 'Viega publishes technical data sheets, product and installation instructions, submittal packages and approval certificates for each system. We send the documents for the parts you order, including the certificates your consultant or Civil Defence submission asks for.',
  },
]

const COPY: Record<string, Record<string, unknown>> = {
  series: { heading: 'Viega systems we supply' },
  faq: { eyebrow: 'Viega FAQ', heading: 'Buying Viega from Indus Hydraulics', items: FAQ },
  lead: {
    heading: 'Send us your Viega bill of quantities',
    body: 'Send Viega part numbers, or the sizes and fittings from your drawings, with the system and the medium. We reply within one business day with availability, lead time and a quotation, and attach the Viega certificates you need.',
  },
}

/** The storage keys live in the web app's env file, not the db package's. */
function loadWebEnv() {
  const file = resolve(__dirname, '../../../../../apps/web/.env.local')
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
    if (!m || process.env[m[1]!]) continue
    process.env[m[1]!] = m[2]!.trim().replace(/^["'](.*)["']$/, '$1')
  }
}

function loadSupabase() {
  loadWebEnv()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for --logo')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** Width and height from a PNG IHDR chunk. */
function pngSize(buf: Buffer): { width: number; height: number } {
  if (buf.readUInt32BE(12) !== 0x49484452) throw new Error('not a PNG')
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

async function main() {
  const write = process.argv.includes('--write')
  const publish = process.argv.includes('--publish')
  const logoPath = process.argv.find((a) => a.startsWith('--logo='))?.slice('--logo='.length)

  let brand = await db.brand.findUnique({ where: { slug: SLUG }, select: { id: true, logoId: true, isPublished: true } })
  if (!brand) {
    if (!write) {
      console.log(`[viega-brand] brand ${SLUG} missing — --write creates it (unpublished)`)
    } else {
      brand = await db.brand.create({
        data: { slug: SLUG, name: NAME, isPublished: false },
        select: { id: true, logoId: true, isPublished: true },
      })
      console.log(`[viega-brand] created brand ${SLUG} (unpublished)`)
    }
  }

  const def = brandPageDef({ name: NAME, slug: SLUG })
  const doc: StoredSection[] = BRAND_SECTIONS.map((d) => ({ key: d.key, enabled: true, values: { ...(COPY[d.key] ?? {}) } }) as StoredSection)
  const result = validateSections(def, doc)
  if (!result.ok) {
    console.error(result.issues)
    throw new Error('page document failed validation')
  }
  const stored = result.sections
  const faqItems = (stored.find((s) => s.key === 'faq')?.values.items ?? []) as unknown[]
  if (faqItems.length !== FAQ.length) throw new Error(`FAQ lost in validation: ${faqItems.length}/${FAQ.length}`)
  const key = subPageContentKey('brand', SLUG)
  console.log(`[viega-brand] ${key}: ${stored.map((s) => s.key).join(', ')}; ${FAQ.length} FAQs`)

  if (!brand) return

  if (publish) {
    const live = await db.product.count({ where: { brandId: brand.id, status: 'active' } })
    if (live === 0) throw new Error("no active Viega products — load the catalogue with --publish first")
    await db.brand.update({ where: { id: brand.id }, data: { isPublished: true } })
    console.log(`[viega-brand] published (${live} active products)`)
    return
  }
  if (!write) {
    console.log('[viega-brand] dry run — pass --write to apply')
    return
  }

  if (logoPath) {
    const buf = readFileSync(logoPath)
    const { width, height } = pngSize(buf)
    const sb = loadSupabase()
    const { error } = await sb.storage
      .from('product-images')
      .upload(LOGO_KEY, buf, { upsert: true, contentType: 'image/png', cacheControl: '31536000' })
    if (error) throw new Error(`logo upload failed: ${error.message}`)
    const storagePath = sb.storage.from('product-images').getPublicUrl(LOGO_KEY).data.publicUrl
    const existingMedia = await db.media.findFirst({ where: { storagePath }, select: { id: true } })
    const media =
      existingMedia ??
      (await db.media.create({
        data: {
          kind: 'image',
          mimeType: 'image/png',
          originalFilename: 'viega-logo.png',
          storagePath,
          bytes: buf.length,
          width,
          height,
          alt: 'Viega logo',
          caption: 'Maker logo from viega.com (authorised Viega distributor, 2026-12-02)',
        },
        select: { id: true },
      }))
    await db.brand.update({ where: { id: brand.id }, data: { logoId: media.id } })
    console.log(`[viega-brand] logo ${width}×${height} linked (media ${media.id})`)
  }

  await db.brand.update({ where: { id: brand.id }, data: BRAND })
  const sections = stored as unknown as Prisma.InputJsonValue
  await db.pageContent.upsert({ where: { key }, create: { key, kind: 'brand', sections }, update: { sections } })
  console.log('[viega-brand] brand record and page document written')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
