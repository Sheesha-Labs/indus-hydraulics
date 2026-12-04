import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'

type Db = typeof opsDb | Prisma.TransactionClient

/**
 * S28 · supplier PO adjustments. A deduction an exception proposes (board 196: the re-inspection charged to the
 * supplier) becomes agreed once the supplier email that states it has left: the outbound row of that exception is
 * sent, so its 5-minute undo has passed. Read paths call this before they count deductions (payment preparation,
 * the exception page); it is idempotent.
 */
export async function agreeSentDeductions(db: Db, supplierPoId: string): Promise<number> {
  const proposed = await db.supplierPoAdjustment.findMany({
    where: { supplierPoId, status: 'proposed', orderExceptionId: { not: null } },
    select: { id: true, orderExceptionId: true },
  })
  let agreed = 0
  for (const a of proposed) {
    const sent = await db.outboundEmail.findFirst({
      where: {
        subjectType: 'order_exception',
        subjectId: a.orderExceptionId!,
        kind: 'supplier_query',
        status: 'sent',
      },
      select: { sentAt: true },
    })
    if (!sent) continue
    const { count } = await db.supplierPoAdjustment.updateMany({
      where: { id: a.id, status: 'proposed' },
      data: { status: 'agreed', agreedAt: sent.sentAt ?? new Date() },
    })
    agreed += count
  }
  return agreed
}

/** The agreed (not yet applied) deductions on a PO, as decimal strings in the PO's currency. */
export async function agreedDeductions(db: Db, supplierPoId: string, currency: string) {
  const rows = await db.supplierPoAdjustment.findMany({
    where: { supplierPoId, kind: 'deduction', status: 'agreed', currency },
    select: { amount: true },
  })
  return rows.map((r) => r.amount.toFixed(4))
}
