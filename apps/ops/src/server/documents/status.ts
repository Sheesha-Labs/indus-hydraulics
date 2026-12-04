import 'server-only'
import {
  canTransitionDocument,
  TransitionRefused,
  type DocumentStatusValue,
  type DocumentTransitionContext,
} from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'

/**
 * The one writer of `document.status` (S26-T05): every move asks the document machine (`ops-core/state/document`)
 * with the row's kind and moves only from the status it read, in the caller's transaction. The database adds the
 * statutory rule for tax invoices (never cancelled; never voided once out of draft). A guard test fails the build if
 * another file writes the status.
 */
type Tx = Prisma.TransactionClient

export async function changeDocumentStatus(
  tx: Tx,
  c: {
    documentId: string
    to: DocumentStatusValue
    ctx?: Omit<DocumentTransitionContext, 'kind'>
    /** Columns that move with the status (issuedAt, currentVersion, cancelledAt …). */
    data?: Omit<Prisma.DocumentUncheckedUpdateManyInput, 'status'>
  }
): Promise<DocumentStatusValue> {
  const d = await tx.document.findUniqueOrThrow({
    where: { id: c.documentId },
    select: { status: true, kind: true },
  })
  const from = d.status as DocumentStatusValue
  const check = canTransitionDocument(from, c.to, { ...c.ctx, kind: d.kind })
  if (!check.ok) throw new TransitionRefused(from, c.to, check.reason)
  const { count } = await tx.document.updateMany({
    where: { id: c.documentId, status: d.status },
    data: { ...c.data, status: c.to },
  })
  if (count !== 1)
    throw new TransitionRefused(
      from,
      c.to,
      'Someone changed this document a moment ago. Open it again.'
    )
  return from
}

/** Every document matching `where` moved to `to` through the machine (each from its own status). */
export async function changeDocumentStatuses(
  tx: Tx,
  where: Prisma.DocumentWhereInput,
  to: DocumentStatusValue,
  ctx: Omit<DocumentTransitionContext, 'kind'> = {}
): Promise<number> {
  const rows = await tx.document.findMany({ where, select: { id: true } })
  for (const r of rows) await changeDocumentStatus(tx, { documentId: r.id, to, ctx })
  return rows.length
}
