/**
 * O'Drill MCM brand page.
 *
 * Indus Hydraulics is an authorised O'Drill MCM distributor (Ayush, 2026-11-29). O'Drill/MCM, Inc. of
 * Houston makes oilfield valves its brochures call 100% interchangeable with DEMCO, OTECO, Cameron,
 * Retsco, Baker and Halliburton designs. Its catalogue is `data/catalogue-odrill-mcm`.
 *
 * This runner:
 *   - creates the `odrill-mcm` brand row when it is missing (unpublished);
 *   - `--logo=<png>` uploads the logo to `product-images/brands/logos/odrill-mcm-logo.png` and links it;
 *   - `--write` writes the brand record (description, SEO, partner year) and its Pages & Blocks document
 *     `brand/odrill-mcm`: every BRAND_SECTIONS band in template order, the series heading, an
 *     eight-question FAQ and the closing call to action;
 *   - `--publish` publishes the brand, and refuses while it has no active product.
 *
 *   bun run --cwd packages/db tsx src/imports/2026-11-29-odrill-mcm-brand-page/run.ts                 # dry run
 *   bun run --cwd packages/db tsx src/imports/2026-11-29-odrill-mcm-brand-page/run.ts --write --logo=<png>
 *   bun run --cwd packages/db tsx src/imports/2026-11-29-odrill-mcm-brand-page/run.ts --publish
 *
 * Interchange wording follows what O'Drill MCM publishes for each family, and nothing more. No API
 * monogram or NACE claim: O'Drill literature makes none.
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BRAND_SECTIONS, brandPageDef, subPageContentKey, validateSections, type StoredSection } from '@indus/domain'
import type { Prisma } from '@prisma/client'
import { createClient } from '@supabase/supabase-js'

import { db } from '../../index'

const SLUG = 'odrill-mcm'
const NAME = "O'Drill MCM"
const LOGO_KEY = 'brands/logos/odrill-mcm-logo.png'

const BRAND = {
  description:
    "O'Drill/MCM, Inc. of Houston, Texas, established in 1982, makes oilfield valves and parts: DEMCO DM-type gate valves, OTECO Model 72 and Cameron Type 'S' Flex-Seal-type gate valves, DEMCO-type and Cameron/OTECO-type shear relief valves, Cameron and Retsco-type Type B and Type C reset relief valves, Baker-type drill pipe float valves, Halliburton-type plug valves and NE-C, NE-I and NE-D butterfly valves, with their repair kits and spare parts. O'Drill MCM states that each range is 100% interchangeable with the design it is named for. Indus Hydraulics is an authorised O'Drill MCM distributor and supplies the range across the Middle East from Dubai.",
  seoTitle: "O'Drill MCM Distributor UAE — DEMCO & OTECO Type Valves",
  seoDescription:
    "Authorised O'Drill MCM distributor: DEMCO DM and OTECO Model 72-type gate valves, shear and reset relief valves, Baker-type float valves, plug and butterfly valves, kits and parts.",
  focusKeyword: "O'Drill MCM distributor",
  isAuthorizedDistributor: true,
  country: 'United States',
  partnerSince: 2026,
}

const FAQ: { q: string; a: string }[] = [
  {
    q: "Is Indus Hydraulics an authorised O'Drill MCM distributor?",
    a: "Yes. Indus Hydraulics is an authorised distributor of O'Drill MCM valves, repair kits and spare parts. We quote from Dubai, UAE, and supply the GCC, the wider Middle East and export projects.",
  },
  {
    q: "What does O'Drill MCM make?",
    a: "O'Drill/MCM, Inc. makes oilfield valves and parts in Houston, Texas: DGV gate valves of the DEMCO DM type, GV gate valves of the OTECO Model 72 and Cameron Type 'S' Flex-Seal type, DRV and PRV shear relief valves, Type B and Type C reset relief valves up to 7,500 psi, Model F, G and GA drill pipe float valves, quarter-turn plug valves of the Halliburton type and NE-C, NE-I and NE-D butterfly valves. MCM has also built centrifugal pumps since 1943.",
  },
  {
    q: "Which designs are O'Drill MCM valves interchangeable with?",
    a: "O'Drill MCM states 100% interchangeability as follows: DGV gate valves with the DEMCO DM type; GV gate valves with the OTECO Model 72 (and Model 66) and Cameron Type 'S' Flex-Seal; DRV shear relief valves with DEMCO; PRV shear relief valves with Cameron and OTECO; Type B and C reset relief valves with Cameron and Retsco; float valves with Baker; plug valves with Halliburton; and the NE-C butterfly valve with the DEMCO NE-C style. DEMCO, OTECO, Cameron, Retsco, Baker and Halliburton are trademarks of their owners, and O'Drill MCM is not affiliated with them.",
  },
  {
    q: "Can I order an O'Drill MCM part from the OEM part number?",
    a: "Yes. O'Drill MCM prints the OEM numbers beside its own for identification — Baker numbers for float valves and kits, OTECO and Cameron numbers for PRV relief valve parts, and Cameron numbers for Model 72-type gate valve parts. Our listings carry the same cross-reference, so send the OEM number from your nameplate or parts list and we match the O'Drill part.",
  },
  {
    q: "How are O'Drill MCM part numbers shown on this site?",
    a: "Each O'Drill MCM row carries our prefix IH-ODM- followed by the O'Drill number, for example IH-ODM-DGVRK250-101 for the 2-inch 5,000 psi major repair kit for DEMCO DM-type gate valves. The size table on each listing gives the O'Drill number with its size, pressure, end connection or set range, and the OEM number where O'Drill prints one.",
  },
  {
    q: "Are O'Drill MCM valves suitable for sour gas service?",
    a: "Only where O'Drill MCM says so. Its Type B and Type C reset relief valves are rated good for H2S service, and its plug valves offer a K-500 Monel plug and Viton seals for H2S service. For the gate, shear relief and float valves, tell us the service and we confirm the trim with O'Drill MCM before you order.",
  },
  {
    q: "What certification and documentation come with O'Drill MCM valves?",
    a: "O'Drill MCM is ISO 9001:2015 certified. Its reset relief valves come with data books and material certification and traceability, its plug valves are documented with data books, its Model 72-type gate valve parts come with material certification and traceability, its gate valves are hydrostatically tested after assembly, and DNV type approval is available on the reset relief valves. O'Drill MCM makes no API monogram or NACE claim for these products. Each product carries a one-year warranty against defects in material and workmanship.",
  },
  {
    q: "What should I send to order O'Drill MCM valves or parts?",
    a: "The O'Drill or OEM part number is quickest. Otherwise send the valve type and the design it replaces, the size, the working pressure or set range, the end connections and the service, with a nameplate photo if you have one. We confirm the part and quote by return.",
  },
]

const COPY: Record<string, Record<string, unknown>> = {
  series: { heading: "O'Drill MCM product families" },
  faq: { eyebrow: "O'Drill MCM FAQ", heading: "Buying O'Drill MCM from Indus Hydraulics", items: FAQ },
  lead: {
    heading: 'Send us the OEM or O’Drill part number',
    body: "Send the O'Drill MCM number, or the DEMCO, OTECO, Cameron, Baker or Halliburton number it replaces, with the size, pressure and service. We reply within one business day with availability, lead time and a fixed-price quote.",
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
      console.log(`[odrill-brand] brand ${SLUG} missing — --write creates it (unpublished)`)
    } else {
      brand = await db.brand.create({
        data: { slug: SLUG, name: NAME, isPublished: false },
        select: { id: true, logoId: true, isPublished: true },
      })
      console.log(`[odrill-brand] created brand ${SLUG} (unpublished)`)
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
  console.log(`[odrill-brand] ${key}: ${stored.map((s) => s.key).join(', ')}; ${FAQ.length} FAQs`)

  if (!brand) return

  if (publish) {
    const live = await db.product.count({ where: { brandId: brand.id, status: 'active' } })
    if (live === 0) throw new Error("no active O'Drill MCM products — load the catalogue with --publish first")
    await db.brand.update({ where: { id: brand.id }, data: { isPublished: true } })
    console.log(`[odrill-brand] published (${live} active products)`)
    return
  }
  if (!write) {
    console.log('[odrill-brand] dry run — pass --write to apply')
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
          originalFilename: 'odrill-mcm-logo.png',
          storagePath,
          bytes: buf.length,
          width,
          height,
          alt: "O'Drill MCM logo",
          caption: "Maker logo from odrillmcm.com, recoloured on transparent (authorised distributor, 2026-11-29)",
        },
        select: { id: true },
      }))
    await db.brand.update({ where: { id: brand.id }, data: { logoId: media.id } })
    console.log(`[odrill-brand] logo ${width}×${height} linked (media ${media.id})`)
  }

  await db.brand.update({ where: { id: brand.id }, data: BRAND })
  const sections = stored as unknown as Prisma.InputJsonValue
  await db.pageContent.upsert({ where: { key }, create: { key, kind: 'brand', sections }, update: { sections } })
  console.log('[odrill-brand] brand record and page document written')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
