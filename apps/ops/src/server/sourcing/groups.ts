import 'server-only'
import {
  GroupingError,
  mergeGroups,
  moveLine,
  splitGroup,
  UNSORTED_NAME,
  type ProposedGroup,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import type { NumberTx } from '../numbering/allocate'
import { groupRfq, releaseRfqRef, reserveRfqRef, rfqSeriesSeeded, rfqWasSent } from './refs'

/**
 * Trade groups on an enquiry (S12-T02, board 134). Every edit is one transaction, re-reads the groups it touches,
 * records what moved (writeTracked) and keeps the one-ref-per-group rule:
 *
 *   applyGrouping   action #9's effect: create the groups, put each line in one, reserve one ref per group (when the
 *                   IH-RFQ series is set up; otherwise the groups wait without refs).
 *   move / split / merge / new group   the person's edits. A group whose RFQ was sent is fixed (changes go through
 *                   RFQ changes, S14). An emptied group is removed and its ref released.
 *   releaseUnusedRefs   every unsent RFQ of an enquiry, when it closes, and the 30-day sweep.
 */
export type Actor = { kind: 'user'; id: string } | { kind: 'assistant'; actionId: string }

const actorOf = (a: Actor) =>
  a.kind === 'user' ? { kind: 'user' as const, id: a.id } : { kind: 'assistant' as const }

async function asActor(tx: Prisma.TransactionClient, a: Actor) {
  await setActor(tx, actorOf(a))
}

interface LoadedGroup {
  id: string
  name: string
  tradeId: string | null
  position: number
  lineIds: string[]
  rfq: { id: string; ref: string; status: string; createdAt: Date } | null
  sent: boolean
}

async function loadGroups(tx: Prisma.TransactionClient, enquiryId: string): Promise<LoadedGroup[]> {
  const groups = await tx.tradeGroup.findMany({
    where: { enquiryId },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      name: true,
      tradeId: true,
      position: true,
      lines: { where: { cancelledAt: null }, orderBy: { no: 'asc' }, select: { id: true } },
    },
  })
  const out: LoadedGroup[] = []
  for (const g of groups) {
    const rfq = await groupRfq(tx, g.id)
    out.push({
      id: g.id,
      name: g.name,
      tradeId: g.tradeId,
      position: g.position,
      lineIds: g.lines.map((l) => l.id),
      rfq,
      sent: rfq ? await rfqWasSent(tx, rfq.id) : false,
    })
  }
  return out
}

function fixed(g: LoadedGroup): never {
  throw new SafeError(
    `${g.rfq?.ref ?? g.name} has already been sent; changes to it go through an RFQ change.`
  )
}

async function track(
  tx: Prisma.TransactionClient,
  a: Actor,
  enquiryId: string,
  subjectId: string,
  field: string,
  before: unknown,
  after: unknown
) {
  await writeTracked(
    tx,
    {
      actor: actorOf(a),
      actionId: a.kind === 'assistant' ? a.actionId : null,
      enquiryId,
      subjectType: 'trade_group',
      subjectId,
      changes: [{ field, before, after, kind: 'supplier' }],
    },
    async () => undefined
  )
}

/** Reserve a ref for a group when the series is set up. Returns the ref or null. */
async function reserveFor(
  tx: Prisma.TransactionClient,
  enquiryId: string,
  groupId: string,
  a: Actor,
  seeded: boolean
): Promise<string | null> {
  if (!seeded) return null
  const r = await reserveRfqRef(tx as NumberTx, {
    enquiryId,
    tradeGroupId: groupId,
    createdById: a.kind === 'user' ? a.id : null,
  })
  return r.ref
}

/** Remove an emptied group, releasing its ref (it was never sent: the caller checked). */
async function dropGroup(
  tx: Prisma.TransactionClient,
  g: LoadedGroup,
  reason: string,
  a: Actor,
  enquiryId: string
) {
  if (g.rfq) await releaseRfqRef(tx as NumberTx, g.rfq.id, reason)
  await tx.tradeGroup.delete({ where: { id: g.id } })
  await track(tx, a, enquiryId, g.id, 'trade_group', g.name, null)
}

// ── Action #9 effect ──────────────────────────────────────────────────────────────────────────────────

export async function applyGrouping(
  tx: Prisma.TransactionClient,
  input: { enquiryId: string; groups: ProposedGroup[]; actor: Actor }
): Promise<{ groups: Array<{ id: string; name: string; ref: string | null; lines: number }> }> {
  const existing = await tx.tradeGroup.count({ where: { enquiryId: input.enquiryId } })
  if (existing > 0)
    throw new SafeError('This enquiry is already grouped; regroup from the Suppliers tab.')
  const seeded = await rfqSeriesSeeded(tx)
  const out: Array<{ id: string; name: string; ref: string | null; lines: number }> = []
  let position = 0
  for (const g of input.groups) {
    if (!g.lineIds.length) continue
    const row = await tx.tradeGroup.create({
      data: { enquiryId: input.enquiryId, name: g.name, tradeId: g.tradeId, position: position++ },
      select: { id: true },
    })
    await writeTracked(
      tx,
      {
        actor: actorOf(input.actor),
        actionId: input.actor.kind === 'assistant' ? input.actor.actionId : null,
        enquiryId: input.enquiryId,
        subjectType: 'trade_group',
        subjectId: row.id,
        changes: [
          { field: 'trade_group', before: null, after: g.name, kind: 'supplier' },
          { field: 'lines', before: null, after: g.lineIds.length, kind: 'supplier' },
        ],
      },
      async (t) => {
        await t.enquiryLine.updateMany({
          where: { id: { in: g.lineIds }, enquiryId: input.enquiryId },
          data: { tradeGroupId: row.id },
        })
      }
    )
    // The Unsorted pile gets no ref until its lines find a trade.
    const ref =
      g.name === UNSORTED_NAME
        ? null
        : await reserveFor(tx, input.enquiryId, row.id, input.actor, seeded)
    out.push({ id: row.id, name: g.name, ref, lines: g.lineIds.length })
  }
  return { groups: out }
}

/** Undo of #9 while nothing was sent: release every ref, clear the lines, delete the groups. */
export async function undoGrouping(
  tx: Prisma.TransactionClient,
  enquiryId: string,
  actionId: string
) {
  const groups = await loadGroups(tx, enquiryId)
  if (groups.some((g) => g.sent))
    throw new SafeError('An RFQ of this enquiry was sent; undo is not possible.')
  for (const g of groups) {
    if (g.rfq) await releaseRfqRef(tx as NumberTx, g.rfq.id, 'grouping undone')
    await tx.enquiryLine.updateMany({ where: { tradeGroupId: g.id }, data: { tradeGroupId: null } })
    await tx.tradeGroup.delete({ where: { id: g.id } })
    await track(tx, { kind: 'assistant', actionId }, enquiryId, g.id, 'trade_group', g.name, null)
  }
}

// ── The person's edits ────────────────────────────────────────────────────────────────────────────────

export async function moveLineToGroup(input: {
  enquiryId: string
  lineId: string
  fromGroupId: string
  toGroupId: string
  user: { id: string }
}): Promise<{ moved: boolean; releasedRef: string | null }> {
  return opsDb.$transaction(async (tx) => {
    const a: Actor = { kind: 'user', id: input.user.id }
    await asActor(tx, a)
    const groups = await loadGroups(tx, input.enquiryId)
    const from = groups.find((g) => g.id === input.fromGroupId)
    const to = groups.find((g) => g.id === input.toGroupId)
    if (!from || !to || !from.lineIds.includes(input.lineId))
      throw new SafeError('The groups changed since you opened them; refresh and try again.')
    if (from.id === to.id) return { moved: false, releasedRef: null }
    if (from.sent) fixed(from)
    if (to.sent) fixed(to)
    let after
    try {
      after = moveLine(
        groups.map((g) => ({
          id: g.id,
          lineIds: g.lineIds,
          ref: g.rfq?.ref ?? null,
          refReservedAt: null,
        })),
        input.lineId,
        to.id
      )
    } catch (e) {
      throw new SafeError(e instanceof GroupingError ? e.message : 'That move is not possible.')
    }
    await tx.enquiryLine.update({ where: { id: input.lineId }, data: { tradeGroupId: to.id } })
    await track(tx, a, input.enquiryId, input.lineId, 'line.trade_group', from.name, to.name)
    // A group that gets its first line (Unsorted, a new group) gets a ref.
    if (!to.rfq && to.name !== UNSORTED_NAME)
      await reserveFor(tx, input.enquiryId, to.id, a, await rfqSeriesSeeded(tx))
    let releasedRef: string | null = null
    if ((after.find((g) => g.id === from.id)?.lineIds.length ?? 0) === 0) {
      releasedRef = from.rfq?.ref ?? null
      await dropGroup(tx, from, 'group emptied', a, input.enquiryId)
    }
    return { moved: true, releasedRef }
  }, TX_OPTIONS)
}

export async function splitTradeGroup(input: {
  enquiryId: string
  groupId: string
  lineIds: string[]
  name?: string | null
  user: { id: string }
}): Promise<{ groupId: string; ref: string | null }> {
  return opsDb.$transaction(async (tx) => {
    const a: Actor = { kind: 'user', id: input.user.id }
    await asActor(tx, a)
    const groups = await loadGroups(tx, input.enquiryId)
    const g = groups.find((x) => x.id === input.groupId)
    if (!g) throw new SafeError('That group is no longer here; refresh and try again.')
    if (g.sent) fixed(g)
    let leave: string[]
    try {
      leave = splitGroup(
        { id: g.id, lineIds: g.lineIds, ref: null, refReservedAt: null },
        input.lineIds
      ).leave
    } catch (e) {
      throw new SafeError(e instanceof GroupingError ? e.message : 'That split is not possible.')
    }
    const name = input.name?.trim() || `${g.name} (split)`
    const created = await tx.tradeGroup.create({
      data: {
        enquiryId: input.enquiryId,
        name,
        tradeId: g.tradeId,
        position: Math.max(...groups.map((x) => x.position)) + 1,
      },
      select: { id: true },
    })
    await tx.enquiryLine.updateMany({
      where: { id: { in: leave } },
      data: { tradeGroupId: created.id },
    })
    await track(tx, a, input.enquiryId, created.id, 'trade_group.split', g.name, name)
    const ref = await reserveFor(tx, input.enquiryId, created.id, a, await rfqSeriesSeeded(tx))
    return { groupId: created.id, ref }
  }, TX_OPTIONS)
}

export async function mergeTradeGroups(input: {
  enquiryId: string
  groupIds: [string, string]
  user: { id: string }
}): Promise<{ keptId: string; keptRef: string | null; releasedRef: string | null }> {
  return opsDb.$transaction(async (tx) => {
    const a: Actor = { kind: 'user', id: input.user.id }
    await asActor(tx, a)
    const groups = await loadGroups(tx, input.enquiryId)
    const [x, y] = input.groupIds.map((id) => groups.find((g) => g.id === id))
    if (!x || !y)
      throw new SafeError('The groups changed since you opened them; refresh and try again.')
    if (x.sent) fixed(x)
    if (y.sent) fixed(y)
    let merged
    try {
      merged = mergeGroups(
        { ...x, ref: x.rfq?.ref ?? null, refReservedAt: x.rfq?.createdAt.getTime() ?? null },
        { ...y, ref: y.rfq?.ref ?? null, refReservedAt: y.rfq?.createdAt.getTime() ?? null }
      )
    } catch (e) {
      throw new SafeError(e instanceof GroupingError ? e.message : 'That merge is not possible.')
    }
    const keep = groups.find((g) => g.id === merged.keep.id)!
    const absorb = groups.find((g) => g.id === merged.absorb.id)!
    await tx.enquiryLine.updateMany({
      where: { id: { in: absorb.lineIds } },
      data: { tradeGroupId: keep.id },
    })
    await track(tx, a, input.enquiryId, keep.id, 'trade_group.merge', absorb.name, keep.name)
    let keptRef = keep.rfq?.ref ?? null
    // The kept group had no ref (the Unsorted pile) but the absorbed one did: the larger group still needs one.
    if (!keptRef && absorb.rfq) {
      await dropGroup(tx, absorb, 'merged', a, input.enquiryId)
      keptRef = await reserveFor(tx, input.enquiryId, keep.id, a, await rfqSeriesSeeded(tx))
      return { keptId: keep.id, keptRef, releasedRef: absorb.rfq.ref }
    }
    const releasedRef = absorb.rfq?.ref ?? null
    await dropGroup(tx, absorb, 'merged', a, input.enquiryId)
    return { keptId: keep.id, keptRef, releasedRef }
  }, TX_OPTIONS)
}

/** "New group": the chosen lines (from any unsent groups) start a group of their own. */
export async function createTradeGroup(input: {
  enquiryId: string
  name: string
  lineIds: string[]
  user: { id: string }
}): Promise<{ groupId: string; ref: string | null; releasedRefs: string[] }> {
  if (!input.lineIds.length) throw new SafeError('Choose at least one line for the new group.')
  return opsDb.$transaction(async (tx) => {
    const a: Actor = { kind: 'user', id: input.user.id }
    await asActor(tx, a)
    const groups = await loadGroups(tx, input.enquiryId)
    const owners = groups.filter((g) => g.lineIds.some((id) => input.lineIds.includes(id)))
    const grouped = new Set(owners.flatMap((g) => g.lineIds))
    const ungrouped = await tx.enquiryLine.findMany({
      where: { id: { in: input.lineIds }, enquiryId: input.enquiryId, tradeGroupId: null },
      select: { id: true },
    })
    if (input.lineIds.some((id) => !grouped.has(id) && !ungrouped.some((u) => u.id === id)))
      throw new SafeError('A chosen line is not on this enquiry; refresh and try again.')
    for (const g of owners) if (g.sent) fixed(g)
    const created = await tx.tradeGroup.create({
      data: {
        enquiryId: input.enquiryId,
        name: input.name.trim() || 'New group',
        position: groups.length ? Math.max(...groups.map((g) => g.position)) + 1 : 0,
      },
      select: { id: true },
    })
    await tx.enquiryLine.updateMany({
      where: { id: { in: input.lineIds } },
      data: { tradeGroupId: created.id },
    })
    await track(tx, a, input.enquiryId, created.id, 'trade_group', null, input.name)
    const releasedRefs: string[] = []
    for (const g of owners) {
      if (g.lineIds.every((id) => input.lineIds.includes(id))) {
        if (g.rfq) releasedRefs.push(g.rfq.ref)
        await dropGroup(tx, g, 'group emptied', a, input.enquiryId)
      }
    }
    const ref = await reserveFor(tx, input.enquiryId, created.id, a, await rfqSeriesSeeded(tx))
    return { groupId: created.id, ref, releasedRefs }
  }, TX_OPTIONS)
}

/** Reserve refs for groups that have none (the series was set up after grouping). */
export async function reserveMissingRefs(
  enquiryId: string,
  user: { id: string }
): Promise<string[]> {
  return opsDb.$transaction(async (tx) => {
    const a: Actor = { kind: 'user', id: user.id }
    await asActor(tx, a)
    if (!(await rfqSeriesSeeded(tx)))
      throw new SafeError('Set up the IH-RFQ series in Settings › Numbering first.')
    const out: string[] = []
    for (const g of await loadGroups(tx, enquiryId)) {
      if (g.rfq || g.name === UNSORTED_NAME || !g.lineIds.length) continue
      const ref = await reserveFor(tx, enquiryId, g.id, a, true)
      if (ref) out.push(ref)
    }
    return out
  }, TX_OPTIONS)
}

/** Release every RFQ of the enquiry that has not been sent (enquiry closed, regretted, lost). */
export async function releaseUnusedRefs(enquiryId: string, reason: string): Promise<string[]> {
  const rfqs = await opsDb.supplierRfq.findMany({
    where: { enquiryId, status: { in: ['reserved', 'draft', 'awaiting_approval', 'scheduled'] } },
    select: { id: true },
  })
  const released: string[] = []
  for (const r of rfqs) {
    const out = await opsDb
      .$transaction(async (tx) => {
        await setActor(tx, { kind: 'system' })
        if (await rfqWasSent(tx, r.id)) return null
        return releaseRfqRef(tx as NumberTx, r.id, reason)
      }, TX_OPTIONS)
      .catch(() => null)
    if (out) released.push(out.ref)
  }
  return released
}

/**
 * The nightly sweep (ops.rfq.ref.sweep): RFQs reserved more than `days` ago with nothing sent, and every unsent RFQ
 * of an enquiry that has ended (lost, regretted, closed), are released with the reason, in pages of 100.
 */
export async function sweepUnusedRefs(
  now = new Date(),
  days = 30
): Promise<{ released: string[] }> {
  const cutoff = new Date(now.getTime() - days * 86_400_000)
  const rfqs = await opsDb.supplierRfq.findMany({
    where: {
      status: { in: ['reserved', 'draft'] },
      OR: [
        { createdAt: { lt: cutoff } },
        { enquiry: { stage: { in: ['lost', 'regretted', 'closed'] } } },
      ],
    },
    select: { id: true, createdAt: true },
    take: 100,
  })
  const released: string[] = []
  for (const r of rfqs) {
    const reason = r.createdAt < cutoff ? `unused for ${days} days` : 'enquiry ended'
    const out = await opsDb
      .$transaction(async (tx) => {
        await setActor(tx, { kind: 'system' })
        if (await rfqWasSent(tx, r.id)) return null
        return releaseRfqRef(tx as NumberTx, r.id, reason, now)
      }, TX_OPTIONS)
      .catch(() => null)
    if (out) released.push(out.ref)
  }
  return { released }
}
