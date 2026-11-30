import type { opsDb as OpsDb } from '@indus/ops-db'
import { seedGroups, seedSourcing, type SourcingSeed } from './sourcing-seed'

/**
 * S13 e2e and parity data (boards 122–126): the S12 rig-spares enquiry on trades of its own, with known suppliers
 * so that two groups are uncovered (ESP penetrators, tong spares), two thin (limit switches, screens) and one
 * covered (bearings), as on board 122. Neutral names only; every name carries the tag.
 */
export interface ResearchSeed extends SourcingSeed {
  groups: Awaited<ReturnType<typeof seedGroups>>
}

const KNOWN: ReadonlyArray<{
  name: string
  trade: number
  city: string
  type: 'stockist' | 'distributor' | 'manufacturer'
}> = [
  { name: 'Sample Bearings LLC', trade: 0, city: 'Deira', type: 'stockist' },
  { name: 'Sample Seiki Co.', trade: 0, city: 'Osaka', type: 'distributor' },
  { name: 'Sample Electricals LLC', trade: 1, city: 'Deira', type: 'stockist' },
  { name: 'Sample Screen Co.', trade: 4, city: 'Shenzhen', type: 'manufacturer' },
]

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export async function seedCoverage(
  db: typeof OpsDb,
  opts: { tag: string; ref: string }
): Promise<ResearchSeed> {
  const seed = await seedSourcing(db, { ...opts, suppliers: false, isolateTrades: true })
  const groups = await seedGroups(db, seed)
  const supplierIds: string[] = []
  for (const k of KNOWN) {
    const c = await db.company.create({
      data: {
        name: `${k.name} ${opts.tag}`,
        isSupplier: true,
        country: k.city === 'Osaka' ? 'JP' : k.city === 'Shenzhen' ? 'CN' : 'AE',
        city: k.city,
        domains: [`${slug(k.name)}-${opts.tag}.example`],
        supplierProfile: { create: { type: k.type, tier: 'approved' } },
        contacts: {
          create: {
            name: 'Sales Desk',
            email: `sales@${slug(k.name)}-${opts.tag}.example`,
            sourceKind: 'verified_on_page',
            verifiedAt: new Date(),
          },
        },
        lineCards: { create: { tradeId: seed.tradeIds[k.trade]!, verifiedAt: new Date() } },
      },
      select: { id: true },
    })
    supplierIds.push(c.id)
  }
  return { ...seed, supplierIds, groups }
}
