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

type Status =
  | 'found'
  | 'verifying'
  | 'verified'
  | 'directory_only'
  | 'marketplace_only'
  | 'merged'
  | 'not_suitable'
  | 'added_to_rfq'

interface SeedCandidate {
  name: string
  country: string | null
  city: string | null
  status: Status
  group: 'esp' | 'tong' | 'limit'
  region: string
  priority?: 'a' | 'b' | 'c'
  type?: 'stockist' | 'manufacturer' | 'distributor' | 'trader' | 'marketplace'
  verdict?: string
  lists?: string
  ships?: string
  site?: string
  email?: { value: string; page: string; label: string; verified: boolean }
  phone?: { value: string; page: string | null; label: string; verified: boolean }
  flags?: { kind: string; evidenceUrl: string; quote?: string }[]
  unbranded?: boolean
  notSuitable?: string
}

/** Board 123/124: eleven candidates on the ESP group (and a few on others), every status the stream shows. */
function candidates(tag: string): SeedCandidate[] {
  const d = (s: string) => `${s}-${tag}.example`
  return [
    {
      name: 'Sample Downhole Supplies FZE',
      country: 'AE',
      city: 'Jebel Ali',
      status: 'verified',
      group: 'esp',
      region: 'uae',
      priority: 'a',
      type: 'stockist',
      verdict: 'Local stock of the exact spec; fastest and no freight.',
      lists: 'WHP-5K-4AWG listed · “in stock, 6 sets” on product page',
      ships: 'Local · same day',
      site: d('downhole'),
      email: {
        value: `sales@${d('downhole')}`,
        page: `https://${d('downhole')}/contact`,
        label: 'Contact page',
        verified: true,
      },
      phone: {
        value: '+971 4 880 2140',
        page: `https://${d('downhole')}/contact`,
        label: 'Contact page',
        verified: true,
      },
    },
    {
      name: 'Example Oilfield Trading LLC',
      country: 'AE',
      city: 'Abu Dhabi',
      status: 'verified',
      group: 'esp',
      region: 'uae',
      priority: 'b',
      type: 'trader',
      verdict: 'Local and quick, but no proof of the part.',
      lists: 'Lists “ESP penetrators all sizes”; no part numbers',
      ships: 'Local',
      site: d('oilfield'),
      email: {
        value: `info@${d('oilfield')}`,
        page: `https://${d('oilfield')}/`,
        label: 'Home page footer',
        verified: true,
      },
      phone: { value: '+971 2 555 7712', page: null, label: 'Directory', verified: false },
      flags: [
        {
          kind: 'oem_claim_unverified',
          evidenceUrl: `https://${d('oilfield')}/about`,
          quote: 'Authorised partner',
        },
      ],
    },
    {
      name: 'Sample Electricals Deira',
      country: 'AE',
      city: 'Deira',
      status: 'merged',
      group: 'esp',
      region: 'uae',
    },
    {
      name: 'Example Rig Supply Co.',
      country: 'SA',
      city: 'Dammam',
      status: 'verified',
      group: 'esp',
      region: 'gcc',
      priority: 'a',
      type: 'distributor',
      verdict: 'Authorised channel; confirmed on the OEM locator.',
      lists: 'Penetrator range page; on the OEM’s distributor locator',
      ships: 'Yes · by road 4 days',
      site: d('rigsupply'),
      email: {
        value: `rfq@${d('rigsupply')}`,
        page: `https://${d('rigsupply')}/rfq`,
        label: 'RFQ page',
        verified: true,
      },
      phone: {
        value: '+966 13 812 5530',
        page: `https://${d('rigsupply')}/contact`,
        label: 'Contact page',
        verified: true,
      },
    },
    {
      name: 'Sample Tong & Tools WLL',
      country: 'BH',
      city: null,
      status: 'directory_only',
      group: 'esp',
      region: 'gcc',
      priority: 'c',
      type: 'stockist',
      verdict: 'No contact on any page.',
      lists: 'Tong and handling tools',
      site: d('tongtools'),
      phone: { value: '+973 1700 0000', page: null, label: 'Directory', verified: false },
    },
    {
      name: 'Example Penetrator Systems Pvt Ltd',
      country: 'IN',
      city: 'Gujarat',
      status: 'verified',
      group: 'esp',
      region: 'india',
      priority: 'a',
      type: 'manufacturer',
      verdict: 'Makes the part; ISO 9001 certificate matches the domain.',
      lists: 'Own design 5 kV #4 AWG penetrator · close equivalent',
      ships: 'Yes · ships to Jebel Ali',
      site: d('penetrator'),
      email: {
        value: `export@${d('penetrator')}`,
        page: `https://${d('penetrator')}/export`,
        label: 'Export page',
        verified: true,
      },
      phone: {
        value: '+91 265 233 0418',
        page: `https://${d('penetrator')}/`,
        label: 'Footer',
        verified: true,
      },
    },
    {
      name: 'Sample Oiltools',
      country: 'IN',
      city: 'Pune',
      status: 'found',
      group: 'esp',
      region: 'india',
    },
    {
      name: 'Example Drilling Spares',
      country: 'IN',
      city: 'Chennai',
      status: 'found',
      group: 'esp',
      region: 'india',
    },
    {
      name: 'Sample Automation Spares',
      country: 'AE',
      city: 'Sharjah',
      status: 'verified',
      group: 'esp',
      region: 'uae',
      priority: 'b',
      type: 'stockist',
      verdict: 'Can quote the pigtails (part of line 7) only.',
      lists: 'Not penetrators · lists pigtail connectors',
      ships: 'Local',
      site: d('autospares'),
      email: {
        value: `parts@${d('autospares')}`,
        page: `https://${d('autospares')}/contact`,
        label: 'Contact page',
        verified: true,
      },
      phone: {
        value: '+971 6 543 0921',
        page: `https://${d('autospares')}/contact`,
        label: 'Contact page',
        verified: true,
      },
    },
    {
      name: 'Rig-Parts Direct (marketplace)',
      country: null,
      city: null,
      status: 'marketplace_only',
      group: 'esp',
      region: 'china',
      priority: 'c',
      type: 'marketplace',
      verdict: 'Marketplace store only.',
      lists: 'Penetrator sets, no maker named',
    },
    {
      name: 'Example Industrial Supply',
      country: 'AE',
      city: 'Ajman',
      status: 'not_suitable',
      group: 'esp',
      region: 'uae',
      notSuitable: 'no penetrators',
    },
    {
      name: 'Sample Petroleum Machinery',
      country: 'CN',
      city: 'Shandong',
      status: 'verified',
      group: 'esp',
      region: 'china',
      priority: 'c',
      type: 'manufacturer',
      unbranded: true,
      verdict: 'Cheap, but two warning signs.',
      lists: '“Wellhead penetrator 5 kV” · USD 380 seen on page',
      ships: 'Yes · sea 4 weeks',
      site: d('petromach'),
      email: {
        value: `sales@${d('petromach')}`,
        page: `https://${d('petromach')}/product`,
        label: 'Product page',
        verified: true,
      },
      flags: [
        {
          kind: 'certificate_mismatch',
          evidenceUrl: `https://${d('petromach')}/iso`,
          quote: 'issued to a different company',
        },
        {
          kind: 'copied_spec',
          evidenceUrl: `https://${d('petromach')}/spec.pdf`,
          quote: 'same drawing, logo removed',
        },
      ],
    },
    {
      name: 'Example Tong Parts',
      country: 'AE',
      city: 'Sharjah',
      status: 'verified',
      group: 'tong',
      region: 'uae',
      priority: 'b',
      type: 'stockist',
      verdict: 'Lists tong dies.',
      lists: 'Tong dies',
      site: d('tongparts'),
      email: {
        value: `sales@${d('tongparts')}`,
        page: `https://${d('tongparts')}/contact`,
        label: 'Contact page',
        verified: true,
      },
    },
  ]
}

export interface RunSeed {
  runId: string
  espGroupId: string
  candidateIds: Record<string, string>
}

/**
 * A research run part-way through (board 123) on the coverage seed: ESP penetrators at India, tong spares after
 * UAE and GCC, limit switches done, screens queued; USD 1.84 of 5 spent; candidates in every status, with the
 * evidence, contacts and flags board 124 shows.
 */
export async function seedRun(
  db: typeof OpsDb,
  seed: ResearchSeed,
  opts: { tag: string; startedById: string; status?: 'running' | 'stopped' | 'budget_reached' }
): Promise<RunSeed> {
  const byName = (n: string) => seed.groups.find((g) => g.name === n)!.id
  const esp = byName('ESP penetrators')
  const tong = byName('Tong spares · proprietary')
  const limit = byName('Limit switches')
  const screens = byName('Shale-shaker screens')
  const regions = ['uae', 'gcc', 'india', 'oem_authorised', 'china']
  const status = opts.status ?? 'running'
  const run = await db.researchRun.create({
    data: {
      enquiryId: seed.enquiryId,
      status,
      briefs: [],
      regionsOrder: regions,
      currentRegion: status === 'running' ? 'india' : null,
      capUsd: '5',
      costUsd: '1.84',
      startedById: opts.startedById,
      startedAt: new Date(Date.now() - 12 * 60_000),
      groupIds: [esp, tong, limit, screens],
      ...(status === 'stopped'
        ? {
            stopRequestedAt: new Date(Date.now() - 5 * 60_000),
            endedAt: new Date(),
            resumeFromRegion: 'india',
            stoppedReason: 'Stopped by a person',
          }
        : status === 'budget_reached'
          ? { endedAt: new Date(), stoppedReason: 'Cap reached' }
          : {}),
    },
    select: { id: true },
  })
  const plan: Record<
    string,
    Record<string, { status: string; cost: string; found: number; text?: string }>
  > = {
    [esp]: {
      uae: {
        status: 'done',
        cost: '0.420000',
        found: 5,
        text: 'WHP-5K-4AWG wellhead penetrator stockist UAE',
      },
      gcc: { status: 'done', cost: '0.380000', found: 2 },
      india:
        status === 'running'
          ? {
              status: 'running',
              cost: '0.210000',
              found: 3,
              text: 'WHP-5K-4AWG 5 kV #4 AWG penetrator manufacturer India',
            }
          : status === 'stopped'
            ? { status: 'stopped', cost: '0.210000', found: 3 }
            : { status: 'done', cost: '0.210000', found: 3 },
      oem_authorised: {
        status: status === 'budget_reached' ? 'done' : 'queued',
        cost: '0',
        found: 0,
      },
      china: {
        status: status === 'budget_reached' ? 'budget_reached' : 'queued',
        cost: '0',
        found: 1,
      },
    },
    [tong]: {
      uae: { status: 'done', cost: '0.240000', found: 2 },
      gcc: { status: 'done', cost: '0.210000', found: 1 },
      india: {
        status: status === 'budget_reached' ? 'budget_reached' : 'queued',
        cost: '0',
        found: 0,
      },
      oem_authorised: {
        status: status === 'budget_reached' ? 'budget_reached' : 'queued',
        cost: '0',
        found: 0,
      },
      china: {
        status: status === 'budget_reached' ? 'budget_reached' : 'queued',
        cost: '0',
        found: 0,
      },
    },
    [limit]: Object.fromEntries(
      regions.map((r, i) => [
        r,
        { status: 'done', cost: i < 2 ? '0.190000' : '0', found: i < 2 ? 2 : 0 },
      ])
    ),
    [screens]: Object.fromEntries(
      regions.map((r) => [
        r,
        { status: status === 'budget_reached' ? 'budget_reached' : 'queued', cost: '0', found: 0 },
      ])
    ),
  }
  const sweepIds: Record<string, string> = {}
  for (const [groupId, byRegion] of Object.entries(plan))
    for (const region of regions) {
      const p = byRegion[region]!
      const s = await db.researchSweep.create({
        data: {
          runId: run.id,
          enquiryId: seed.enquiryId,
          tradeGroupId: groupId,
          region,
          status: p.status,
          subCapUsd: '0.5',
          costUsd: p.cost,
          turns: p.status === 'done' ? 3 : 0,
          candidatesFound: p.found,
          currentSearchText: p.text ?? null,
          queries: p.text ? [{ kind: 'search', text: p.text, turn: 1 }] : [],
          startedAt: p.status === 'queued' ? null : new Date(Date.now() - 10 * 60_000),
          endedAt: p.status === 'done' ? new Date(Date.now() - 5 * 60_000) : null,
        },
        select: { id: true },
      })
      sweepIds[`${groupId}:${region}`] = s.id
    }
  const known = seed.supplierIds[2]!
  const ids: Record<string, string> = {}
  const groupOf = { esp, tong, limit }
  for (const c of candidates(opts.tag)) {
    const groupId = groupOf[c.group]
    const contacts = [
      ...(c.email
        ? [
            {
              kind: 'email',
              value: c.email.value,
              verification: c.email.verified ? 'on_page' : 'directory_only',
              sourceUrl: c.email.page,
              fetchedAt: new Date(Date.now() - 8 * 60_000).toISOString(),
              label: c.email.label,
            },
          ]
        : []),
      ...(c.phone
        ? [
            {
              kind: 'phone',
              value: c.phone.value,
              verification: c.phone.verified ? 'on_page' : 'directory_only',
              sourceUrl: c.phone.page,
              fetchedAt: c.phone.verified ? new Date(Date.now() - 8 * 60_000).toISOString() : null,
              label: c.phone.label,
            },
          ]
        : []),
    ]
    const row = await db.researchCandidate.create({
      data: {
        runId: run.id,
        sweepId: sweepIds[`${groupId}:${c.region}`] ?? null,
        tradeGroupId: groupId,
        name: `${c.name} ${opts.tag}`,
        country: c.country,
        city: c.city,
        typeGuess: c.type ?? null,
        priority: c.priority ?? null,
        reason: c.verdict ?? null,
        listsText: c.lists ?? null,
        shipsToUae: c.ships ?? null,
        riskFlags: c.flags ?? [],
        contacts,
        sourceUrls: c.site ? [`https://${c.site}/`] : [],
        evidence: c.site
          ? [{ url: `https://${c.site}/`, quote: c.lists ?? c.name, verified: true }]
          : [],
        facts: { website: c.site ? `https://${c.site}` : null, unbranded: c.unbranded ?? false },
        region: c.region,
        status: c.status,
        notSuitableReason: c.notSuitable ?? null,
        ...(c.status === 'merged' ? { dedupeCompanyId: known, companyId: known } : {}),
      },
      select: { id: true },
    })
    ids[c.name] = row.id
  }
  return { runId: run.id, espGroupId: esp, candidateIds: ids }
}
