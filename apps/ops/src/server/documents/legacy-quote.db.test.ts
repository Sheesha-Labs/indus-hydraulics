import { createHmac, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Old website quotation links on the local database (S21-T07): the website's token verifies with
 * QUOTE_TOKEN_SECRET; the RFQ code finds the enquiry the history import brought in, its latest imported
 * quotation and the stored PDF; a newer quotation issued by Operations marks it replaced.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const SECRET = 'website-quote-secret-local-tests'
process.env.QUOTE_TOKEN_SECRET = SECRET
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.9' }),
}))

const { findLegacyQuotation, verifyLegacyLink, recordLegacyOpen } = await import('./legacy-quote')

const b64url = (b: Buffer) =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const sign = (rfq: string, exp = Date.now() + 86_400_000) => {
  const payload = b64url(Buffer.from(JSON.stringify({ typ: 'quote', rfq, exp })))
  return `${payload}.${b64url(createHmac('sha256', SECRET).update(payload).digest())}`
}

describe.skipIf(!DB_URL)('legacy quotation links · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = Date.now().toString().slice(-6)
  const code = `RFQ-2031-${stamp}`
  const fileId = randomUUID()
  let jobId = ''
  let enquiryId = ''
  const quotationIds: string[] = []

  beforeAll(async () => {
    const owner = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    enquiryId = (await opsDb.enquiry.findFirstOrThrow({ select: { id: true } })).id
    jobId = (
      await opsDb.importJob.create({
        data: {
          sources: ['legacy_admin'],
          budgetUsd: 1,
          status: 'finished',
          createdById: owner.id,
        },
        select: { id: true },
      })
    ).id
    const q = await opsDb.quotation.create({
      data: {
        enquiryId,
        number: `INDUS/Q7${stamp}`,
        currency: 'AED',
        vatTreatment: 'local_standard',
        status: 'sent',
        origin: 'legacy_admin',
      },
      select: { id: true },
    })
    quotationIds.push(q.id)
    await opsDb.importCandidate.createMany({
      data: [
        {
          jobId,
          entity: 'enquiry',
          sourceSystem: 'legacy_admin',
          sourceKey: `rfqs:${stamp}`,
          payload: {},
          evidence: { sources: ['old_admin'], code },
          confidence: 'sure',
          status: 'accepted',
          targetId: enquiryId,
        },
        {
          jobId,
          entity: 'quotation',
          sourceSystem: 'legacy_admin',
          sourceKey: `quotes:${stamp}`,
          payload: { documentFileId: fileId },
          confidence: 'sure',
          status: 'accepted',
          targetId: q.id,
        },
      ],
    })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" = ANY($1::uuid[])`,
        quotationIds
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.quotation WHERE id = ANY($1::uuid[])`,
        quotationIds
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.import_job WHERE id = $1::uuid`, jobId)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('verifies the website token for its code only', () => {
    expect(verifyLegacyLink(sign(code), code)).toEqual({ ok: true })
    expect(verifyLegacyLink(sign(code), `${code}9`)).toEqual({ ok: false, reason: 'wrong_code' })
    expect(verifyLegacyLink(sign(code, Date.now() - 1), code)).toEqual({
      ok: false,
      reason: 'expired',
    })
  })

  it('finds the imported quotation and its PDF, and records the open', async () => {
    const q = await findLegacyQuotation(code)
    expect(q).toMatchObject({
      quotationId: quotationIds[0],
      number: `INDUS/Q7${stamp}`,
      pdfFileId: fileId,
      replacedBy: null,
    })
    await recordLegacyOpen(q!, 'page')
    expect(
      await opsDb.activityEvent.count({
        where: { subjectId: quotationIds[0]!, field: 'legacy_link_opened' },
      })
    ).toBe(1)
    expect(await findLegacyQuotation('RFQ-2031-000000')).toBeNull()
  })

  it('shows a newer Operations quotation as the replacement', async () => {
    const newer = await opsDb.quotation.create({
      data: {
        enquiryId,
        number: `INDUS/Q6${stamp}`,
        currency: 'AED',
        vatTreatment: 'local_standard',
        status: 'sent',
      },
      select: { id: true },
    })
    quotationIds.push(newer.id)
    expect((await findLegacyQuotation(code))?.replacedBy).toEqual({ number: `INDUS/Q6${stamp}` })
  })
})
