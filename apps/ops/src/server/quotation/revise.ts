import 'server-only'
import { buildRevisionMeta, type RevisionMeta, type QuotationRevisionSide } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'

/**
 * Board 159 (S23-T02): a revision against the quotation it supersedes. The meta (title, the changes, the note) is
 * computed by ops-core from both quotations' lines; the quotation document prints the note on its own when
 * "Print as 'Changes from R<n-1>' note" is ticked.
 */
const side = async (id: string): Promise<QuotationRevisionSide | null> => {
  const q = await opsDb.quotation.findUnique({
    where: { id },
    select: {
      number: true,
      quotationDate: true,
      revision: true,
      total: true,
      currency: true,
      lines: {
        orderBy: { position: 'asc' },
        select: { lineNo: true, description: true, qty: true, uom: true, rate: true, status: true },
      },
    },
  })
  if (!q) return null
  return {
    number: q.number ?? 'draft',
    date: q.quotationDate?.toISOString().slice(0, 10) ?? null,
    revision: q.revision,
    total: Number(q.total.toString()),
    currency: q.currency,
    lines: q.lines.map((l) => ({
      lineNo: l.lineNo,
      description: l.description,
      qty: Number(l.qty.toString()),
      uom: l.uom,
      rate: l.rate === null ? null : Number(l.rate.toString()),
      status: l.status,
    })),
  }
}

export async function revisionMetaFor(quotationId: string): Promise<RevisionMeta | null> {
  const q = await opsDb.quotation.findUnique({
    where: { id: quotationId },
    select: { supersedesId: true },
  })
  if (!q?.supersedesId) return null
  const [prev, cur] = await Promise.all([side(q.supersedesId), side(quotationId)])
  return prev && cur ? buildRevisionMeta(prev, cur) : null
}

/** Board 159's right column on a draft revision: the reason, a note and the Changes note switch. */
export async function updateRevisionSettings(
  by: { id: string },
  i: {
    quotationId: string
    reason:
      | 'discount'
      | 'quantities'
      | 'alternative'
      | 'price_to_follow_added'
      | 'correction'
      | 'client_revision'
      | 'other'
    note: string | null
    printChangesNote: boolean
  }
): Promise<{ version: number }> {
  const q = await opsDb.quotation.findUnique({
    where: { id: i.quotationId },
    select: {
      kind: true,
      status: true,
      enquiryId: true,
      revisionReason: true,
      printChangesNote: true,
      version: true,
    },
  })
  if (!q || q.kind !== 'revision') throw new SafeError('That is not a revision.')
  if (q.status !== 'draft' && q.status !== 'awaiting_approval')
    throw new SafeError('This revision has been approved; it can no longer change.')
  if (i.reason === 'other' && !i.note?.trim()) throw new SafeError('Say what the revision is for.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: q.enquiryId,
        subjectType: 'quotation',
        subjectId: i.quotationId,
        changes: [
          { field: 'revisionReason', before: q.revisionReason, after: i.reason, kind: 'documents' },
          {
            field: 'printChangesNote',
            before: String(q.printChangesNote),
            after: String(i.printChangesNote),
            kind: 'documents',
          },
        ],
      },
      (t) =>
        t.quotation.update({
          where: { id: i.quotationId },
          // The printed document changes: a send card built before is stale (its version moved).
          data: {
            revisionReason: i.reason,
            revisionNote: i.note?.trim() || null,
            printChangesNote: i.printChangesNote,
            version: { increment: 1 },
          },
        })
    )
    return { version: q.version + 1 }
  }, TX_OPTIONS)
}
