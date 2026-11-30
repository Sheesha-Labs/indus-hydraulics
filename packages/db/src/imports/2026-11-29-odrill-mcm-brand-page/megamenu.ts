/**
 * Megamenu link to `/interchangeable-valves`, as the last entry of the "Oilfield Valves" column (Oilfield
 * Valves, Flow Iron & Pressure Control), after Float Valves.
 *
 * Run only after the route is deployed. Idempotent: an entry already pointing at the path is left alone.
 * Script writes skip the nav-menu purge — run `vercel cache invalidate --tag nav-menu` afterwards, and
 * reload any open admin navigation editor before saving there, or it writes the old tree back.
 *
 *   tsx src/imports/2026-11-29-odrill-mcm-brand-page/megamenu.ts --dry-run
 *   tsx src/imports/2026-11-29-odrill-mcm-brand-page/megamenu.ts
 */
import '../2026-05-11-service-cases-launch/load-env-stub'

import { db } from '../../index'

const MENU_SLUG = 'primary-megamenu'
const SECTION_LABEL = 'Oilfield Valves, Flow Iron & Pressure Control'
const COLUMN_LABEL = 'Oilfield Valves'
const PATH = '/interchangeable-valves'
const LABEL = 'Interchangeable Valves (DEMCO & OTECO Type)'

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const section = await db.navMenuItem.findFirst({
    where: { label: SECTION_LABEL, parentId: null, menu: { slug: MENU_SLUG } },
    select: { id: true },
  })
  if (!section) throw new Error(`section "${SECTION_LABEL}" not found`)
  const column = await db.navMenuItem.findFirst({
    where: { label: COLUMN_LABEL, parentId: section.id },
    select: { id: true, menuId: true },
  })
  if (!column) throw new Error(`column "${COLUMN_LABEL}" not found`)
  const already = await db.navMenuItem.findFirst({ where: { parentId: column.id, customUrl: PATH }, select: { id: true } })
  if (already) {
    console.log(`  = ${LABEL} already in the menu`)
    return
  }
  const max = await db.navMenuItem.aggregate({ where: { parentId: column.id }, _max: { position: true } })
  const position = (max._max.position ?? -1) + 1
  console.log(`  ${dryRun ? '[dry-run] would add' : '+'} ${LABEL} at position ${position}`)
  if (!dryRun) {
    await db.navMenuItem.create({
      data: { menuId: column.menuId, parentId: column.id, position, label: LABEL, linkType: 'custom_url', customUrl: PATH },
    })
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
