import 'server-only'
import {
  latestReadyDate,
  poBuffer,
  poRisk,
  resolveReadyDateText,
  slipDays,
  SUPPLIER_PO_WORD,
  type PoRisk,
  type SupplierPoStatus,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'
import { changeSupplierPoStatus } from './supplier-pos'

/**
 * Production chasing (S25-T01, board 41). The latest ready date is the client's delivery date less the transit days
 * (the selected freight quote's, else the order's plan, else the mode's default); each PO's buffer and risk follow
 * from its current ready date. A person records what the supplier wrote (the date read in code, never guessed); a
 * slip over the ask threshold raises a decision for the Owner; unanswered chases become a call task for the Owner.
 *
 * (decision) The model reading of supplier replies is not in this sprint: the person pastes the sentence or picks the
 * date, and resolveReadyDateText reads it; a slip's decision is a task rather than an Assistant card.
 */
const ACTIVE: SupplierPoStatus[] = ['sent', 'acknowledged', 'in_production', 'ready']
const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)
const isoWeek = (d: Date) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const day = (t.getUTCDay() + 6) % 7
  t.setUTCDate(t.getUTCDate() - day + 3)
  const firstThu = new Date(Date.UTC(t.getUTCFullYear(), 0, 4))
  return `${t.getUTCFullYear()}-W${String(1 + Math.round(((t.getTime() - firstThu.getTime()) / 86_400_000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7)).padStart(2, '0')}`
}

export interface ChasingPo {
  id: string
  number: string | null
  supplier: string
  status: SupplierPoStatus
  statusWord: string
  lines: number
  value: string
  ackAt: string | null
  promised: string | null
  current: string | null
  buffer: number | null
  bufferAtPo: number | null
  slip: number
  risk: PoRisk
  lastReply: string | null
  unanswered: number
}

export interface ChasingView {
  orderId: string
  orderRef: string
  clientDate: string | null
  transitDays: number | null
  latestReady: string | null
  pos: ChasingPo[]
  log: Array<{
    poId: string
    at: string
    kind: string
    text: string | null
    readyDate: string | null
  }>
  today: string
}

async function transitFor(orderId: string): Promise<number | null> {
  const [o, q, [freight]] = await Promise.all([
    opsDb.order.findUniqueOrThrow({ where: { id: orderId }, select: { plannedFreightDays: true } }),
    opsDb.freightQuote.findFirst({
      where: { orderId, status: 'selected' },
      orderBy: { createdAt: 'desc' },
      select: { transitDays: true, mode: true },
    }),
    getSettings(['freight'] as const),
  ])
  if (q?.transitDays != null) return q.transitDays
  if (o.plannedFreightDays != null) return o.plannedFreightDays
  return (freight.defaultTransitDays.sea_lcl ?? null) as number | null
}

export async function chasingView(ref: string): Promise<ChasingView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      requiredDeliveryDate: true,
      supplierPos: {
        where: { status: { in: ACTIVE } },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          number: true,
          status: true,
          currency: true,
          total: true,
          acknowledgedAt: true,
          readyDateRequested: true,
          readyDatePromised: true,
          readyDateCurrent: true,
          supplier: { select: { name: true } },
          _count: { select: { lines: true } },
          chaseEvents: {
            orderBy: { at: 'desc' },
            take: 30,
            select: { at: true, kind: true, text: true, readyDate: true },
          },
        },
      },
    },
  })
  if (!o) return null
  const [[production], transit] = await Promise.all([
    getSettings(['production'] as const),
    transitFor(o.id),
  ])
  const clientDate = key(o.requiredDeliveryDate)
  const latest = clientDate && transit !== null ? latestReadyDate(clientDate, transit) : null
  const pos: ChasingPo[] = o.supplierPos.map((p) => {
    const promised = key(p.readyDatePromised) ?? key(p.readyDateRequested)
    const current = key(p.readyDateCurrent) ?? promised
    const buffer = latest && current ? poBuffer(latest, current) : null
    const slip = slipDays(promised, current)
    const lastReplyAt =
      p.chaseEvents.find((e) => e.kind === 'status_reply' || e.kind === 'new_ready_date')?.at ??
      null
    const unanswered = p.chaseEvents.filter(
      (e) => e.kind === 'chase_sent' && (!lastReplyAt || e.at > lastReplyAt)
    ).length
    return {
      id: p.id,
      number: p.number,
      supplier: p.supplier.name,
      status: p.status as SupplierPoStatus,
      statusWord: SUPPLIER_PO_WORD[p.status as SupplierPoStatus],
      lines: p._count.lines,
      value: `${p.currency} ${Number(p.total).toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
      ackAt: key(p.acknowledgedAt),
      promised,
      current,
      buffer,
      bufferAtPo: latest && promised ? poBuffer(latest, promised) : null,
      slip,
      risk: poRisk({
        buffer,
        slip,
        atRiskBufferDays: production.atRiskBufferDays,
        slipAskDays: production.slipAskDays,
      }),
      lastReply: key(lastReplyAt),
      unanswered,
    }
  })
  return {
    orderId: o.id,
    orderRef: o.ref,
    clientDate,
    transitDays: transit,
    latestReady: latest,
    pos,
    today: key(new Date())!,
    log: o.supplierPos.flatMap((p) =>
      p.chaseEvents.map((e) => ({
        poId: p.id,
        at: e.at.toISOString(),
        kind: e.kind,
        text: e.text,
        readyDate: key(e.readyDate),
      }))
    ),
  }
}

/** Record what the supplier wrote: a date, or the sentence (read in code; ambiguous refuses). */
export async function recordReadyDate(
  by: { id: string },
  i: { poId: string; date?: string | null; text?: string | null; ready?: boolean }
): Promise<{ date: string; slip: number; asked: boolean }> {
  const po = await opsDb.supplierPo.findUnique({
    where: { id: i.poId },
    select: {
      status: true,
      number: true,
      readyDatePromised: true,
      readyDateRequested: true,
      readyDateCurrent: true,
      supplier: { select: { name: true } },
      order: { select: { id: true, ref: true, enquiryId: true, requiredDeliveryDate: true } },
    },
  })
  if (!po) throw new SafeError('That PO was not found.')
  let date = i.date ?? null
  if (!date && i.text) {
    const r = resolveReadyDateText(i.text, key(new Date())!)
    if (r.confidence !== 'sure' || !r.date)
      throw new SafeError(r.why ?? 'Pick the date: it could be read two ways.')
    date = r.date
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new SafeError('Give the new ready date.')
  const promised = key(po.readyDatePromised) ?? key(po.readyDateRequested)
  const slip = slipDays(promised, date)
  const [[production], transit] = await Promise.all([
    getSettings(['production'] as const),
    transitFor(po.order.id),
  ])
  const latest =
    po.order.requiredDeliveryDate && transit !== null
      ? latestReadyDate(key(po.order.requiredDeliveryDate)!, transit)
      : null
  const asked = slip > production.slipAskDays
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: po.order.enquiryId,
        subjectType: 'supplier_po',
        subjectId: i.poId,
        changes: [
          {
            field: 'readyDateCurrent',
            before: key(po.readyDateCurrent),
            after: date,
            kind: 'decision',
          },
        ],
        note: i.text ? `“${i.text.slice(0, 200)}”` : null,
      },
      async (t) => {
        await t.supplierPo.update({
          where: { id: i.poId },
          data: {
            readyDateCurrent: new Date(`${date}T00:00:00Z`),
            ...(po.readyDatePromised ? {} : { readyDatePromised: new Date(`${date}T00:00:00Z`) }),
          },
        })
        await t.supplierChaseEvent.create({
          data: {
            supplierPoId: i.poId,
            at: new Date(),
            kind: 'new_ready_date',
            text: i.text?.slice(0, 500) ?? null,
            readyDate: new Date(`${date}T00:00:00Z`),
          },
        })
        if (latest)
          await t.order.update({
            where: { id: po.order.id },
            data: { latestReadyDate: new Date(`${latest}T00:00:00Z`) },
          })
        if (asked && po.readyDatePromised) {
          const owner = await t.user.findFirst({
            where: { role: 'owner', status: 'active' },
            select: { id: true },
          })
          const buffer = latest ? poBuffer(latest, date!) : null
          await t.task.create({
            data: {
              title: `${po.supplier.name.split(/\s+/)[0]} moved ${po.number ?? 'the PO'} to ${date} (+${slip} d)${buffer !== null ? `. Buffer now ${buffer} days` : ''}`,
              kind: 'general',
              source: 'assistant',
              dueAt: new Date(),
              assigneeId: owner?.id ?? null,
              enquiryId: po.order.enquiryId,
              subjectType: 'supplier_po',
              subjectId: i.poId,
              notes:
                'Ask for a recovery plan, ship lines ahead (Freight › Split), or accept the new date.',
            },
          })
        }
      }
    )
    if (i.ready) {
      if (po.status === 'acknowledged')
        await changeSupplierPoStatus(tx, {
          poId: i.poId,
          to: 'in_production',
          actor: { kind: 'user', id: by.id, role: 'helper' },
        })
      if (['acknowledged', 'in_production'].includes(po.status))
        await changeSupplierPoStatus(tx, {
          poId: i.poId,
          to: 'ready',
          actor: { kind: 'user', id: by.id, role: 'helper' },
          note: `Ready ${date}`,
        })
    }
  }, TX_OPTIONS)
  return { date, slip, asked }
}

/** A reply that says nothing new about the date still counts as an answer (the chases reset). */
export async function recordStatusReply(
  by: { id: string },
  poId: string,
  text: string
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const po = await tx.supplierPo.findUniqueOrThrow({
      where: { id: poId },
      select: { status: true, order: { select: { enquiryId: true } } },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: po.order.enquiryId,
        subjectType: 'supplier_po',
        subjectId: poId,
        changes: [{ field: 'chase', before: null, after: 'status_reply', kind: 'other' }],
        note: text.slice(0, 200),
      },
      (t) =>
        t.supplierChaseEvent.create({
          data: {
            supplierPoId: poId,
            at: new Date(),
            kind: 'status_reply',
            text: text.slice(0, 500),
          },
        })
    )
    if (po.status === 'acknowledged')
      await changeSupplierPoStatus(tx, {
        poId,
        to: 'in_production',
        actor: { kind: 'user', id: by.id, role: 'helper' },
      })
  }, TX_OPTIONS)
}

/** ops.production.status: POs with no news in 7 days get the weekly status ask (#29), once per ISO week. */
export async function requestStatusAsks(now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - 7 * 86_400_000)
  const pos = await opsDb.supplierPo.findMany({
    where: {
      status: { in: ['acknowledged', 'in_production'] },
      chaseEvents: {
        none: { kind: { in: ['status_reply', 'new_ready_date'] }, at: { gte: since } },
      },
    },
    take: 200,
    select: { id: true, order: { select: { enquiryId: true } } },
  })
  for (const p of pos)
    await requestAction({
      actionKey: 'production_chasing',
      subjectType: 'supplier_po',
      subjectId: p.id,
      enquiryId: p.order.enquiryId,
      trigger: 'cron.production_status',
      origin: 'live',
      sourceVersion: `status:${isoWeek(now)}`,
    })
  return pos.length
}

/** Board 41 "Send chase": #29 drafts a chase in the PO thread now. */
export async function chaseNow(poId: string, requestedById: string): Promise<void> {
  const p = await opsDb.supplierPo.findUnique({
    where: { id: poId },
    select: { status: true, order: { select: { enquiryId: true } } },
  })
  if (!p || !ACTIVE.includes(p.status as SupplierPoStatus))
    throw new SafeError('Only a PO in production is chased.')
  await requestAction({
    actionKey: 'production_chasing',
    subjectType: 'supplier_po',
    subjectId: poId,
    enquiryId: p.order.enquiryId,
    trigger: 'person',
    origin: 'live',
    sourceVersion: `chase:${Date.now()}`,
    requestedById,
  })
}

/** After a chase is sent (inside its effect): N unanswered chases make one call task for the Owner. */
export async function escalateIfUnanswered(
  tx: Prisma.TransactionClient,
  poId: string,
  threshold: number
): Promise<boolean> {
  const events = await tx.supplierChaseEvent.findMany({
    where: { supplierPoId: poId },
    orderBy: { at: 'desc' },
    take: 20,
    select: { kind: true, at: true },
  })
  let unanswered = 0
  for (const e of events) {
    if (e.kind === 'status_reply' || e.kind === 'new_ready_date' || e.kind === 'escalated') break
    if (e.kind === 'chase_sent') unanswered += 1
  }
  if (unanswered < threshold) return false
  const po = await tx.supplierPo.findUniqueOrThrow({
    where: { id: poId },
    select: {
      number: true,
      supplier: { select: { name: true } },
      order: { select: { enquiryId: true } },
    },
  })
  const owner = await tx.user.findFirst({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  await tx.task.create({
    data: {
      title: `Call ${po.supplier.name.split(/\s+/)[0]} about ${po.number ?? 'the PO'}`,
      kind: 'call',
      source: 'assistant',
      dueAt: new Date(Date.now() + 86_400_000),
      assigneeId: owner?.id ?? null,
      enquiryId: po.order.enquiryId,
      subjectType: 'supplier_po',
      subjectId: poId,
      notes: `${unanswered} chases unanswered.`,
    },
  })
  // Ordered after every event read, so the next check stops here even if a chase carries a later clock.
  const at = new Date(Math.max(Date.now(), (events[0]?.at.getTime() ?? 0) + 1))
  await tx.supplierChaseEvent.create({
    data: {
      supplierPoId: poId,
      at,
      kind: 'escalated',
      text: `Call task after ${unanswered} unanswered chases`,
    },
  })
  return true
}
