import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'

/**
 * Review decisions that are not an accept (S20-T05): keep two look-alike companies separate (recorded on both, so a
 * re-run does not propose the pair again), and a person's fix to a pending candidate (a status, an unlinked
 * quotation) written into its payload before it is accepted.
 */
export async function keepSeparate(a: string, b: string): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const c = await tx.importCandidate.findUnique({ where: { id: x }, select: { flags: true } })
      const flags = (c?.flags as { separateFrom?: string[] } | null) ?? {}
      await tx.importCandidate.update({
        where: { id: x },
        data: {
          flags: {
            ...flags,
            separateFrom: [...new Set([...(flags.separateFrom ?? []), y])],
          } as Prisma.InputJsonValue,
        },
      })
    }
  })
}

export async function setCandidateChoice(
  id: string,
  patch: Record<string, unknown>
): Promise<void> {
  const c = await opsDb.importCandidate.findUnique({
    where: { id },
    select: { payload: true, status: true },
  })
  if (!c || c.status !== 'pending') throw new SafeError('Someone already decided this record.')
  await opsDb.importCandidate.update({
    where: { id },
    data: { payload: { ...(c.payload as object), ...patch } as Prisma.InputJsonValue },
  })
}

/** Sure companies not yet decided: enquiries wait for them (board 118 before 119). */
export async function sureCompaniesWaiting(jobId: string): Promise<number> {
  return opsDb.importCandidate.count({
    where: { jobId, entity: 'company', status: 'pending', confidence: 'sure' },
  })
}

/** Board 120 "Same part?": merge as equivalent, or keep separate (the flag is cleared either way). */
export async function mergePartsAsEquivalent(
  candidateId: string,
  a: string,
  b: string,
  merge: boolean
) {
  const { mergeAsEquivalent } = await import('./materialise/part')
  return opsDb.$transaction(async (tx) => {
    const c = await tx.importCandidate.findUnique({
      where: { id: candidateId },
      select: { flags: true },
    })
    const flags = (c?.flags as { ask?: string[] } | null) ?? {}
    await tx.importCandidate.update({
      where: { id: candidateId },
      data: {
        flags: {
          ...flags,
          ask: (flags.ask ?? []).filter((x) => x !== 'same_part'),
          samePart: merge ? 'merged' : 'separate',
        } as Prisma.InputJsonValue,
      },
    })
    return merge ? { merged: true, ...(await mergeAsEquivalent(tx, a, b)) } : { merged: false }
  })
}
