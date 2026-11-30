import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import type { StructuredResult } from '@indus/ops-ai'
import type { IdentifierFindings } from '../assistant/prompts/identifier-check.v1'
import { localDatabaseUrl, memoryStorage } from '../mail-send/testing/fixture'
import { seedGroups, seedSourcing, type SourcingSeed } from './testing/sourcing-seed'

/**
 * RFQ drafting on the local database (S12-T04): the lines are written as sent (client codes replaced by our refs),
 * one A4 RFQ is issued for the ref and attached to every supplier's draft, each draft is an outbound row from the
 * supplier mailbox with Cc to the client mailbox, reply-by is set (+1 working day for the Chinese maker), the
 * opener is generic when nothing can be cited, and every draft carries an identifier check of its exact bytes.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const TAG = `s12d${Date.now().toString(36)}`
const clearModel = async (): Promise<StructuredResult<IdentifierFindings>> => ({
  ok: true,
  value: { findings: [] },
  usage: {} as never,
  costUsd: '0',
  stopReason: 'end_turn',
  model: 'claude-sonnet-5-5',
  attempts: 1,
  callIds: [],
})

describe.skipIf(!DB_URL)('RFQ drafts · local database', () => {
  let draft: typeof import('./draft-rfq')
  let shortlist: typeof import('./shortlist')
  let storage: typeof import('../storage/storage')
  let seed: SourcingSeed
  let rfqId = ''
  let ownerId = ''
  const objects = new Map<string, Uint8Array>()

  beforeAll(async () => {
    storage = await import('../storage/storage')
    storage.setStorageForTests(memoryStorage(objects))
    draft = await import('./draft-rfq')
    shortlist = await import('./shortlist')
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    seed = await seedSourcing(opsDb, { tag: TAG, ref: `ENQ-2091-${String(Date.now()).slice(-6)}` })
    // A client item code on line 1, to be replaced by our ref in what is sent.
    await opsDb.enquiryLine.updateMany({
      where: { enquiryId: seed.enquiryId, no: 1 },
      data: {
        clientItemCode: `SC-ITEM-${TAG}`,
        description: `6316-C3 deep groove ball, item SC-ITEM-${TAG}`,
      },
    })
    const groups = await seedGroups(opsDb, seed)
    rfqId = groups.find((g) => g.name === 'Bearings')!.rfqId
    for (const id of seed.supplierIds.slice(0, 3))
      await shortlist.addRecipient({ rfqId, supplierId: id, user: { id: ownerId } })
    await opsDb.supplierRfq.update({ where: { id: rfqId }, data: { attachPdf: true } })
  })

  afterAll(async () => {
    storage.setStorageForTests(null)
    await opsDb.$disconnect()
  })

  it('drafts one email per supplier with the RFQ PDF, reply-by, opener and a stored identifier check', async () => {
    const out = await draft.prepareRfqDrafts(
      rfqId,
      { kind: 'user', id: ownerId },
      new Date('2026-11-23T05:00:00Z'),
      {
        model: clearModel,
      }
    )
    expect(out.drafts).toHaveLength(3)
    expect(out.drafts.every((d) => d.passed && d.openerGeneric)).toBe(true)

    const lines = await opsDb.supplierRfqLine.findMany({
      where: { rfqId },
      orderBy: { position: 'asc' },
      select: { sentDescription: true },
    })
    expect(lines[0]!.sentDescription).not.toContain(`SC-ITEM-${TAG}`)
    expect(lines[0]!.sentDescription).toMatch(/item \d{4}-01$/)

    const rfq = await opsDb.supplierRfq.findUniqueOrThrow({
      where: { id: rfqId },
      select: { status: true, rfqDocumentId: true, ref: true },
    })
    expect(rfq.status).toBe('draft')
    expect(rfq.rfqDocumentId).not.toBeNull()

    const rows = await opsDb.outboundEmail.findMany({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: { in: out.drafts.map((d) => d.recipientId) },
      },
      select: {
        status: true,
        kind: true,
        subject: true,
        bodyText: true,
        ccAddresses: true,
        identifierCheck: true,
        mailbox: { select: { role: true } },
        attachments: { select: { filename: true } },
      },
    })
    expect(rows).toHaveLength(3)
    for (const r of rows) {
      expect(r).toMatchObject({
        status: 'draft',
        kind: 'supplier_rfq',
        mailbox: { role: 'supplier' },
      })
      expect(r.subject).toContain(rfq.ref)
      expect(r.bodyText).toContain(
        'We are an industrial and oilfield equipment supplier based in Dubai.'
      )
      expect(r.bodyText).not.toContain(`SC-ITEM-${TAG}`)
      expect(r.attachments.map((a) => a.filename)).toEqual([expect.stringContaining(rfq.ref)])
      expect((r.identifierCheck as { passed: boolean; runId: string }).passed).toBe(true)
    }

    // Reply-by: Mon 23 Nov + 3 UAE working days, one more for the Chinese maker (seed order AE, JP, CN).
    const recips = await opsDb.supplierRfqRecipient.findMany({
      where: { rfqId },
      select: { replyBy: true, supplier: { select: { country: true } } },
    })
    const by = (c: string) =>
      recips
        .find((r) => r.supplier.country === c)!
        .replyBy!.toISOString()
        .slice(0, 10)
    expect(by('CN') > by('AE')).toBe(true)
    expect(by('JP') > by('AE')).toBe(true)

    // A second draft run updates the same rows and issues no second PDF.
    await draft.prepareRfqDrafts(
      rfqId,
      { kind: 'user', id: ownerId },
      new Date('2026-11-23T05:00:00Z'),
      { model: clearModel }
    )
    expect(
      await opsDb.outboundEmail.count({
        where: {
          subjectType: 'supplier_rfq_recipient',
          subjectId: { in: out.drafts.map((d) => d.recipientId) },
        },
      })
    ).toBe(3)
    expect(await opsDb.document.count({ where: { kind: 'supplier_rfq', number: rfq.ref } })).toBe(1)
  })

  it('an edit with a client name re-runs the check and fails it; target price is refused on round 1', async () => {
    const r = await opsDb.supplierRfqRecipient.findFirstOrThrow({
      where: { rfqId },
      select: { id: true },
    })
    const client = await opsDb.company.findUniqueOrThrow({
      where: { id: seed.clientId },
      select: { name: true },
    })
    const res = await draft.updateRfqDraft({
      recipientId: r.id,
      subject: 'RFQ',
      bodyText: `Please quote, this is for ${client.name}.`,
      user: { id: ownerId },
    })
    expect(res.passed).toBe(false)
    expect(res.reason).toContain('client name')
    await expect(
      draft.setRfqOptions({ rfqId, options: { showTargetPrice: true }, user: { id: ownerId } })
    ).rejects.toThrow(/never shown on the first round/)
    await expect(
      draft.setRfqOptions({ rfqId, options: { askValidityDays: 10 }, user: { id: ownerId } })
    ).rejects.toThrow(/at least 45 days/)
  })
})
