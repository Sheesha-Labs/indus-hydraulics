import 'server-only'
import { diffRevision, type RevisedLine } from '@indus/ops-core'
import type { opsDb, Prisma } from '@indus/ops-db'
import { currentLines, type RevisedEntry } from './service'

/**
 * A client's revision read from an intake (board 17 "Apply as revision", the create-enquiry card's "Open revision
 * impact"): the intake's lines become the revised list for the matched enquiry. Matching to the enquiry's lines is
 * the board-24 diff's (part number, then description; a tie is Unsure and blocks Apply).
 *
 * (decision) An email often lists only what changed, so a current line the intake does not mention is KEPT as it
 * is, never removed. A person removes lines on board 24 ("Record again") before Apply. A line read without a
 * quantity is left out and counted, so the note says so.
 */
export async function revisedFromBatch(
  db: Prisma.TransactionClient | typeof opsDb,
  batchId: string,
  enquiryId: string
): Promise<{ revised: RevisedEntry[]; kept: number; noQty: number }> {
  const [cands, current] = await Promise.all([
    db.intakeLineCandidate.findMany({
      where: { batchId, decision: { notIn: ['removed', 'merged'] } },
      orderBy: { ord: 'asc' },
      select: { description: true, partNo: true, qty: true, uom: true },
    }),
    currentLines(enquiryId, db),
  ])
  const read: RevisedLine[] = []
  let noQty = 0
  for (const c of cands) {
    const qty = c.qty == null ? 0 : Number(c.qty.toString())
    if (!(qty > 0) || !c.description.trim()) {
      noQty += 1
      continue
    }
    read.push({
      lineId: null,
      clientPartNo: c.partNo,
      description: c.description.trim(),
      qty,
      uom: c.uom,
    })
  }
  const diff = diffRevision(current, read)
  const byId = new Map(current.map((l) => [l.lineId, l]))
  const keep = diff.rows.flatMap((r) => {
    const l = r.change === 'removed' && r.lineId ? byId.get(r.lineId) : null
    return l
      ? [
          {
            lineId: l.lineId,
            clientPartNo: l.clientPartNo,
            description: l.description,
            qty: l.qty,
            uom: l.uom,
            specNotes: l.specNotes,
          } satisfies RevisedEntry,
        ]
      : []
  })
  return { revised: [...read, ...keep], kept: keep.length, noQty }
}

/** The note recorded with the revision, so board 24 says where it came from and what was assumed. */
export function revisionNote(source: string, kept: number, noQty: number): string {
  const parts = [`Read from ${source}.`]
  if (kept)
    parts.push(
      `${kept} line${kept === 1 ? '' : 's'} the client did not mention ${kept === 1 ? 'is' : 'are'} kept; record again to remove any.`
    )
  if (noQty)
    parts.push(
      `${noQty} line${noQty === 1 ? '' : 's'} had no quantity and ${noQty === 1 ? 'was' : 'were'} left out.`
    )
  return parts.join(' ')
}
