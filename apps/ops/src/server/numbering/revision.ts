import 'server-only'
import { revisedNumber } from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import type { NumberTx } from './allocate'

/**
 * A quotation revision's number (S23-T02, ADR-15): the base number of R1 with the sequence's revision pattern,
 * INDUS/Q<base>-R<n>. Allocated in the approval transaction like a base number and recorded in issued_number
 * (scope `rev:<base>`, value n), so a clash with an issued number or one seen outside Ops refuses, and an Undo
 * releases it with the same release() as a base number (the next approval of that revision takes it again).
 */
type Db = Pick<Prisma.TransactionClient, '$queryRaw'>

/** The base as printed (INDUS/Q26941) and the revision pattern, from the sequence. */
export async function revisionParts(
  db: Db,
  base: number
): Promise<{ baseFormatted: string; revisionPattern: string | null }> {
  const [row] = await db.$queryRaw<Array<{ f: string; rp: string | null }>>`
    SELECT ops.format_number(s."pattern", ${base}::bigint, '', s."scopeKind", s."padTo") AS f,
           s."revisionPattern" AS rp
      FROM ops.number_sequence s WHERE s."key" = 'quotation'`
  if (!row) throw new Error('the quotation sequence is missing')
  return { baseFormatted: row.f, revisionPattern: row.rp }
}

/** The number a revision will take (shown on the draft and the send card). */
export async function revisionNumberPreview(
  db: Db,
  base: number,
  revision: number
): Promise<string> {
  const p = await revisionParts(db, base)
  return revisedNumber(p.baseFormatted, revision, p.revisionPattern)
}

export async function allocateRevision(
  tx: NumberTx,
  i: { base: number; revision: number; quotationId: string }
): Promise<{ value: bigint; formatted: string }> {
  if (i.revision < 2) throw new Error('R1 carries the base number')
  const p = await revisionParts(tx, i.base)
  const formatted = revisedNumber(p.baseFormatted, i.revision, p.revisionPattern)
  const scope = `rev:${i.base}`
  const [seen] = await tx.$queryRaw<Array<{ n: bigint }>>`
    SELECT count(*)::bigint AS n FROM ops.external_number_observation o
     WHERE o."sequenceKey" = 'quotation' AND o."formatted" = ${formatted}`
  if (seen && seen.n > 0n)
    throw new SafeError(
      `${formatted} was already used outside Operations; check Settings › Numbering.`
    )
  const [prior] = await tx.$queryRaw<
    Array<{ id: string; status: string; recordId: string | null }>
  >`
    SELECT id::text, status::text, "recordId"::text FROM ops.issued_number
     WHERE "sequenceKey" = 'quotation' AND "formatted" = ${formatted} FOR UPDATE`
  if (prior && prior.status !== 'released' && prior.recordId !== i.quotationId)
    throw new SafeError(`${formatted} is already issued; another revision holds it.`)
  if (prior)
    await tx.$executeRaw`
      UPDATE ops.issued_number SET status = 'issued', "recordType" = 'quotation',
             "recordId" = ${i.quotationId}::uuid, "issuedAt" = now(), "releasedAt" = NULL
       WHERE id = ${prior.id}::uuid`
  else
    await tx.$executeRaw`
      INSERT INTO ops.issued_number ("sequenceKey", scope, value, formatted, status, "recordType", "recordId")
      VALUES ('quotation', ${scope}, ${i.revision}::bigint, ${formatted}, 'issued', 'quotation', ${i.quotationId}::uuid)`
  return { value: BigInt(i.revision), formatted }
}
