import 'server-only'
import type { Prisma } from '@indus/ops-db'

/**
 * #19's cards on one quotation (S17): a newer card of the same mode replaces the open one (board 110
 * "Superseded"). Assistant bookkeeping, not business data: the old card is cancelled and points at the new one.
 */
export type PriceCardMode = 'price' | 'guard' | 'fx' | 'judge'

export function priceCardModeOf(sourceVersion: string | number): PriceCardMode {
  const p = String(sourceVersion).split(':')[0]
  return p === 'guard' || p === 'fx' || p === 'judge' ? p : 'price'
}

/** The sourceVersion inside an idempotency key `${actionKey}:${subjectType}:${subjectId}:${sourceVersion}`. */
const versionOfKey = (key: string | null) => (key ?? '').split(':').slice(3).join(':')

export async function supersedeOlderPriceCards(
  tx: Prisma.TransactionClient,
  quotationId: string,
  mode: PriceCardMode,
  newActionId: string,
  now = new Date()
): Promise<number> {
  const open = await tx.assistantAction.findMany({
    where: {
      actionKey: 'price_quotation',
      subjectId: quotationId,
      state: { in: ['proposed', 'later'] },
      id: { not: newActionId },
    },
    select: { id: true, idempotencyKey: true },
  })
  const same = open.filter((a) => priceCardModeOf(versionOfKey(a.idempotencyKey)) === mode)
  if (!same.length) return 0
  const r = await tx.assistantAction.updateMany({
    where: { id: { in: same.map((a) => a.id) } },
    data: {
      state: 'cancelled',
      supersededById: newActionId,
      staleReason: 'A newer card replaced it',
      staleAt: now,
    },
  })
  return r.count
}
