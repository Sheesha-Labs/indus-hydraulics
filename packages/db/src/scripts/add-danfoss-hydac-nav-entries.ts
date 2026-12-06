/**
 * Megamenu entries for the four shelves the Danfoss (incl. Vickers, Char-Lynn, Eaton) and HYDAC
 * range opened (2026-12-06): mobile sectional and monoblock valves and steering units under
 * Valves & Manifolds, and mobile controllers and temperature, level and flow sensors under
 * Instrumentation & Controls. Each joins the column its parent already has under
 * "Hydraulic Components & Power Units".
 *
 * Idempotent: an entry already pointing at the category is left alone, and a category that
 * does not exist (or is unpublished) is skipped with a note.
 *
 * Usage:
 *   bun run --filter @indus/db exec tsx src/scripts/add-danfoss-hydac-nav-entries.ts [--dry-run]
 */
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const MENU_SLUG = 'primary-megamenu'
const TOP_LABEL = 'Hydraulic Components & Power Units'

/** Column label (under TOP_LABEL) -> the entries it gains, in order. */
const ENTRIES: ReadonlyArray<{ column: string; slug: string; label: string }> = [
  {
    column: 'Valves & Manifolds',
    slug: 'mobile-directional-valves',
    label: 'Mobile Sectional & Monoblock Valves',
  },
  {
    column: 'Valves & Manifolds',
    slug: 'steering-units',
    label: 'Steering Units & Priority Valves',
  },
  {
    column: 'Accessories & Instrumentation',
    slug: 'mobile-machine-controllers',
    label: 'Mobile Controllers & Displays',
  },
  {
    column: 'Accessories & Instrumentation',
    slug: 'temperature-level-flow-sensors',
    label: 'Temperature, Level & Flow Sensors',
  },
]

async function main() {
  const dryRun = process.argv.slice(2).includes('--dry-run')

  const top = await db.navMenuItem.findFirst({
    where: { label: TOP_LABEL, parentId: null, menu: { slug: MENU_SLUG } },
    select: { id: true, menuId: true },
  })
  if (!top) throw new Error(`nav item "${TOP_LABEL}" not found in ${MENU_SLUG}`)

  let added = 0
  for (const e of ENTRIES) {
    const column = await db.navMenuItem.findFirst({
      where: { parentId: top.id, label: e.column },
      select: { id: true },
    })
    if (!column) {
      console.log(`  ! column "${e.column}" not found — ${e.label} skipped`)
      continue
    }
    const category = await db.category.findUnique({
      where: { slug: e.slug },
      select: { id: true, isPublished: true },
    })
    if (!category || !category.isPublished) {
      console.log(
        `  ! category ${e.slug} ${category ? 'is unpublished' : 'does not exist'} — skipped`
      )
      continue
    }
    const already = await db.navMenuItem.findFirst({
      where: { parentId: column.id, categoryId: category.id },
      select: { id: true },
    })
    if (already) {
      console.log(`  = ${e.column} › ${e.label} already in the menu`)
      continue
    }
    const max = await db.navMenuItem.aggregate({
      where: { parentId: column.id },
      _max: { position: true },
    })
    const position = (max._max.position ?? -1) + 1
    if (dryRun) {
      console.log(`  + [dry-run] ${e.column} › ${e.label} at ${position}`)
    } else {
      await db.navMenuItem.create({
        data: {
          menuId: top.menuId,
          parentId: column.id,
          label: e.label,
          linkType: 'category',
          categoryId: category.id,
          position,
        },
      })
      console.log(`  + ${e.column} › ${e.label} at ${position}`)
    }
    added++
  }
  console.log(`\n${added} entr${added === 1 ? 'y' : 'ies'} ${dryRun ? 'to add' : 'added'}`)
  await db.$disconnect()
}

main().catch(async (err) => {
  console.error(err)
  await db.$disconnect()
  process.exit(1)
})
