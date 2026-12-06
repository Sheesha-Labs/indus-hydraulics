/**
 * Brand records for the Danfoss Power Solutions range (2026-12-06).
 *
 * Danfoss bought Eaton's hydraulics business in 2021, so Vickers, Char-Lynn,
 * Hydrokraft, DuraForce and Eaton's cartridge-valve lines are Danfoss products
 * today. Vickers and Char-Lynn already have brand records and keep them. This
 * adds the two that are missing:
 *
 *   - `danfoss` for Danfoss-named lines (OMR, PVG, H1, OSP and so on).
 *   - `eaton` for lines still sold and searched under the Eaton name
 *     (DuraForce, Eaton Integrated cartridges, Dowmax, JMV/JMF, flow dividers).
 *     Each of those pages says the line is now part of Danfoss.
 *
 * `eaton` is distinct from `eaton-aeroquip` and `eaton-winner` (fittings).
 * Neither record claims authorised-distributor status.
 *
 * Idempotent: an existing brand with the slug is left alone.
 *
 * Usage:
 *   bun run --filter @indus/db exec tsx src/scripts/add-danfoss-eaton-brands.ts [--dry-run]
 */
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const BRANDS = [
  {
    slug: 'danfoss',
    name: 'Danfoss',
    country: 'Denmark',
    description:
      'Danfoss Power Solutions makes mobile and industrial hydraulics: orbital motors, piston and gear pumps, PVG proportional valves, steering units and PLUS+1 controls. Since 2021 it also owns the former Eaton hydraulics lines, including Vickers and Char-Lynn.',
    seoTitle: 'Danfoss Hydraulics: Motors, Pumps, Valves & Steering',
    seoDescription:
      'Danfoss orbital motors, piston and gear pumps, PVG valves, steering units and PLUS+1 controls, with technical data for every size. Supplied from the UAE.',
    focusKeyword: 'danfoss hydraulics',
  },
  {
    slug: 'eaton',
    name: 'Eaton',
    country: 'United States',
    description:
      "Eaton hydraulics lines such as DuraForce piston pumps and motors, Integrated Hydraulics cartridge valves, Dowmax motors and flow dividers. Eaton's hydraulics business has been part of Danfoss since 2021; the products keep their Eaton names and part numbers.",
    seoTitle: 'Eaton Hydraulics: DuraForce, Cartridge Valves & Motors',
    seoDescription:
      'Eaton DuraForce pumps and motors, Integrated Hydraulics cartridge valves, Dowmax and drive motors, with technical data by size. Supplied from the UAE.',
    focusKeyword: 'eaton hydraulics',
  },
]

async function main() {
  const dryRun = process.argv.slice(2).includes('--dry-run')
  for (const b of BRANDS) {
    const existing = await db.brand.findUnique({ where: { slug: b.slug }, select: { id: true } })
    if (existing) {
      console.log(`  = ${b.slug} already exists`)
      continue
    }
    if (dryRun) {
      console.log(`  + [dry-run] ${b.slug}`)
      continue
    }
    await db.brand.create({ data: { ...b, isPublished: true, isAuthorizedDistributor: false } })
    console.log(`  + ${b.slug}`)
  }
  await db.$disconnect()
}

main().catch(async (err) => {
  console.error(err)
  await db.$disconnect()
  process.exit(1)
})
