/**
 * Shelf moves, seed retirements and megamenu links for the TechnipFMC flowline launch.
 *
 * Run AFTER the catalogue payloads are loaded with --publish (the new shelves `flow-iron-swivel-joints` and
 * `flow-iron-pup-joints` are created by the loader).
 *
 *   1. Moves every active swivel-joint and pup-joint listing still filed on Flow Line onto the new shelves
 *      (product URLs do not change).
 *   2. Retires the generic FMC seed listings the catalogue now covers (Ayush, 2026-12-06): status → draft and a
 *      301 from the old /p/ URL to the matching catalogue listing. Wellhead, gate, choke, SSV and other seed
 *      listings the flowline catalogue does not cover are left alone.
 *   3. Adds "Swivel Joints" and "Pup Joints" to the Flow Iron column of the megamenu.
 *
 * Script writes skip cache purges: afterwards run `vercel cache invalidate --tag categories,nav-menu,brands`
 * from the main checkout, and reload any open admin navigation editor before saving there.
 *
 *   tsx src/imports/2026-12-06-technipfmc-flowline/shelves.ts            # dry run
 *   tsx src/imports/2026-12-06-technipfmc-flowline/shelves.ts --write
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { db } from '../../index'

const RETIRE: Record<string, string> = {
  'IH-FI-SJ-1502-S10-1AX-15K-STD-FMC': 'technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi',
  'IH-FI-SJ-1502-S30-2AX-15K-STD-FMC': 'technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi',
  'IH-FI-SJ-1502-S50-3AX-15K-STD-FMC': 'technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi',
  'IH-FI-SJ-1502-S50-3AX-10K-SOUR-FMC': 'technipfmc-chiksan-sour-gas-swivel-joint-nace',
  'IH-FI-SJ-1502-S40-REEL-15K-STD-FMC': 'technipfmc-chiksan-coiled-tubing-reel-frac-swivel',
  'IH-FI-HL-1502-15K-STD-FMC': 'technipfmc-chiksan-cementing-circulating-hose-loops',
  'IH-FI-PJ-1502-MF-INT-15K-STD-FMC': 'technipfmc-weco-integral-pup-joint-fig-1502',
  'IH-FI-PJ-1002-MF-INT-10K-STD-FMC': 'technipfmc-weco-pup-joint-nps-fig-602-1002',
  'IH-FI-PJ-602-MF-INT-6K-STD-FMC': 'technipfmc-weco-pup-joint-nps-fig-602-1002',
  'IH-FI-CR-1502-FFFM-10K-SOUR-FMC': 'technipfmc-weco-integral-cross-fig-1502',
  'IH-FI-EL-1502-90LR-MF-10K-SOUR-FMC': 'technipfmc-weco-longsweep-elbow',
  'IH-FI-TE-1502-MFF-10K-SOUR-FMC': 'technipfmc-weco-integral-tee-fig-1502',
  'IH-FI-WY-1502-S-MFF-15K-STD-FMC': 'technipfmc-weco-integral-lateral-wye',
  'IH-OFV-PLUG-LT-3-1502MF-15K-STD-FMC': 'technipfmc-weco-ult-plug-valve-3-inch',
}

const MENU_SLUG = 'primary-megamenu'
const SECTION_LABEL = 'Oilfield Valves, Flow Iron & Pressure Control'
const COLUMN_LABEL = 'Flow Iron & Wellhead'
const LINKS = [
  { label: 'Swivel Joints', slug: 'flow-iron-swivel-joints', after: 'Hammer Unions' },
  { label: 'Pup Joints', slug: 'flow-iron-pup-joints', after: 'Swivel Joints' },
]

async function main() {
  const write = process.argv.includes('--write')
  const tag = write ? '' : '[dry-run] '

  // 1. Shelf moves
  const shelves = await db.category.findMany({
    where: { slug: { in: ['flow-iron-flow-line', 'flow-iron-swivel-joints', 'flow-iron-pup-joints'] } },
    select: { id: true, slug: true, isPublished: true },
  })
  const by = Object.fromEntries(shelves.map((c) => [c.slug, c]))
  if (!by['flow-iron-swivel-joints'] || !by['flow-iron-pup-joints']) throw new Error('load the flowline catalogue first')
  const onFlowLine = await db.product.findMany({
    where: { categoryId: by['flow-iron-flow-line']!.id, status: 'active', OR: [{ sku: { startsWith: 'IH-FI-SJ-' } }, { sku: { startsWith: 'IH-FI-PJ-' } }, { sku: { startsWith: 'IH-FI-BJ-' } }] },
    select: { id: true, sku: true },
  })
  for (const p of onFlowLine) {
    if (RETIRE[p.sku]) continue
    const to = p.sku.startsWith('IH-FI-SJ-') ? 'flow-iron-swivel-joints' : 'flow-iron-pup-joints'
    console.log(`  ${tag}move ${p.sku} → ${to}`)
    if (write) await db.product.update({ where: { id: p.id }, data: { categoryId: by[to]!.id } })
  }

  // 2. Retire overlapping seed listings
  for (const [sku, toSlug] of Object.entries(RETIRE)) {
    const p = await db.product.findUnique({ where: { sku }, select: { id: true, slug: true, status: true } })
    const target = await db.product.findUnique({ where: { slug: toSlug }, select: { status: true } })
    if (!p) { console.log(`  = ${sku} not found`); continue }
    if (target?.status !== 'active') throw new Error(`${toSlug} is not live — load the catalogue with --publish first`)
    console.log(`  ${tag}retire ${sku} (/p/${p.slug}) → /p/${toSlug}`)
    if (!write) continue
    await db.product.update({ where: { id: p.id }, data: { status: 'draft' } })
    await db.redirect.upsert({
      where: { fromPath: `/p/${p.slug}` },
      create: { fromPath: `/p/${p.slug}`, toPath: `/p/${toSlug}`, statusCode: 301, notes: 'FMC seed listing replaced by TechnipFMC catalogue listing (2026-12-06)' },
      update: { toPath: `/p/${toSlug}`, statusCode: 301, isActive: true },
    })
  }

  // 3. Megamenu
  const section = await db.navMenuItem.findFirst({ where: { label: SECTION_LABEL, parentId: null, menu: { slug: MENU_SLUG } }, select: { id: true } })
  if (!section) throw new Error(`section "${SECTION_LABEL}" not found`)
  const column = await db.navMenuItem.findFirst({ where: { label: COLUMN_LABEL, parentId: section.id }, select: { id: true, menuId: true } })
  if (!column) throw new Error(`column "${COLUMN_LABEL}" not found`)
  for (const l of LINKS) {
    const cat = await db.category.findUnique({ where: { slug: l.slug }, select: { id: true, isPublished: true } })
    if (!cat?.isPublished) throw new Error(`${l.slug} is not published`)
    const already = await db.navMenuItem.findFirst({ where: { parentId: column.id, categoryId: cat.id }, select: { id: true } })
    if (already) { console.log(`  = ${l.label} already in the menu`); continue }
    const after = await db.navMenuItem.findFirst({ where: { parentId: column.id, label: l.after }, select: { position: true } })
    if (!after && !write) { console.log(`  [dry-run] add ${l.label} after ${l.after}`); continue }
    if (!after) throw new Error(`"${l.after}" not found in ${COLUMN_LABEL}`)
    const position = after.position + 1
    console.log(`  ${tag}add ${l.label} at position ${position} (shifting later items)`)
    if (!write) continue
    await db.navMenuItem.updateMany({ where: { parentId: column.id, position: { gte: position } }, data: { position: { increment: 1 } } })
    await db.navMenuItem.create({ data: { menuId: column.menuId, parentId: column.id, position, label: l.label, linkType: 'category', categoryId: cat.id } })
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
