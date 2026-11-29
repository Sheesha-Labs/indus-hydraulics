import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import { seedGroups, seedSourcing, type SourcingSeed } from './testing/sourcing-seed'

/**
 * Action #10 on the local database (S12-T03): the seeded suppliers are found by their line cards, scored per group
 * (the UAE stockist asks AED, the Japanese maker JPY, the Chinese maker USD), written as draft recipients with a
 * verified contact; a blocked supplier and one without a verified contact are excluded with their reason and
 * refused when added by hand; a removed draft recipient leaves the list.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const TAG = `s12s${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('shortlists · local database', () => {
  let pick: typeof import('../assistant/actions/pick-suppliers').default
  let shortlist: typeof import('./shortlist')
  let seed: SourcingSeed
  let groups: Awaited<ReturnType<typeof seedGroups>>
  let ownerId = ''
  let blockedId = ''
  let noContactId = ''

  beforeAll(async () => {
    pick = (await import('../assistant/actions/pick-suppliers')).default
    shortlist = await import('./shortlist')
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    seed = await seedSourcing(opsDb, { tag: TAG, ref: `ENQ-2092-${String(Date.now()).slice(-6)}` })
    groups = await seedGroups(opsDb, seed)
    const bearings = seed.tradeIds[0]!
    blockedId = (
      await opsDb.company.create({
        data: {
          name: `Sample Blocked FZE ${TAG}`,
          isSupplier: true,
          country: 'AE',
          supplierProfile: { create: { tier: 'blocked', type: 'stockist' } },
          contacts: { create: { email: `x@blocked-${TAG}.example`, sourceKind: 'manual' } },
          lineCards: { create: { tradeId: bearings } },
        },
        select: { id: true },
      })
    ).id
    noContactId = (
      await opsDb.company.create({
        data: {
          name: `Sample Listing Co ${TAG}`,
          isSupplier: true,
          country: 'AE',
          supplierProfile: { create: { tier: 'contact_only', type: 'trader' } },
          contacts: { create: { email: `x@listing-${TAG}.example`, sourceKind: 'directory_only' } },
          lineCards: { create: { tradeId: bearings } },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await opsDb.$disconnect()
  })

  it('proposes per group with reasons and currencies; excludes blocked and contactless suppliers', async () => {
    const request = {
      actionKey: 'pick_suppliers',
      subjectType: 'enquiry' as const,
      subjectId: seed.enquiryId,
      enquiryId: seed.enquiryId,
      trigger: 'test',
      origin: 'live' as const,
      sourceVersion: TAG,
    }
    const gathered = (await pick.gather({ request })).input
    // Earlier local runs left suppliers on the same trades: score only this run's.
    const input = {
      ...gathered,
      candidates: gathered.candidates.filter((c) => c.name.endsWith(TAG)),
    }
    const out = await pick.propose(input, { call: vi.fn() } as never)
    if (!out.ok) throw new Error('expected ok')
    const bearings = out.out.groups.find((g) => g.name === 'Bearings')!
    const mine = (n: string) => n.endsWith(TAG)
    expect(
      bearings.shortlist.picked
        .filter((p) => mine(p.name))
        .map((p) => [p.name.replace(` ${TAG}`, ''), p.currency.code])
    ).toEqual([
      ['Example Bearing Co', 'AED'],
      ['Sample Seiki Co.', 'USD'],
      ['Example Hengtai Bearing Co.', 'USD'],
    ])
    expect(
      bearings.shortlist.excluded
        .filter((x) => mine(x.name))
        .map((x) => [x.name.replace(` ${TAG}`, ''), x.reason])
    ).toEqual([
      ['Sample Blocked FZE', 'Blocked: not asked.'],
      ['Sample Listing Co', 'No verified contact. Add one on the supplier page first.'],
    ])
    expect(out.out.groups.find((g) => g.name === 'Tong spares · proprietary')!.coverage).toBe(
      'uncovered'
    )
    const v = await pick.verify(out.out, input)
    expect(v.checks.find((c) => c.label === 'Every group has a known supplier')?.status).toBe(
      'warn'
    )

    // The effect writes draft recipients with a verified contact, currency and reason.
    const actionId = randomUUID()
    await opsDb.$transaction((tx) =>
      shortlist.writeShortlist(tx, {
        enquiryId: seed.enquiryId,
        groupId: bearings.groupId,
        rfqId: bearings.rfqId,
        actionId,
        picks: bearings.writes.filter((w) => seed.supplierIds.includes(w.supplierId)),
      })
    )
    const rows = await opsDb.supplierRfqRecipient.findMany({
      where: { rfqId: bearings.rfqId },
      select: {
        status: true,
        askCurrency: true,
        askPort: true,
        currencyAskedReason: true,
        contactId: true,
        firstContact: true,
      },
    })
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.status === 'draft' && r.contactId && r.firstContact)).toBe(true)
    expect(rows.find((r) => r.askCurrency === 'AED')).toMatchObject({
      askPort: false,
      currencyAskedReason: 'UAE supplier: AED, no port',
    })
    // Undo removes them while they are drafts.
    await opsDb.$transaction((tx) => shortlist.undoShortlist(tx, actionId))
    expect(await opsDb.supplierRfqRecipient.count({ where: { rfqId: bearings.rfqId } })).toBe(0)
  })

  it('a person cannot add a blocked or contactless supplier; add and remove work otherwise', async () => {
    const rfqId = groups.find((g) => g.name === 'Bearings')!.rfqId
    await expect(
      shortlist.addRecipient({ rfqId, supplierId: blockedId, user: { id: ownerId } })
    ).rejects.toThrow(/Blocked/)
    await expect(
      shortlist.addRecipient({ rfqId, supplierId: noContactId, user: { id: ownerId } })
    ).rejects.toThrow(/No verified contact/)
    const { recipientId } = await shortlist.addRecipient({
      rfqId,
      supplierId: seed.supplierIds[0]!,
      user: { id: ownerId },
    })
    await expect(
      shortlist.addRecipient({ rfqId, supplierId: seed.supplierIds[0]!, user: { id: ownerId } })
    ).rejects.toThrow(/already on this RFQ/)
    await shortlist.removeRecipient({ recipientId, user: { id: ownerId } })
    const r = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: recipientId },
      select: { removedAt: true },
    })
    expect(r.removedAt).not.toBeNull()
    // Added back after removal: the same row returns.
    expect(
      (
        await shortlist.addRecipient({
          rfqId,
          supplierId: seed.supplierIds[0]!,
          user: { id: ownerId },
        })
      ).recipientId
    ).toBe(recipientId)
  })
})
