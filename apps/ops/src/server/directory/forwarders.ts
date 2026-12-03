import 'server-only'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'

/**
 * Forwarders (S25-T03): a company in the directory that also moves goods. The role is a flag on the company
 * (`isForwarder`), set by the Owner or the Helper and recorded; the Freight tab asks only forwarders.
 */
export async function setForwarderRole(
  by: { id: string },
  companyId: string,
  on: boolean
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const c = await tx.company.findUnique({
      where: { id: companyId },
      select: { isForwarder: true, archivedAt: true },
    })
    if (!c || c.archivedAt) throw new SafeError('That company was not found.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'company',
        subjectId: companyId,
        changes: [{ field: 'isForwarder', before: c.isForwarder, after: on, kind: 'other' }],
      },
      (t) => t.company.update({ where: { id: companyId }, data: { isForwarder: on } })
    )
  }, TX_OPTIONS)
}

export interface ForwarderOption {
  id: string
  name: string
  contactEmail: string | null
  /** Freight quotes asked of it to this destination before (most recent first). */
  usedTo: number
}

/** The forwarders to ask, the ones used most recently to this order's destination first. */
export async function listForwarders(deliveryPoint: string | null): Promise<ForwarderOption[]> {
  const rows = await opsDb.company.findMany({
    where: { isForwarder: true, archivedAt: null, mergedIntoId: null },
    orderBy: { name: 'asc' },
    take: 100,
    select: {
      id: true,
      name: true,
      contacts: {
        where: { email: { not: null }, archivedAt: null },
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { email: true },
      },
      freightQuotes: {
        where: deliveryPoint ? { order: { deliveryPoint } } : {},
        select: { createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      },
    },
  })
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      contactEmail: r.contacts[0]?.email ?? null,
      usedTo: deliveryPoint ? r.freightQuotes.length : 0,
    }))
    .sort((a, b) => b.usedTo - a.usedTo || a.name.localeCompare(b.name))
}
