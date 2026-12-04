import 'server-only'
import {
  classifyZohoFailure,
  nextAttemptDelayMs,
  type PushItemStatus,
  type ZohoErrorKind,
} from '@indus/ops-core'
import { opsDb, type $Enums } from '@indus/ops-db'
import { emitEvent } from '../../inngest/emit'
import { raiseNotification } from '../notify/raise'
import { ZohoError } from './types'

/**
 * The Zoho push outbox (S27-T01, board 205; ADR-17). Every push to Zoho Books — estimate, contact, tax invoice,
 * credit note, write-off, bank charges — is one `zoho_push_item` row keyed by its idempotency key, so a push
 * survives a pause, a disconnection or a failure, retries visibly, and stops with a fixable error when a mapping
 * is missing. ops.zoho.push runs one item at a time per organisation.
 *
 *   enqueueZohoPush   writes the row (once per key) and asks ops.zoho.push to run it; an item for a document still
 *                     inside its undo window is `waiting_undo` and runs when the email has left (releaseWaiting)
 *   runPushItem       claims queued → pushing, runs the pusher, then done | queued (retry at the backoff) | error
 *                     (a person: "Fix mapping · retry") | skipped (dry run, or the document was undone) | paused
 *   retryPushItem     the Owner's "retry" after fixing a mapping; resumeZohoSync re-queues paused items
 *   sweepDueItems     the first step of every ops.zoho.poll run: due items are asked again (no new function)
 */
export const ZOHO_PUSH_REQUESTED = 'ops/zoho.push.requested' as const

export type PushKind =
  'estimate' | 'contact' | 'invoice' | 'credit_note' | 'writeoff' | 'bank_charges'

const OBJECT: Record<PushKind, $Enums.ZohoObject> = {
  estimate: 'estimate',
  contact: 'contact',
  invoice: 'invoice',
  credit_note: 'credit_note',
  writeoff: 'invoice',
  bank_charges: 'payment_received',
}
const LOCAL: Record<PushKind, $Enums.RecordType> = {
  estimate: 'quotation',
  contact: 'company',
  invoice: 'client_invoice',
  credit_note: 'client_invoice',
  writeoff: 'client_invoice',
  bank_charges: 'client_invoice',
}

export const pushKey = (kind: PushKind, localId: string, version: number) =>
  `${kind}:${localId}:${version}`

export function kindOfKey(key: string): PushKind | null {
  const k = key.split(':')[0] as PushKind
  return k in OBJECT ? k : null
}

async function ask(itemId: string, attempt: number): Promise<void> {
  await emitEvent({
    name: ZOHO_PUSH_REQUESTED,
    id: `zoho-item:${itemId}:${attempt}`,
    data: { itemId },
  })
}

export async function enqueueZohoPush(i: {
  kind: PushKind
  localId: string
  version: number
  /** Inside a send's undo window: run once the email has left. */
  waitForSend?: boolean
}): Promise<string> {
  const key = pushKey(i.kind, i.localId, i.version)
  const paused = await opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { pausedAt: true },
  })
  const status: PushItemStatus = i.waitForSend
    ? 'waiting_undo'
    : paused?.pausedAt
      ? 'paused'
      : 'queued'
  const row = await opsDb.zohoPushItem.upsert({
    where: { idempotencyKey: key },
    create: {
      object: OBJECT[i.kind],
      localType: LOCAL[i.kind],
      localId: i.localId,
      version: i.version,
      idempotencyKey: key,
      status,
      nextAttemptAt: new Date(),
    },
    update: {},
    select: { id: true, status: true, attempts: true },
  })
  if (row.status === 'queued') await ask(row.id, row.attempts)
  return row.id
}

/** The email has left: the waiting pushes of that document run now. */
export async function releaseWaiting(kind: PushKind, localId: string): Promise<void> {
  const rows = await opsDb.zohoPushItem.findMany({
    where: { localId, status: 'waiting_undo', idempotencyKey: { startsWith: `${kind}:` } },
    select: { id: true, attempts: true },
  })
  for (const r of rows) {
    const { count } = await opsDb.zohoPushItem.updateMany({
      where: { id: r.id, status: 'waiting_undo' },
      data: { status: 'queued', nextAttemptAt: new Date(), updatedAt: new Date() },
    })
    if (count) await ask(r.id, r.attempts)
  }
}

/** The document was undone inside its window: nothing reaches Zoho. */
export async function skipWaiting(kind: PushKind, localId: string): Promise<void> {
  await opsDb.zohoPushItem.updateMany({
    where: {
      localId,
      status: { in: ['waiting_undo', 'queued', 'paused'] },
      idempotencyKey: { startsWith: `${kind}:` },
    },
    data: { status: 'skipped', lastError: 'Undone before it left', updatedAt: new Date() },
  })
}

export type PusherOutcome =
  | { status: 'done'; zohoId: string | null; summary: string }
  | { status: 'dry_run' | 'unchanged'; summary: string }
  | { status: 'error'; summary: string; kind?: ZohoErrorKind }

export type Pusher = (kind: PushKind, localId: string) => Promise<PusherOutcome>

export interface RunResult {
  itemId: string
  status: PushItemStatus | 'not_claimed'
  summary: string
}

/** Claim one item and run it. Never holds a database connection while Zoho answers. */
export async function runPushItem(
  itemId: string,
  pusher: Pusher,
  now = new Date()
): Promise<RunResult> {
  const conn = await opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { pausedAt: true },
  })
  if (conn?.pausedAt) {
    await opsDb.zohoPushItem.updateMany({
      where: { id: itemId, status: 'queued' },
      data: { status: 'paused', updatedAt: now },
    })
    return { itemId, status: 'paused', summary: 'Zoho sync is paused' }
  }
  const { count } = await opsDb.zohoPushItem.updateMany({
    where: {
      id: itemId,
      status: 'queued',
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    data: { status: 'pushing', attempts: { increment: 1 }, updatedAt: now },
  })
  if (!count) return { itemId, status: 'not_claimed', summary: 'Not due, or already running' }
  const item = await opsDb.zohoPushItem.findUniqueOrThrow({
    where: { id: itemId },
    select: { idempotencyKey: true, localId: true, attempts: true },
  })
  const kind = kindOfKey(item.idempotencyKey)
  let out: PusherOutcome
  try {
    out = kind
      ? await pusher(kind, item.localId)
      : { status: 'error', summary: 'Unknown push kind', kind: 'validation' }
  } catch (error) {
    const z = error instanceof ZohoError ? error : null
    out = {
      status: 'error',
      summary: error instanceof Error ? error.message : 'Zoho Books push failed',
      kind: classifyZohoFailure({
        code: z?.code ?? null,
        zohoCode: z?.zohoCode ?? null,
        status: z ? (z.retriable ? 503 : 400) : null,
        message: error instanceof Error ? error.message : null,
      }),
    }
  }
  const at = new Date()
  if (out.status === 'error') {
    const errorKind = out.kind ?? 'unknown'
    const wait = nextAttemptDelayMs(item.attempts - 1, errorKind)
    await opsDb.zohoPushItem.update({
      where: { id: itemId },
      data: {
        status: wait === null ? 'error' : 'queued',
        errorKind,
        lastError: out.summary.slice(0, 500),
        nextAttemptAt: wait === null ? null : new Date(at.getTime() + wait),
        updatedAt: at,
      },
    })
    if (wait === null) await notifyItemFailed(itemId, kind, out.summary, errorKind)
    return { itemId, status: wait === null ? 'error' : 'queued', summary: out.summary }
  }
  const status: PushItemStatus = out.status === 'dry_run' ? 'skipped' : 'done'
  await opsDb.zohoPushItem.update({
    where: { id: itemId },
    data: {
      status,
      errorKind: null,
      lastError: out.status === 'dry_run' ? out.summary.slice(0, 500) : null,
      nextAttemptAt: null,
      ...(out.status === 'done' && out.zohoId ? { zohoId: out.zohoId } : {}),
      updatedAt: at,
    },
  })
  return { itemId, status, summary: out.summary }
}

async function notifyItemFailed(
  itemId: string,
  kind: PushKind | null,
  summary: string,
  errorKind: ZohoErrorKind
): Promise<void> {
  const what =
    kind === 'invoice'
      ? 'invoice'
      : kind === 'credit_note'
        ? 'credit note'
        : kind === 'estimate'
          ? 'estimate'
          : kind === 'contact'
            ? 'contact'
            : 'change'
  await raiseNotification({
    event: 'sync_error',
    severity: 'warning',
    title: `Zoho ${what} not pushed`,
    body:
      errorKind === 'mapping'
        ? `${summary}. Settings › Accounting: fix the mapping, then retry it from the sync log.`
        : `${summary}. Settings › Accounting shows the sync log; retry it from there.`,
    dedupeKey: `zoho:item:${itemId}`,
    actionUrl: '/settings/accounting',
  })
}

/** "Fix mapping · retry" (board 205): an item in error goes back to the queue now. Owner only (the action). */
export async function retryPushItem(itemId: string): Promise<boolean> {
  const { count } = await opsDb.zohoPushItem.updateMany({
    where: { id: itemId, status: 'error' },
    data: { status: 'queued', nextAttemptAt: new Date(), errorKind: null, updatedAt: new Date() },
  })
  if (count) {
    const r = await opsDb.zohoPushItem.findUniqueOrThrow({
      where: { id: itemId },
      select: { attempts: true },
    })
    await ask(itemId, r.attempts)
  }
  return count > 0
}

export async function pauseZohoSync(byId: string): Promise<void> {
  await opsDb.integrationConnection.updateMany({
    where: { provider: 'zoho_books', pausedAt: null },
    data: { pausedAt: new Date(), pausedById: byId },
  })
  await opsDb.zohoPushItem.updateMany({
    where: { status: 'queued' },
    data: { status: 'paused', updatedAt: new Date() },
  })
}

export async function resumeZohoSync(): Promise<number> {
  await opsDb.integrationConnection.updateMany({
    where: { provider: 'zoho_books' },
    data: { pausedAt: null, pausedById: null },
  })
  const { count } = await opsDb.zohoPushItem.updateMany({
    where: { status: 'paused' },
    data: { status: 'queued', nextAttemptAt: new Date(), updatedAt: new Date() },
  })
  await sweepDueItems()
  return count
}

/** Ask ops.zoho.push again for every due item (the poll's first step). */
export async function sweepDueItems(now = new Date(), limit = 50): Promise<number> {
  const due = await opsDb.zohoPushItem.findMany({
    where: { status: 'queued', OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { id: true, attempts: true },
  })
  for (const d of due) await ask(d.id, d.attempts)
  return due.length
}

export interface SyncLogRow {
  id: string
  at: string
  direction: 'push' | 'pull'
  object: string
  summary: string
  status: 'done' | 'error' | 'retrying' | 'paused' | 'waiting' | 'skipped' | 'dry_run'
  itemId: string | null
  errorKind: string | null
}

/** Board 205 sync log: the outbox items (newest first) and the poll's reads. */
export async function syncLog(limit = 40): Promise<SyncLogRow[]> {
  const [items, logs] = await Promise.all([
    opsDb.zohoPushItem.findMany({
      orderBy: { updatedAt: 'desc' },
      take: limit,
      select: {
        id: true,
        object: true,
        status: true,
        idempotencyKey: true,
        lastError: true,
        errorKind: true,
        updatedAt: true,
        attempts: true,
      },
    }),
    opsDb.zohoSyncLog.findMany({
      where: { direction: 'pull' },
      orderBy: { at: 'desc' },
      take: Math.ceil(limit / 2),
      select: { id: true, at: true, object: true, summary: true, status: true },
    }),
  ])
  const word = (s: string, attempts: number): SyncLogRow['status'] =>
    s === 'done'
      ? 'done'
      : s === 'error'
        ? 'error'
        : s === 'paused'
          ? 'paused'
          : s === 'waiting_undo'
            ? 'waiting'
            : s === 'skipped'
              ? 'skipped'
              : attempts > 0
                ? 'retrying'
                : 'waiting'
  const rows: SyncLogRow[] = [
    ...items.map((i) => ({
      id: i.id,
      at: i.updatedAt.toISOString(),
      direction: 'push' as const,
      object: i.object.replace(/_/g, ' '),
      summary:
        i.lastError ??
        `${kindOfKey(i.idempotencyKey)?.replace(/_/g, ' ') ?? i.object} · ${i.status.replace(/_/g, ' ')}`,
      status: word(i.status, i.attempts),
      itemId: i.id,
      errorKind: i.errorKind,
    })),
    ...logs.map((l) => ({
      id: l.id,
      at: l.at.toISOString(),
      direction: 'pull' as const,
      object: l.object.replace(/_/g, ' '),
      summary: l.summary,
      status: (l.status === 'error' ? 'error' : 'done') as SyncLogRow['status'],
      itemId: null,
      errorKind: null,
    })),
  ]
  return rows.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit)
}
