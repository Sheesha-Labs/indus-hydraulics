import { afterAll, describe, expect, it } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S13-T00 on the local database: one sweep per (run, trade group, region) is enforced by the database, recording
 * the same candidate twice in a sweep (any letter case) keeps one row, and a not-suitable candidate must say why.
 */
const DB_URL = localDatabaseUrl()
const TAG = `s13s${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('research schema · local database', () => {
  afterAll(async () => {
    await opsDb.$disconnect()
  })

  async function world() {
    const e = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2097-${String(Date.now()).slice(-6)}`,
        title: `Penetrators ${TAG}`,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'sourcing',
      },
      select: { id: true },
    })
    const g = await opsDb.tradeGroup.create({
      data: { enquiryId: e.id, name: 'Wellhead penetrators' },
      select: { id: true },
    })
    const run = await opsDb.researchRun.create({
      data: { enquiryId: e.id, briefs: [], regionsOrder: ['uae'], capUsd: 5, groupIds: [g.id] },
      select: { id: true },
    })
    return { enquiryId: e.id, groupId: g.id, runId: run.id }
  }

  it('one sweep per run, group and region', async () => {
    const w = await world()
    const row = {
      runId: w.runId,
      enquiryId: w.enquiryId,
      tradeGroupId: w.groupId,
      region: 'uae',
      subCapUsd: 0.5,
    }
    await opsDb.researchSweep.create({ data: row })
    await expect(opsDb.researchSweep.create({ data: row })).rejects.toMatchObject({ code: 'P2002' })
    await opsDb.researchSweep.create({ data: { ...row, region: 'gcc' } })
    expect(await opsDb.researchSweep.count({ where: { runId: w.runId } })).toBe(2)
  })

  it('an unknown region is refused', async () => {
    const w = await world()
    await expect(
      opsDb.researchSweep.create({
        data: {
          runId: w.runId,
          enquiryId: w.enquiryId,
          tradeGroupId: w.groupId,
          region: 'europe',
          subCapUsd: 0.5,
        },
      })
    ).rejects.toThrow()
  })

  it('the same candidate twice in a sweep is one row', async () => {
    const w = await world()
    const sweep = await opsDb.researchSweep.create({
      data: {
        runId: w.runId,
        enquiryId: w.enquiryId,
        tradeGroupId: w.groupId,
        region: 'uae',
        subCapUsd: 0.5,
      },
      select: { id: true },
    })
    const base = { runId: w.runId, tradeGroupId: w.groupId, sweepId: sweep.id, contacts: [] }
    await opsDb.researchCandidate.createMany({
      data: [{ ...base, name: 'Example Downhole Supplies' }],
      skipDuplicates: true,
    })
    await opsDb.researchCandidate.createMany({
      data: [{ ...base, name: 'EXAMPLE DOWNHOLE SUPPLIES' }],
      skipDuplicates: true,
    })
    expect(await opsDb.researchCandidate.count({ where: { sweepId: sweep.id } })).toBe(1)
  })

  it('a not-suitable candidate must say why', async () => {
    const w = await world()
    const c = await opsDb.researchCandidate.create({
      data: { runId: w.runId, tradeGroupId: w.groupId, name: 'Example Rig Parts', contacts: [] },
      select: { id: true },
    })
    await expect(
      opsDb.researchCandidate.update({ where: { id: c.id }, data: { status: 'not_suitable' } })
    ).rejects.toThrow()
    await opsDb.researchCandidate.update({
      where: { id: c.id },
      data: { status: 'not_suitable', notSuitableReason: 'Lists no penetrators' },
    })
  })
})
