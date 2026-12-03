import 'server-only'
import type { LineChange } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEventOrThrow } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'

/**
 * Changing an enquiry's lines after RFQs went out (S14-T03). One tracked transaction (every field before and
 * after), then one event, `ops/enquiry.lines.changed`, that the RFQ change follow-up reads: only the suppliers a
 * change affects hear about it, in their own threads (board 139). A quantity, a spec note, a dropped line
 * (cancelled, never deleted) and a line added to a trade group. S23's revision apply calls this too.
 *
 * (decision) The Lines tab (S09 boards 164/169) is not built yet; this service and its action are the entry point.
 */
export const LINES_CHANGED = 'ops/enquiry.lines.changed' as const

export type LineEdit =
  | { kind: 'change_quantity'; lineId: string; qty: string }
  | { kind: 'spec_update'; lineId: string; specNotes: string }
  | { kind: 'drop_lines'; lineId: string }
  | {
      kind: 'add_lines'
      tradeGroupId: string
      description: string
      qty: string
      uom: string
      partId?: string | null
    }

export interface ChangeLinesInput {
  enquiryId: string
  edits: readonly LineEdit[]
  actor: { kind: 'user'; id: string } | { kind: 'assistant' } | { kind: 'system' }
  cause?: { type: 'mail_message' | 'enquiry'; id: string } | null
}

export async function changeEnquiryLines(
  input: ChangeLinesInput
): Promise<{ changes: LineChange[]; version: string }> {
  if (!input.edits.length) throw new SafeError('Nothing to change.')
  let changes: LineChange[] = []
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, input.actor)
    changes = await applyLineEditsTx(tx, input)
  }, TX_OPTIONS)
  return { changes, version: await emitLinesChanged(input, changes) }
}

/** After the commit: the one event the RFQ change follow-up reads. */
export async function emitLinesChanged(
  input: Pick<ChangeLinesInput, 'enquiryId' | 'cause'>,
  changes: readonly LineChange[]
): Promise<string> {
  const version = String(Date.now())
  await emitEventOrThrow({
    name: LINES_CHANGED,
    id: `lines:${input.enquiryId}:${version}`,
    data: {
      enquiryId: input.enquiryId,
      changes: changes as unknown as string,
      causeType: input.cause?.type ?? null,
      causeId: input.cause?.id ?? null,
      version,
    },
  } as never)
  return version
}

/** The edits inside the caller's transaction (S23's revision apply commits them with the revision). */
export async function applyLineEditsTx(
  tx: Prisma.TransactionClient,
  input: ChangeLinesInput
): Promise<LineChange[]> {
  const changes: LineChange[] = []
  {
    for (const e of input.edits) {
      if (e.kind === 'add_lines') {
        const g = await tx.tradeGroup.findFirst({
          where: { id: e.tradeGroupId, enquiryId: input.enquiryId },
          select: { id: true },
        })
        if (!g) throw new SafeError('That trade group is not on this enquiry.')
        const last = await tx.enquiryLine.findFirst({
          where: { enquiryId: input.enquiryId },
          orderBy: { no: 'desc' },
          select: { no: true },
        })
        const no = (last?.no ?? 0) + 1
        let created = ''
        await writeTracked(
          tx,
          {
            actor: input.actor,
            enquiryId: input.enquiryId,
            subjectType: 'enquiry',
            subjectId: input.enquiryId,
            changes: [
              {
                field: `line ${no}`,
                before: null,
                after: `${e.qty} ${e.uom} ${e.description}`,
                kind: 'quantity',
              },
            ],
            note: `Line ${no} added after the RFQs went out`,
          },
          async (t) => {
            created = (
              await t.enquiryLine.create({
                data: {
                  enquiryId: input.enquiryId,
                  no,
                  description: e.description,
                  qty: new Prisma.Decimal(e.qty),
                  uom: e.uom,
                  tradeGroupId: e.tradeGroupId,
                  partId: e.partId ?? null,
                  status: 'open',
                },
                select: { id: true },
              })
            ).id
          }
        )
        changes.push({
          lineId: created,
          lineNo: no,
          kind: 'add_lines',
          tradeGroupId: e.tradeGroupId,
          qtyAfter: e.qty,
          uom: e.uom,
        })
        continue
      }
      const line = await tx.enquiryLine.findFirst({
        where: { id: e.lineId, enquiryId: input.enquiryId, cancelledAt: null },
        select: { id: true, no: true, qty: true, uom: true, specNotes: true, tradeGroupId: true },
      })
      if (!line) throw new SafeError('That line is not on this enquiry.')
      const before = Number(line.qty.toString()).toString()
      if (e.kind === 'change_quantity') {
        if (!(Number(e.qty) > 0)) throw new SafeError('Use a quantity above zero.')
        await writeTracked(
          tx,
          {
            actor: input.actor,
            enquiryId: input.enquiryId,
            subjectType: 'enquiry',
            subjectId: input.enquiryId,
            changes: [{ field: `line ${line.no} qty`, before, after: e.qty, kind: 'quantity' }],
          },
          (t) =>
            t.enquiryLine.update({
              where: { id: line.id },
              data: {
                qty: new Prisma.Decimal(e.qty),
                qtyChangedAt: new Date(),
                version: { increment: 1 },
              },
            })
        )
        changes.push({
          lineId: line.id,
          lineNo: line.no,
          kind: 'change_quantity',
          tradeGroupId: line.tradeGroupId,
          qtyBefore: before,
          qtyAfter: Number(e.qty).toString(),
          uom: line.uom,
        })
      } else if (e.kind === 'spec_update') {
        await writeTracked(
          tx,
          {
            actor: input.actor,
            enquiryId: input.enquiryId,
            subjectType: 'enquiry',
            subjectId: input.enquiryId,
            changes: [
              {
                field: `line ${line.no} spec`,
                before: line.specNotes,
                after: e.specNotes,
                kind: 'other',
              },
            ],
          },
          (t) =>
            t.enquiryLine.update({
              where: { id: line.id },
              data: { specNotes: e.specNotes, version: { increment: 1 } },
            })
        )
        changes.push({
          lineId: line.id,
          lineNo: line.no,
          kind: 'spec_update',
          tradeGroupId: line.tradeGroupId,
          specAfter: e.specNotes,
        })
      } else {
        await writeTracked(
          tx,
          {
            actor: input.actor,
            enquiryId: input.enquiryId,
            subjectType: 'enquiry',
            subjectId: input.enquiryId,
            changes: [
              { field: `line ${line.no}`, before: 'open', after: 'dropped', kind: 'status' },
            ],
            note: `Line ${line.no} dropped`,
          },
          (t) =>
            t.enquiryLine.update({
              where: { id: line.id },
              data: { cancelledAt: new Date(), version: { increment: 1 } },
            })
        )
        changes.push({
          lineId: line.id,
          lineNo: line.no,
          kind: 'drop_lines',
          tradeGroupId: line.tradeGroupId,
        })
      }
    }
  }
  return changes
}
