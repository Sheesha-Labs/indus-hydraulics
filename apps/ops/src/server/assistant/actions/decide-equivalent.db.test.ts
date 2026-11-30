import { opsDb } from '@indus/ops-db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'
import {
  seedCoverage,
  seedEquivalenceCard,
  type ResearchSeed,
} from '../../sourcing/testing/research-seed'

/**
 * S13-T06 on the local database: the equivalents decision writes the line's policy and "do not offer" list and the
 * part relations (not_equivalent, accepted, research; stored once per pair with partAId < partBId); Undo puts the
 * line back; the RFQ lines print the decision.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const TAG = `s13q${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('decide_equivalent · local database', () => {
  let seed: ResearchSeed
  let card: Awaited<ReturnType<typeof seedEquivalenceCard>>
  let def: typeof import('./decide-equivalent').default
  let ownerId = ''

  beforeAll(async () => {
    await import('.')
    def = (await import('./decide-equivalent')).default
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    seed = await seedCoverage(opsDb, { tag: TAG, ref: `ENQ-2090-${String(Date.now()).slice(-6)}` })
    card = await seedEquivalenceCard(opsDb, seed, { tag: TAG })
  })

  afterAll(async () => {
    await opsDb.$disconnect()
  })

  it('Exact brand only: policy, do-not-offer list, part relations, then Undo', async () => {
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: card.actionId },
      select: { output: true },
    })
    const out = a.output as never
    const v = { out, checks: [], confidence: 'likely' as const }
    await opsDb.$transaction((tx) =>
      def.effect(tx, v, {
        actionId: card.actionId,
        ref: card.ref,
        request: {
          actionKey: 'decide_equivalent',
          subjectType: 'enquiry_line',
          subjectId: card.lineId,
          enquiryId: seed.enquiryId,
          trigger: 'test',
          origin: 'live',
          sourceVersion: TAG,
        },
        level: 'draft_and_ask',
        chosenOption: 'exact',
        decidedById: ownerId,
      })
    )
    const line = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: card.lineId },
      select: {
        equivalentsPolicy: true,
        doNotOfferPartNos: true,
        equivalentsDecidedById: true,
        partId: true,
      },
    })
    expect(line.equivalentsPolicy).toBe('exact_only')
    expect(line.equivalentsDecidedById).toBe(ownerId)
    expect(line.doNotOfferPartNos).toContain('XCKJ110541H29')
    expect(line.doNotOfferPartNos).toContain('XCKJ10541')

    const rel = await opsDb.partEquivalence.findMany({
      where: { OR: [{ partAId: line.partId! }, { partBId: line.partId! }] },
      select: { partAId: true, partBId: true, relation: true, status: true, source: true },
    })
    expect(rel.length).toBeGreaterThanOrEqual(2)
    for (const r of rel) {
      expect(r).toMatchObject({
        relation: 'not_equivalent',
        status: 'accepted',
        source: 'research',
      })
      expect(r.partAId < r.partBId).toBe(true)
    }

    await opsDb.$transaction((tx) => def.undo!(tx, { id: card.actionId, output: out }))
    const back = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: card.lineId },
      select: { equivalentsPolicy: true, doNotOfferPartNos: true },
    })
    expect(back).toEqual({ equivalentsPolicy: 'unknown', doNotOfferPartNos: [] })
  })

  it('Ask the client changes nothing on the line and asks #7 for it', async () => {
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: card.actionId },
      select: { output: true },
    })
    const r = await opsDb.$transaction((tx) =>
      def.effect(
        tx,
        { out: a.output as never, checks: [], confidence: 'likely' },
        {
          actionId: card.actionId,
          ref: card.ref,
          request: {
            actionKey: 'decide_equivalent',
            subjectType: 'enquiry_line',
            subjectId: card.lineId,
            enquiryId: seed.enquiryId,
            trigger: 'test',
            origin: 'live',
            sourceVersion: TAG,
          },
          level: 'draft_and_ask',
          chosenOption: 'ask_client',
          decidedById: ownerId,
        }
      )
    )
    expect(r.emit?.[0]?.name).toBe('ops/action.requested')
    expect(r.emit?.[0]?.data.actionKey).toBe('ask_client_questions')
    const line = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: card.lineId },
      select: { equivalentsPolicy: true },
    })
    expect(line.equivalentsPolicy).toBe('unknown')
  })
})
