import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { formatRfqRef, parseRfqRef } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { GmailApi } from '../gmail/client'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Trade groups and IH-RFQ refs on the local database (S12-T02): one ref per group; a ref already in Sent mail is
 * skipped and recorded void; two reservations at once never collide; an emptied or merged-away group gives its
 * ref back, the larger group keeps its own; nothing sent can be given back.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const TAG = `s12g${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('trade groups and refs · local database', () => {
  let groups: typeof import('./groups')
  let refs: typeof import('./refs')
  let ownerId = ''
  let tradeA = ''
  let tradeB = ''
  let supplierId = ''
  const enquiries: string[] = []

  async function enquiry(lines = 4) {
    const e = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2098-${String(Date.now()).slice(-6)}${enquiries.length}`,
        title: `Valves ${TAG}`,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'sourcing',
        lines: {
          create: Array.from({ length: lines }, (_, i) => ({
            no: i + 1,
            description: `Ball valve ${i + 1}`,
            qty: 2,
          })),
        },
      },
      select: { id: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
    })
    enquiries.push(e.id)
    return { id: e.id, lineIds: e.lines.map((l) => l.id) }
  }

  beforeAll(async () => {
    groups = await import('./groups')
    refs = await import('./refs')
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    const seq = await opsDb.numberSequence.findUniqueOrThrow({ where: { key: 'supplier_rfq' } })
    if (!seq.seededAt)
      await opsDb.$executeRaw`SELECT ops.seed_number_sequence('supplier_rfq', 1::bigint, '{"source":"test"}'::jsonb, ${refs.rfqScope()}, ${ownerId}::uuid)`
    const t = await opsDb.trade.findMany({
      take: 2,
      orderBy: { position: 'asc' },
      select: { id: true },
    })
    tradeA = t[0]!.id
    tradeB = t[1]!.id
    supplierId = (
      await opsDb.company.create({
        data: { name: `Example Bearing Co ${TAG}`, isSupplier: true },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    // Enquiries and their history stay (activity_event is append-only and references them), as in the other
    // local-database tests; each run uses fresh refs and a unique tag.
    await opsDb.$disconnect()
  })

  const apply = (enquiryId: string, lineIds: string[]) =>
    opsDb.$transaction((tx) =>
      groups.applyGrouping(tx, {
        enquiryId,
        actor: { kind: 'user', id: ownerId },
        groups: [
          {
            key: 'a',
            name: 'Bearings',
            tradeId: tradeA,
            lineIds: lineIds.slice(0, 3),
            reasons: [],
          },
          {
            key: 'b',
            name: 'Limit switches',
            tradeId: tradeB,
            lineIds: lineIds.slice(3),
            reasons: [],
          },
        ],
      })
    )

  it('creates one group per trade with its own ref and puts every line in one', async () => {
    const e = await enquiry()
    const out = await apply(e.id, e.lineIds)
    expect(out.groups.map((g) => [g.name, g.lines])).toEqual([
      ['Bearings', 3],
      ['Limit switches', 1],
    ])
    const [a, b] = out.groups.map((g) => g.ref!)
    expect(a).not.toBe(b)
    expect(parseRfqRef(a!)).not.toBeNull()
    const lines = await opsDb.enquiryLine.findMany({
      where: { enquiryId: e.id },
      select: { tradeGroupId: true },
    })
    expect(lines.every((l) => l.tradeGroupId)).toBe(true)
    await expect(apply(e.id, e.lineIds)).rejects.toThrow(/already grouped/)
  })

  it('skips a ref already seen in Sent mail and records it void', async () => {
    const next = (
      await opsDb.$queryRaw<
        Array<{ n: string | null }>
      >`SELECT ops.peek_number('supplier_rfq', ${refs.rfqScope()}) AS n`
    )[0]!.n!
    const p = parseRfqRef(next)!
    const pre = await refs.precheckSentRefs(1, {
      gmail: () =>
        ({
          messages: {
            list: async ({ q }: { q: string }) => ({
              messages: q.includes(next) ? [{ id: 'sent-1' }] : [],
            }),
          },
        }) as unknown as GmailApi,
    })
    expect(pre.seen).toEqual([next])
    const e = await enquiry(1)
    const out = await opsDb.$transaction((tx) =>
      groups.applyGrouping(tx, {
        enquiryId: e.id,
        actor: { kind: 'user', id: ownerId },
        groups: [{ key: 'a', name: 'Bearings', tradeId: tradeA, lineIds: e.lineIds, reasons: [] }],
      })
    )
    expect(out.groups[0]!.ref).not.toBe(next)
    expect(out.groups[0]!.ref).toBe(formatRfqRef(p.yymm, p.n + 1))
    const skipped = await opsDb.issuedNumber.findFirstOrThrow({
      where: { sequenceKey: 'supplier_rfq', formatted: next },
      select: { status: true },
    })
    expect(skipped.status).toBe('void')
  })

  it('two reservations at once never collide', async () => {
    const e = await enquiry(2)
    const [g1, g2] = await Promise.all(
      ['x', 'y'].map((n) =>
        opsDb.tradeGroup.create({ data: { enquiryId: e.id, name: `G ${n}` }, select: { id: true } })
      )
    )
    const got = await Promise.all(
      [g1!, g2!].map((g) =>
        opsDb.$transaction((tx) => refs.reserveRfqRef(tx, { enquiryId: e.id, tradeGroupId: g.id }))
      )
    )
    expect(new Set(got.map((r) => r.ref)).size).toBe(2)
  })

  it('an emptied group is removed and its ref released; the next reservation reuses it', async () => {
    const e = await enquiry()
    const out = await apply(e.id, e.lineIds)
    const [a, b] = out.groups
    const moved = await groups.moveLineToGroup({
      enquiryId: e.id,
      lineId: e.lineIds[3]!,
      fromGroupId: b!.id,
      toGroupId: a!.id,
      user: { id: ownerId },
    })
    expect(moved).toEqual({ moved: true, releasedRef: b!.ref })
    expect(await opsDb.tradeGroup.count({ where: { id: b!.id } })).toBe(0)
    const n = await opsDb.issuedNumber.findFirstOrThrow({
      where: { sequenceKey: 'supplier_rfq', formatted: b!.ref! },
      select: { status: true },
    })
    expect(n.status).toBe('released')
    // The lowest released number is used again, and the released RFQ row makes way for it.
    const e2 = await enquiry(1)
    const again = await opsDb.$transaction((tx) =>
      groups.applyGrouping(tx, {
        enquiryId: e2.id,
        actor: { kind: 'user', id: ownerId },
        groups: [{ key: 'a', name: 'Bearings', tradeId: tradeA, lineIds: e2.lineIds, reasons: [] }],
      })
    )
    expect(again.groups[0]!.ref).toBe(b!.ref)
  })

  it('a merge keeps the larger group and its ref; split takes a new ref', async () => {
    const e = await enquiry()
    const out = await apply(e.id, e.lineIds)
    const [a, b] = out.groups
    const merged = await groups.mergeTradeGroups({
      enquiryId: e.id,
      groupIds: [b!.id, a!.id],
      user: { id: ownerId },
    })
    expect(merged).toMatchObject({ keptId: a!.id, keptRef: a!.ref, releasedRef: b!.ref })
    const split = await groups.splitTradeGroup({
      enquiryId: e.id,
      groupId: a!.id,
      lineIds: [e.lineIds[0]!],
      user: { id: ownerId },
    })
    expect(split.ref).not.toBeNull()
    expect(split.ref).not.toBe(a!.ref)
  })

  it('a sent RFQ is fixed: no release, no edits', async () => {
    const e = await enquiry()
    const out = await apply(e.id, e.lineIds)
    const rfq = await opsDb.supplierRfq.findFirstOrThrow({
      where: { ref: out.groups[0]!.ref! },
      select: { id: true },
    })
    await opsDb.supplierRfqRecipient.create({
      data: { rfqId: rfq.id, supplierId, status: 'sent', sentAt: new Date() },
    })
    await expect(
      opsDb.$transaction((tx) => refs.releaseRfqRef(tx, rfq.id, 'test'))
    ).rejects.toThrow(/already been sent/)
    await expect(
      groups.moveLineToGroup({
        enquiryId: e.id,
        lineId: e.lineIds[0]!,
        fromGroupId: out.groups[0]!.id,
        toGroupId: out.groups[1]!.id,
        user: { id: ownerId },
      })
    ).rejects.toThrow(/already been sent/)
    expect(await groups.releaseUnusedRefs(e.id, 'enquiry ended')).toEqual([out.groups[1]!.ref])
  })
})
