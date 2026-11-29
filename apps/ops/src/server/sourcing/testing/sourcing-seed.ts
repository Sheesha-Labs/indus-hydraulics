import type { opsDb as OpsDb } from '@indus/ops-db'

/**
 * S12 e2e and parity data (boards 134–137, 63, 105): an enquiry in sourcing with eleven lines across five trades,
 * each line linked to a part of its trade, and known suppliers with verified contacts and line cards. Neutral
 * names only (CLAUDE.md §12): "Example …", "Sample …". Every name carries the tag so runs never collide.
 */
export const S12_TRADES = [
  'Bearings',
  'Limit switches',
  'ESP penetrators',
  'Tong spares · proprietary',
  'Shale-shaker screens',
] as const

const LINES: ReadonlyArray<{
  no: number
  trade: number
  part: string
  description: string
  qty: number
}> = [
  { no: 1, trade: 0, part: '6316-C3', description: '6316-C3 deep groove ball', qty: 40 },
  { no: 2, trade: 0, part: '22220-E1-K', description: '22220-E1-K spherical roller', qty: 12 },
  { no: 3, trade: 0, part: '32222', description: '32222 taper roller', qty: 24 },
  { no: 4, trade: 1, part: 'XCKJ110541', description: 'Limit switch XCKJ110541', qty: 6 },
  { no: 5, trade: 1, part: 'ZCKD21', description: 'Roller lever ZCKD21', qty: 6 },
  { no: 6, trade: 2, part: 'WHP-5K-4AWG', description: 'WHP-5K-4AWG penetrator set', qty: 4 },
  { no: 7, trade: 2, part: 'PT-5KV-4', description: 'Lower pigtail 5 kV #4', qty: 4 },
  { no: 8, trade: 3, part: 'JD-1358', description: 'Jaw die set 13-5/8″ tong', qty: 2 },
  { no: 9, trade: 3, part: 'BSK-01', description: 'Backup spring kit', qty: 2 },
  { no: 10, trade: 4, part: 'API140-4P', description: 'API 140 screen, 4-panel set', qty: 6 },
  { no: 11, trade: 0, part: 'SNL520', description: 'SNL 520 housing', qty: 8 },
]

const SUPPLIERS: ReadonlyArray<{
  name: string
  trade: number
  country: string
  type: 'distributor' | 'manufacturer' | 'stockist'
  tier: 'approved' | 'trial' | 'contact_only'
  brand?: string
}> = [
  {
    name: 'Example Bearing Co',
    trade: 0,
    country: 'AE',
    type: 'distributor',
    tier: 'approved',
    brand: 'SKF',
  },
  { name: 'Sample Seiki Co.', trade: 0, country: 'JP', type: 'manufacturer', tier: 'approved' },
  {
    name: 'Example Hengtai Bearing Co.',
    trade: 0,
    country: 'CN',
    type: 'manufacturer',
    tier: 'trial',
  },
  { name: 'Sample Electricals LLC', trade: 1, country: 'AE', type: 'stockist', tier: 'approved' },
  {
    name: 'Example Automation Spares',
    trade: 1,
    country: 'AE',
    type: 'distributor',
    tier: 'approved',
  },
  {
    name: 'Sample Downhole Supplies FZE',
    trade: 2,
    country: 'AE',
    type: 'distributor',
    tier: 'approved',
  },
  { name: 'Example Rig Supply Co.', trade: 2, country: 'SA', type: 'stockist', tier: 'trial' },
  { name: 'Sample Screen Co.', trade: 4, country: 'CN', type: 'manufacturer', tier: 'approved' },
]

export interface SourcingSeed {
  enquiryId: string
  ref: string
  clientId: string
  tradeIds: string[]
  lineIds: string[]
  supplierIds: string[]
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export async function seedSourcing(
  db: typeof OpsDb,
  opts: { tag: string; ref: string; stage?: 'sourcing' | 'qualifying'; suppliers?: boolean }
): Promise<SourcingSeed> {
  const tradeIds: string[] = []
  for (const [i, name] of S12_TRADES.entries()) {
    const t = await db.trade.upsert({
      where: { name },
      update: { archivedAt: null },
      create: { name, slug: `s12-${slug(name)}`, position: 900 + i },
      select: { id: true },
    })
    tradeIds.push(t.id)
  }
  const client = await db.company.create({
    data: {
      name: `Sample Client LLC ${opts.tag}`,
      isClient: true,
      country: 'AE',
      domains: [`client-${opts.tag}.example`],
      contacts: {
        create: {
          name: 'Jordan Example',
          email: `buyer@client-${opts.tag}.example`,
          sourceKind: 'manual',
        },
      },
    },
    select: { id: true },
  })
  const parts: string[] = []
  for (const l of LINES) {
    const p = await db.part.create({
      data: {
        partNo: l.part,
        partNoNorm: `${l.part.toUpperCase().replace(/[^A-Z0-9]/g, '')}${opts.tag.toUpperCase()}`,
        brand: `S12 ${opts.tag}`,
        description: l.description,
        tradeId: tradeIds[l.trade]!,
      },
      select: { id: true },
    })
    parts.push(p.id)
  }
  const e = await db.enquiry.create({
    data: {
      ref: opts.ref,
      title: 'Rig spares — penetrators, tong parts, switches & screens',
      clientId: client.id,
      clientRef: `SC/RIG7/${opts.tag}`,
      receivedVia: 'email',
      receivedAt: new Date(Date.now() - 2 * 86_400_000),
      deadline: new Date(Date.now() + 8 * 86_400_000),
      deliveryPoint: 'Dubai, UAE',
      stage: opts.stage ?? 'sourcing',
      lines: {
        create: LINES.map((l, i) => ({
          no: l.no,
          description: l.description,
          qty: l.qty,
          partId: parts[i]!,
          status: 'open' as const,
        })),
      },
    },
    select: { id: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
  })
  const supplierIds: string[] = []
  if (opts.suppliers !== false)
    for (const s of SUPPLIERS) {
      const c = await db.company.create({
        data: {
          name: `${s.name} ${opts.tag}`,
          isSupplier: true,
          country: s.country,
          domains: [`${slug(s.name)}-${opts.tag}.example`],
          supplierProfile: { create: { type: s.type, tier: s.tier } },
          contacts: {
            create: {
              name: 'Sales Desk',
              email: `sales@${slug(s.name)}-${opts.tag}.example`,
              sourceKind: 'verified_on_page',
              verifiedAt: new Date(),
            },
          },
          lineCards: {
            create: { tradeId: tradeIds[s.trade]!, brand: s.brand ?? null, verifiedAt: new Date() },
          },
        },
        select: { id: true },
      })
      supplierIds.push(c.id)
    }
  return {
    enquiryId: e.id,
    ref: opts.ref,
    clientId: client.id,
    tradeIds,
    lineIds: e.lines.map((l) => l.id),
    supplierIds,
  }
}

/** The month scope of IH-RFQ refs in Dubai ("2611"). */
export function rfqScopeNow(now = new Date()): string {
  const d = new Date(now.getTime() + 4 * 3_600_000)
  return `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Seed the IH-RFQ series locally when it is not set up (tests only; production is the Owner's step). */
export async function ensureRfqSeries(db: typeof OpsDb): Promise<void> {
  const seq = await db.numberSequence.findUnique({
    where: { key: 'supplier_rfq' },
    select: { seededAt: true },
  })
  if (seq?.seededAt) return
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  await db.$executeRaw`SELECT ops.seed_number_sequence('supplier_rfq', 1::bigint, '{"source":"test"}'::jsonb, ${rfqScopeNow()}, ${owner.id}::uuid)`
}

/** Group the seed's lines by trade with one reserved ref each, as action #9 would (board 134). */
export async function seedGroups(
  db: typeof OpsDb,
  seed: SourcingSeed
): Promise<Array<{ id: string; name: string; ref: string; rfqId: string }>> {
  await ensureRfqSeries(db)
  const lines = await db.enquiryLine.findMany({
    where: { enquiryId: seed.enquiryId },
    orderBy: { no: 'asc' },
    select: { id: true, part: { select: { tradeId: true } } },
  })
  const out: Array<{ id: string; name: string; ref: string; rfqId: string }> = []
  for (const [i, name] of S12_TRADES.entries()) {
    const ids = lines.filter((l) => l.part?.tradeId === seed.tradeIds[i]).map((l) => l.id)
    if (!ids.length) continue
    const g = await db.tradeGroup.create({
      data: { enquiryId: seed.enquiryId, name, tradeId: seed.tradeIds[i]!, position: i },
      select: { id: true },
    })
    await db.enquiryLine.updateMany({ where: { id: { in: ids } }, data: { tradeGroupId: g.id } })
    const rfqId = crypto.randomUUID()
    const ref = await db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ formatted: string }>>`
        SELECT formatted FROM ops.allocate_number('supplier_rfq', ${rfqScopeNow()}, 'supplier_rfq'::ops."RecordType", ${rfqId}::uuid)`
      await tx.supplierRfq.deleteMany({ where: { ref: row!.formatted, status: 'released' } })
      await tx.supplierRfq.create({
        data: {
          id: rfqId,
          ref: row!.formatted,
          enquiryId: seed.enquiryId,
          tradeGroupId: g.id,
          status: 'reserved',
        },
      })
      return row!.formatted
    })
    out.push({ id: g.id, name, ref, rfqId })
  }
  return out
}
