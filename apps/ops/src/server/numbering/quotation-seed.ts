import 'server-only'
import { createHash } from 'node:crypto'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { cutoverSubjectId } from '../settings/cutover'
import { settingSubjectId } from '../settings/subject-id'

/**
 * Seeding INDUS/Q (S21-T03, ADR-15, C4; boards 214 and 237 step 2). The Owner confirms the next number with the
 * evidence in front of them: the highest INDUS/Q seen in sales@ and purchase@ sent mail, in Zoho estimates, in the
 * website admin (read live) and in Operations' own issued numbers. The seed:
 *   - is refused unless the old admin's allocators are frozen (ops.legacy_numbering_frozen()), so two allocators
 *     never run at once;
 *   - re-reads the evidence inside its transaction and refuses when it changed since the dialog opened (the hash)
 *     or when any source now holds a number at or above the proposed next;
 *   - calls ops.seed_number_sequence('quotation', next, evidence) and marks cutover step 2 done and signed off.
 * The value is never committed to the repository: no migration seeds INDUS/Q.
 */
export const QUOTATION_KEY = 'quotation'

type Tx = Prisma.TransactionClient
export type QuotationEvidenceSource = 'gmail_sent' | 'zoho' | 'legacy_admin' | 'issued'
export interface QuotationEvidence {
  perSource: Array<{
    source: QuotationEvidenceSource
    max: number | null
    formatted: string | null
    at: string | null
    ref: string | null
  }>
  max: number
  proposed: number
  hash: string
  frozen: boolean
}

const fmt = (n: number | null) => (n ? `INDUS/Q${n}` : null)

export async function quotationEvidence(db: Tx | typeof opsDb = opsDb): Promise<QuotationEvidence> {
  const [obs, issued, legacy, frozen] = await Promise.all([
    db.externalNumberObservation.findMany({
      where: { sequenceKey: QUOTATION_KEY, source: { in: ['gmail_sent', 'zoho'] } },
      orderBy: { value: 'desc' },
      distinct: ['source'],
      select: { source: true, value: true, observedAt: true, sourceRef: true },
    }),
    db.issuedNumber.aggregate({ where: { sequenceKey: QUOTATION_KEY }, _max: { value: true } }),
    db.$queryRaw<Array<{ n: number | null }>>`SELECT ops.legacy_quote_number_max() AS n`,
    db.$queryRaw<Array<{ f: boolean }>>`SELECT ops.legacy_numbering_frozen() AS f`,
  ])
  const pick = (source: 'gmail_sent' | 'zoho') => {
    const o = obs.find((x) => x.source === source)
    const max = o ? Number(o.value) : null
    return {
      source,
      max,
      formatted: fmt(max),
      at: o?.observedAt.toISOString() ?? null,
      ref: o?.sourceRef ?? null,
    }
  }
  const legacyMax = Number(legacy[0]?.n ?? 0) || null
  const issuedMax = issued._max.value != null ? Number(issued._max.value) : null
  const perSource: QuotationEvidence['perSource'] = [
    pick('gmail_sent'),
    pick('zoho'),
    {
      source: 'legacy_admin',
      max: legacyMax,
      formatted: fmt(legacyMax),
      at: null,
      ref: 'public.quotes',
    },
    { source: 'issued', max: issuedMax, formatted: fmt(issuedMax), at: null, ref: null },
  ]
  const max = Math.max(0, ...perSource.map((s) => s.max ?? 0))
  return {
    perSource,
    max,
    proposed: max + 1,
    hash: evidenceHash(perSource),
    frozen: frozen[0]?.f === true,
  }
}

/** The hash the dialog carries: the highest number per source, in a fixed order. Dates and refs do not count. */
export function evidenceHash(perSource: QuotationEvidence['perSource']): string {
  const canon = perSource
    .map((s) => `${s.source}=${s.max ?? 0}`)
    .sort()
    .join(';')
  return createHash('sha256').update(canon).digest('hex').slice(0, 32)
}

export async function seedQuotationSequence(
  actor: { id: string; role: string },
  input: { next: number; evidenceHash: string },
  db: typeof opsDb = opsDb,
  now = new Date()
): Promise<{ formatted: string }> {
  if (actor.role !== 'owner') throw new SafeError('Only the Owner confirms the next INDUS/Q.')
  if (!Number.isInteger(input.next) || input.next < 1) throw new SafeError('Give a whole number.')
  return db.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    // One seed at a time: the sequence row is the lock.
    await tx.$queryRaw`SELECT key FROM ops.number_sequence WHERE key = ${QUOTATION_KEY} FOR UPDATE`
    const seq = await tx.numberSequence.findUniqueOrThrow({ where: { key: QUOTATION_KEY } })
    if (seq.seededAt)
      throw new SafeError('INDUS/Q is already seeded. Change it only through the continuity check.')
    const ev = await quotationEvidence(tx)
    if (!ev.frozen)
      throw new SafeError(
        'The website admin can still issue INDUS/Q numbers. Apply the freeze (cutover step 2) before confirming the next number.'
      )
    if (ev.hash !== input.evidenceHash)
      throw new SafeError(
        'The evidence changed since you opened this. Open it again and check the numbers.'
      )
    const clash = ev.perSource.find((s) => (s.max ?? 0) >= input.next)
    if (clash) throw new SafeError(`${clash.formatted} has already been used; start above it.`)
    const formatted = `INDUS/Q${input.next}`
    const evidence = {
      perSource: ev.perSource.map((s) => ({ source: s.source, max: s.max, at: s.at, ref: s.ref })),
      proposed: ev.proposed,
      confirmed: input.next,
      hash: ev.hash,
    }
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: actor.id },
        subjectType: 'settings',
        subjectId: settingSubjectId(`number_sequence.${QUOTATION_KEY}`),
        changes: [
          {
            field: `number_sequence.${QUOTATION_KEY}.seed`,
            before: null,
            after: { next: input.next, formatted, scope: '' },
            kind: 'settings',
          },
        ],
        note: `INDUS/Q continues at ${formatted} (highest seen ${fmt(ev.max) ?? 'none'})`,
      },
      async (t) => {
        await t.$executeRaw`SELECT ops.seed_number_sequence(${QUOTATION_KEY}, ${BigInt(input.next)}, ${JSON.stringify(evidence)}::jsonb, '', ${actor.id}::uuid)`
        await t.numberSequence.update({
          where: { key: QUOTATION_KEY },
          data: { continuityStatus: 'not_checked' },
        })
      }
    )
    // Cutover step 2: done and signed off by the Owner, with the seed as its evidence.
    const step = await tx.checklistItem.findUnique({
      where: { checklist_key: { checklist: 'cutover', key: 'numbering' } },
    })
    if (step && step.status !== 'done') {
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: actor.id },
          subjectType: 'settings',
          subjectId: cutoverSubjectId('numbering'),
          changes: [
            {
              field: 'cutover.numbering.status',
              before: step.status,
              after: 'done',
              kind: 'status',
            },
          ],
          note: `Cutover step 2 done: INDUS/Q next number confirmed at ${formatted}`,
        },
        (t) =>
          t.checklistItem.update({
            where: { id: step.id },
            data: {
              status: 'done',
              startedAt: step.startedAt ?? now,
              doneById: actor.id,
              doneAt: now,
              signedOffById: actor.id,
              signedOffAt: now,
              evidence: {
                note: `Next INDUS/Q confirmed at ${formatted}; highest seen ${fmt(ev.max) ?? 'none'}.`,
                links: [
                  { label: 'Settings › Numbering', href: '/settings/numbering?key=quotation' },
                ],
              } as Prisma.InputJsonValue,
            },
          })
      )
    }
    return { formatted }
  })
}
