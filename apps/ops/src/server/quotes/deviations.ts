import 'server-only'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { bumpCounters, recordCounterKey } from '../assistant/live-counter'
import { requestActionQuietly } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'

/**
 * The deviation register (S16-T04, board 150). A deviation is what a supplier offers against what the client asked,
 * kept once on the line (not on the supplier). S15 opens one for an alternative at capture; a pick here adds the make,
 * quantity and certification differences the picked quote line carries. A person decides each: Accepted (it prints
 * on the quotation), Ask client (#7 drafts one question in the client's thread), Excluded, or No deviation.
 */
type Tx = Prisma.TransactionClient

const FIELD_WORD: Record<$Enums.DeviationField, string> = {
  make: 'make',
  material: 'material',
  trim: 'trim',
  certification: 'certification',
  standard: 'standard',
  pressure_rating: 'pressure rating',
  dimensions: 'dimensions',
  quantity: 'quantity',
  lead_time: 'lead time',
  other: 'specification',
}

/** "Line 4: trim 13Cr with Stellite 6 faced seats in place of 13Cr." — the board's print text. */
export function defaultPrintText(
  no: number,
  field: $Enums.DeviationField,
  asked: string | null,
  offered: string | null
): string {
  return `Line ${no}: ${FIELD_WORD[field]} ${offered ?? 'as offered'}${asked ? ` in place of ${asked}` : ''}.`
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

/** On a pick: the differences the picked quote line carries, each once. */
export async function ensureDeviationsForLine(
  tx: Tx,
  enquiryLineId: string,
  quoteLineId: string
): Promise<number> {
  const [line, ql, have] = await Promise.all([
    tx.enquiryLine.findUniqueOrThrow({
      where: { id: enquiryLineId },
      select: { no: true, qty: true, requestedMake: true, description: true },
    }),
    tx.supplierQuoteLine.findUniqueOrThrow({
      where: { id: quoteLineId },
      select: {
        kind: true,
        isAlternativeMake: true,
        offeredMake: true,
        offeredPartNo: true,
        qtyOffered: true,
        exceptions: { where: { kind: 'certification_below' }, select: { details: true } },
      },
    }),
    tx.deviation.findMany({
      where: { enquiryLineId, supplierQuoteLineId: quoteLineId },
      select: { field: true },
    }),
  ])
  const has = new Set(have.map((d) => d.field))
  const add: { field: $Enums.DeviationField; asked: string | null; offered: string | null }[] = []
  const offeredMake = [ql.offeredMake, ql.offeredPartNo].filter(Boolean).join(' ') || null
  if (
    (ql.isAlternativeMake ||
      ql.kind === 'alternative' ||
      (ql.offeredMake && line.requestedMake && !same(ql.offeredMake, line.requestedMake))) &&
    !has.has('make')
  )
    add.push({ field: 'make', asked: line.requestedMake ?? line.description, offered: offeredMake })
  if (ql.qtyOffered && !ql.qtyOffered.equals(line.qty) && !has.has('quantity'))
    add.push({ field: 'quantity', asked: line.qty.toString(), offered: ql.qtyOffered.toString() })
  for (const e of ql.exceptions) {
    const d = (e.details ?? {}) as { asked?: string; offered?: string }
    if (!has.has('certification'))
      add.push({ field: 'certification', asked: d.asked ?? null, offered: d.offered ?? null })
  }
  for (const a of add)
    await tx.deviation.create({
      data: {
        enquiryLineId,
        supplierQuoteLineId: quoteLineId,
        field: a.field,
        asked: a.asked,
        offered: a.offered,
        status: 'pending',
        printText: defaultPrintText(line.no, a.field, a.asked, a.offered),
      },
    })
  return add.length
}

async function own(ids: readonly string[], ref: string) {
  const rows = await opsDb.deviation.findMany({
    where: { id: { in: [...ids] }, enquiryLine: { enquiry: { ref } } },
    select: {
      id: true,
      status: true,
      field: true,
      asked: true,
      offered: true,
      printText: true,
      enquiryLineId: true,
      enquiryLine: { select: { no: true, enquiryId: true } },
    },
  })
  if (rows.length !== ids.length) throw new SafeError('That deviation is not on this enquiry.')
  return rows
}

export async function setDeviationStatus(
  input: {
    ref: string
    id: string
    status: 'accepted' | 'ask_client' | 'excluded' | 'no_deviation'
    printText?: string | null
  },
  who: { id: string }
): Promise<void> {
  const [d] = await own([input.id], input.ref)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const printText =
      input.printText?.trim() ||
      d!.printText ||
      defaultPrintText(d!.enquiryLine.no, d!.field, d!.asked, d!.offered)
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: d!.enquiryLine.enquiryId,
        subjectType: 'enquiry_line',
        subjectId: d!.enquiryLineId,
        changes: [
          {
            field: `deviation.${d!.field}`,
            before: d!.status,
            after: input.status,
            kind: 'decision',
          },
        ],
        note: `Deviation on line ${d!.enquiryLine.no} (${FIELD_WORD[d!.field]}): ${input.status.replace('_', ' ')}`,
      },
      (t) =>
        t.deviation.update({
          where: { id: input.id },
          data: { status: input.status, printText, decidedById: who.id, decidedAt: new Date() },
        })
    )
    await bumpCounters([recordCounterKey(input.ref)], 1, tx)
  }, TX_OPTIONS)
}

/** "Ask client": the deviations wait on one #7 question in the client's thread (Draft and ask). */
export async function askClientAboutDeviations(
  input: { ref: string; ids: readonly string[] },
  who: { id: string }
): Promise<{ queued: boolean }> {
  if (!input.ids.length) throw new SafeError('Choose a deviation to ask about.')
  const rows = await own(input.ids, input.ref)
  for (const d of rows)
    if (d.status !== 'ask_client')
      await setDeviationStatus({ ref: input.ref, id: d.id, status: 'ask_client' }, who)
  const nos = [...new Set(rows.map((r) => r.enquiryLine.no))].sort((a, b) => a - b)
  const queued = await requestActionQuietly({
    actionKey: 'ask_client_questions',
    subjectType: 'enquiry',
    subjectId: rows[0]!.enquiryLine.enquiryId,
    enquiryId: rows[0]!.enquiryLine.enquiryId,
    trigger: 'person',
    origin: 'live',
    sourceVersion: `deviation:${nos.join('.')}@${Date.now()}`,
    requestedById: who.id,
  })
  return { queued }
}

/** The accepted deviations as the quotation prints them, in line order (S17 snapshots it at approval). */
export async function renderDeviationList(enquiryId: string): Promise<string[]> {
  const rows = await opsDb.deviation.findMany({
    where: { enquiryLine: { enquiryId }, status: 'accepted' },
    orderBy: [{ enquiryLine: { no: 'asc' } }, { createdAt: 'asc' }],
    select: {
      printText: true,
      field: true,
      asked: true,
      offered: true,
      enquiryLine: { select: { no: true } },
    },
  })
  return rows.map(
    (r) => r.printText ?? defaultPrintText(r.enquiryLine.no, r.field, r.asked, r.offered)
  )
}
