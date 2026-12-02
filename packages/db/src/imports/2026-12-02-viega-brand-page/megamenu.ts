/**
 * Megamenu section "Press Fittings & Building Services" (root category `press-fitting-systems-uae`), added
 * after Seamless Finned Tubes, with one column per published shelf and a column for the Viega brand page.
 * Later Viega waves add their shelves here by extending COLUMNS and re-running.
 *
 * Idempotent: the section and each column are matched by label and created only when missing; a column whose
 * category is not yet published is skipped. Script writes skip the nav-menu purge — run
 * `vercel cache invalidate --tag nav-menu` afterwards, and reload any open admin navigation editor first.
 *
 *   tsx src/imports/2026-12-02-viega-brand-page/megamenu.ts --dry-run
 *   tsx src/imports/2026-12-02-viega-brand-page/megamenu.ts
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { db } from '../../index'

const MENU_SLUG = 'primary-megamenu'
const SECTION = { label: 'Press Fittings & Building Services', category: 'press-fitting-systems-uae' }
const COLUMNS: { label: string; category?: string; brand?: string }[] = [
  { label: 'Gas Press Fittings (LPG & Natural Gas)', category: 'gas-press-fittings' },
  { label: 'Press Tools, Jaws & Rings', category: 'press-tools-jaws-rings' },
  { label: 'Viega (Authorised Distributor)', brand: 'viega' },
]

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const menu = await db.navMenu.findUnique({ where: { slug: MENU_SLUG }, select: { id: true } })
  if (!menu) throw new Error(`menu ${MENU_SLUG} not found`)
  const root = await db.category.findUnique({ where: { slug: SECTION.category }, select: { id: true, isPublished: true } })
  if (!root?.isPublished) throw new Error(`category ${SECTION.category} missing or unpublished`)
  let section = await db.navMenuItem.findFirst({ where: { menuId: menu.id, parentId: null, label: SECTION.label }, select: { id: true } })
  if (!section) {
    const max = await db.navMenuItem.aggregate({ where: { menuId: menu.id, parentId: null }, _max: { position: true } })
    const position = (max._max.position ?? -1) + 1
    console.log(`  ${dryRun ? '[dry-run] would add' : '+'} section ${SECTION.label} at ${position}`)
    if (dryRun) return
    section = await db.navMenuItem.create({
      data: { menuId: menu.id, parentId: null, position, label: SECTION.label, linkType: 'category', categoryId: root.id },
      select: { id: true },
    })
  }
  let position = 0
  for (const col of COLUMNS) {
    const existing = await db.navMenuItem.findFirst({ where: { parentId: section.id, label: col.label }, select: { id: true } })
    if (existing) {
      console.log(`  = ${col.label}`)
      position++
      continue
    }
    let data: { linkType: 'category' | 'brand'; categoryId?: string; brandId?: string }
    if (col.category) {
      const c = await db.category.findUnique({ where: { slug: col.category }, select: { id: true, isPublished: true } })
      if (!c?.isPublished) {
        console.log(`  - skip ${col.label}: ${col.category} unpublished`)
        continue
      }
      data = { linkType: 'category', categoryId: c.id }
    } else {
      const b = await db.brand.findUnique({ where: { slug: col.brand! }, select: { id: true, isPublished: true } })
      if (!b?.isPublished) {
        console.log(`  - skip ${col.label}: brand ${col.brand} unpublished`)
        continue
      }
      data = { linkType: 'brand', brandId: b.id }
    }
    console.log(`  ${dryRun ? '[dry-run] would add' : '+'} ${col.label} at ${position}`)
    if (!dryRun) await db.navMenuItem.create({ data: { menuId: menu.id, parentId: section.id, position, label: col.label, ...data } })
    position++
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
