import { opsDb } from '@indus/ops-db'
import {
  seedCompareWorld,
  seedNoSourceLine,
  type CompareWorld,
} from '../../src/server/quotes/testing/compare-seed'

/**
 * S16 e2e and parity world (run in its own process by run-step): four suppliers, three currencies, landed; with
 * `picks`, the Assistant's pick accepted on every quoted line and one person's override, like board 148.
 */
export type CompareWorldOut = CompareWorld & { noSourceNo: number | null }

export async function buildCompareWorld(input: {
  tag: string
  ref: string
  picks?: boolean
}): Promise<CompareWorld> {
  const w = await seedCompareWorld(opsDb, { tag: input.tag, ref: input.ref })
  if (input.picks) {
    const { acceptPick, pickCell } = await import('../../src/server/quotes/selection')
    const { getCompare } = await import('../../src/data/compare')
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    const c = (await getCompare(input.ref, { role: 'owner' }, 'landed_aed'))!
    for (const r of c.rows)
      if (r.pick.accept)
        await acceptPick(
          {
            ref: input.ref,
            enquiryLineId: r.lineId,
            supplierQuoteLineId: r.pick.accept.quoteLineId,
          },
          owner
        )
    await pickCell(
      {
        enquiryLineId: w.lineIds[2]!,
        supplierQuoteLineId: w.cell['2:0']!,
        reason: 'Client prefers this make',
      },
      owner
    )
    // Board 150: the alternative make on the last line, accepted.
    const { setDeviationStatus } = await import('../../src/server/quotes/deviations')
    const dev = await opsDb.deviation.findFirst({
      where: { enquiryLineId: w.lineIds[3]! },
      select: { id: true },
    })
    if (dev) await setDeviationStatus({ ref: input.ref, id: dev.id, status: 'accepted' }, owner)
  }
  let noSourceNo: number | null = null
  if (input.noSource) noSourceNo = (await seedNoSourceLine(opsDb, w)).no
  if (input.lesson) {
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
    await opsDb.lesson.create({
      data: {
        scope: 'supplier',
        companyId: w.supplierIds[0]!,
        text: 'Trims came three weeks late last time; check the promised date',
        savedById: owner.id,
      },
    })
  }
  return { ...w, noSourceNo }
}
