import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * S20-T05 materialisers on the local database:
 *   company    Sure in bulk → company + contacts + one imported_record each; an existing company with the domain is
 *              reused (never recorded, so undo can never delete it); merge keeps the other as alias and domain;
 *              a forwarder gets a supplier profile of type forwarder; "Not a company?" asks for a choice
 *   enquiry    refused until its client is accepted; stage from the status (No reply → closed, other, note); lines;
 *              a fixed status is used; the ref keeps a legacy ENQ code or takes the reserved block
 *   quotation  number verbatim, base and revision parsed, origin set; a first issue is an issued_number, a revision
 *              is not; an orphan kept without an enquiry gets a closed placeholder enquiry
 *   directory  a principal from a directory list sets the supplier profile type and fills an existing company's
 *              blanks (never overwrites); a forwarder is isForwarder (2026-12-05)
 *   run again  an enquiry a later job proposes again becomes the record the first made (never a duplicate);
 *              accepting an enquiry accepts the quotation board 119 shows on its row (2026-12-05)
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../../inngest/emit', () => ({
  emitEvent: async () => true,
  emitEventOrThrow: async () => undefined,
}))

const { opsDb, PrismaClient } = await import('@indus/ops-db')
const su = new PrismaClient({ datasourceUrl: SUPER })
await import('./index')
const cand = await import('../candidates')
const svc = await import('../service')
const review = await import('../review')

const TAG = `mat${Date.now()}`
const Q = (n: number) => `INDUS/Q${98_000_000 + n}`

describe.skipIf(!DB_URL)('history import materialisers · local database', () => {
  let userId: string
  let jobId: string
  let existingId: string
  let job2 = ''
  let fillId = ''

  beforeAll(async () => {
    userId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    jobId = (
      await svc.createImportJob({
        sources: ['gmail_sales', 'legacy_admin', 'zoho_books'],
        monthsBack: 24,
        userId,
      })
    ).id
    existingId = (
      await opsDb.company.create({
        data: {
          name: `Existing ${TAG}`,
          isSupplier: true,
          primaryDomain: `${TAG}.existing.example`,
          domains: [`${TAG}.existing.example`],
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const recs = await t.importedRecord.findMany({
        where: { jobId },
        select: { recordType: true, recordId: true },
      })
      const ids = (type: string) => recs.filter((r) => r.recordType === type).map((r) => r.recordId)
      await t.issuedNumber.deleteMany({ where: { formatted: { startsWith: 'INDUS/Q98' } } })
      await t.quotationLine.deleteMany({ where: { quotationId: { in: ids('quotation') } } })
      await t.quotation.deleteMany({ where: { id: { in: ids('quotation') } } })
      await t.enquiryLine.deleteMany({ where: { enquiryId: { in: ids('enquiry') } } })
      await t.enquiry.deleteMany({ where: { id: { in: ids('enquiry') } } })
      const extra = [existingId, fillId].filter(Boolean)
      await t.contact.deleteMany({ where: { companyId: { in: [...ids('company'), ...extra] } } })
      await t.supplierProfile.deleteMany({
        where: { companyId: { in: [...ids('company'), ...extra] } },
      })
      await t.company.deleteMany({ where: { id: { in: [...ids('company'), ...extra] } } })
      await t.importedRecord.deleteMany({ where: { jobId } })
      await t.importCandidate.deleteMany({
        where: { jobId: { in: [jobId, job2].filter(Boolean) } },
      })
      await t.importJob.deleteMany({ where: { id: { in: [jobId, job2].filter(Boolean) } } })
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const company = (
    key: string,
    payload: Record<string, unknown>,
    confidence: 'sure' | 'likely' | 'unsure' = 'sure',
    source: 'gmail_sales' | 'legacy_admin' | 'zoho_books' = 'gmail_sales'
  ) =>
    cand.upsertCandidate({
      jobId,
      entity: 'company',
      sourceSystem: source,
      sourceKey: key,
      payload: { domains: [], contacts: [], ...payload } as never,
      confidence,
    })

  it('companies: created with contacts and provenance; an existing one reused and never recorded; merge; forwarder', async () => {
    const a = await company(`domain:${TAG}.client.example`, {
      name: 'Sample Client',
      type: 'client',
      domains: [`${TAG}.client.example`],
      contacts: [{ name: 'Test Buyer', email: `buyer@${TAG}.client.example` }],
    })
    const ex = await company(`domain:${TAG}.existing.example`, {
      name: 'Existing',
      type: 'supplier',
      domains: [`${TAG}.existing.example`],
      contacts: [{ email: `sales@${TAG}.existing.example` }],
    })
    const fwd = await company(
      `public.suppliers:${TAG}-f`,
      { name: `Fast Freight ${TAG}`, type: 'forwarder', domains: [`${TAG}.freight.example`] },
      'sure',
      'legacy_admin'
    )
    expect(await cand.acceptCandidates({ jobId, entity: 'company', userId })).toMatchObject({
      accepted: 3,
    })
    const ca = await opsDb.importCandidate.findUniqueOrThrow({ where: { id: a } })
    const created = await opsDb.company.findUniqueOrThrow({
      where: { id: ca.targetId! },
      select: { isClient: true, source: true, contacts: { select: { email: true } } },
    })
    expect(created).toMatchObject({
      isClient: true,
      source: 'history_import',
      contacts: [{ email: `buyer@${TAG}.client.example` }],
    })
    const cex = await opsDb.importCandidate.findUniqueOrThrow({ where: { id: ex } })
    expect(cex.targetId).toBe(existingId)
    expect(
      await opsDb.importedRecord.count({ where: { recordType: 'company', recordId: existingId } })
    ).toBe(0)
    const cf = await opsDb.importCandidate.findUniqueOrThrow({ where: { id: fwd } })
    expect(
      await opsDb.supplierProfile.findUniqueOrThrow({
        where: { companyId: cf.targetId! },
        select: { type: true },
      })
    ).toEqual({ type: 'forwarder' })

    const site = await company(
      `domain:${TAG}.site.example`,
      { name: 'Sample Client Site', type: 'client', domains: [`${TAG}.site.example`] },
      'likely'
    )
    expect(
      await cand.decideCandidate({
        id: site,
        decision: { kind: 'merge', withCandidateId: a },
        userId,
      })
    ).toEqual({ status: 'merged' })
    const kept = await opsDb.company.findUniqueOrThrow({
      where: { id: ca.targetId! },
      select: { aliases: true, domains: true },
    })
    expect(kept.aliases).toContain('Sample Client Site')
    expect(kept.domains).toContain(`${TAG}.site.example`)

    const person = await company(
      `person:someone.${TAG}@gmail.com`,
      { name: 'Someone', type: 'not_a_company', contacts: [{ email: `someone.${TAG}@gmail.com` }] },
      'unsure'
    )
    await expect(
      cand.decideCandidate({ id: person, decision: { kind: 'accept' }, userId })
    ).rejects.toThrow('Choose')
    await cand.decideCandidate({
      id: person,
      decision: { kind: 'accept', choice: { as: 'contact_under', companyId: ca.targetId! } },
      userId,
    })
    expect(
      await opsDb.contact.count({
        where: { companyId: ca.targetId!, email: `someone.${TAG}@gmail.com` },
      })
    ).toBe(1)
  })

  it('enquiries: refused before the client, then stage, lines and ref', async () => {
    const orphanClient = await cand.upsertCandidate({
      jobId,
      entity: 'enquiry',
      sourceSystem: 'gmail_sales',
      sourceKey: `gmail:sales:${TAG}-x`,
      payload: {
        title: 'X',
        companyKey: `domain:${TAG}.nobody.example`,
        status: 'quoted',
      } as never,
      confidence: 'sure',
    })
    await expect(
      cand.decideCandidate({ id: orphanClient, decision: { kind: 'accept' }, userId })
    ).rejects.toThrow('Accept the client')
    const e = await cand.upsertCandidate({
      jobId,
      entity: 'enquiry',
      sourceSystem: 'legacy_admin',
      sourceKey: `public.enquiries:${TAG}-1`,
      payload: {
        title: 'Hoses',
        companyKey: `domain:${TAG}.client.example`,
        status: 'quoted',
        date: '2025-06-01T08:00:00Z',
        code: 'ENQ-2025-0042',
        lines: [{ position: 1, description: 'Hose', partNumber: 'HP-1', qty: '10', uom: 'M' }],
      } as never,
      confidence: 'likely',
    })
    await review.setCandidateChoice(e, { status: 'no_reply' })
    await cand.decideCandidate({ id: e, decision: { kind: 'accept' }, userId })
    const target = (await opsDb.importCandidate.findUniqueOrThrow({ where: { id: e } })).targetId!
    const enq = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: target },
      select: {
        ref: true,
        stage: true,
        closedReason: true,
        closeNote: true,
        origin: true,
        receivedVia: true,
        lines: { select: { qty: true, uom: true, clientPartNo: true } },
      },
    })
    expect(enq).toMatchObject({
      stage: 'closed',
      closedReason: 'other',
      closeNote: 'No reply (imported)',
      origin: 'legacy_admin',
      receivedVia: 'legacy_admin',
    })
    expect(enq.ref).toMatch(/^ENQ-2025-(0042|9\d{5})$/)
    expect(enq.lines).toHaveLength(1)
    expect(enq.lines[0]).toMatchObject({ uom: 'M', clientPartNo: 'HP-1' })
  })

  it('quotations: number verbatim, issued number for a first issue only, orphan placeholder enquiry', async () => {
    const q1 = await cand.upsertCandidate({
      jobId,
      entity: 'quotation',
      sourceSystem: 'zoho_books',
      sourceKey: `zoho.estimate:${TAG}-1`,
      payload: {
        number: Q(1),
        status: 'won',
        currency: 'USD',
        total: '1000',
        date: '2025-07-01',
        lines: [{ position: 1, description: 'Hose', qty: '5', unitPrice: '100' }],
      } as never,
      confidence: 'sure',
    })
    await expect(
      cand.decideCandidate({ id: q1, decision: { kind: 'accept' }, userId })
    ).resolves.toEqual({ status: 'accepted' })
    const quote = await opsDb.quotation.findUniqueOrThrow({
      where: { number: Q(1) },
      select: {
        baseNumber: true,
        revision: true,
        status: true,
        origin: true,
        enquiry: { select: { title: true, stage: true } },
        lines: { select: { rate: true } },
      },
    })
    expect(quote).toMatchObject({
      baseNumber: 98_000_001,
      revision: 1,
      status: 'won',
      origin: 'zoho',
      enquiry: { stage: 'won' },
    })
    expect(Number(quote.lines[0]!.rate)).toBe(100)
    expect(
      await opsDb.issuedNumber.count({ where: { sequenceKey: 'quotation', formatted: Q(1) } })
    ).toBe(1)

    const r2 = await cand.upsertCandidate({
      jobId,
      entity: 'quotation',
      sourceSystem: 'legacy_admin',
      sourceKey: `public.quotes:${TAG}-2`,
      payload: {
        number: `${Q(2)}-R2`,
        status: 'sent',
        enquiryKey: `public.enquiries:${TAG}-none`,
      } as never,
      confidence: 'likely',
    })
    await expect(
      cand.decideCandidate({ id: r2, decision: { kind: 'accept' }, userId })
    ).rejects.toThrow('Accept its enquiry first')
    await cand.decideCandidate({
      id: r2,
      decision: { kind: 'accept', choice: { orphan: true } },
      userId,
    })
    expect(
      await opsDb.quotation.findUniqueOrThrow({
        where: { number: `${Q(2)}-R2` },
        select: { revision: true, origin: true },
      })
    ).toEqual({ revision: 2, origin: 'legacy_admin' })
    expect(
      await opsDb.issuedNumber.count({
        where: { sequenceKey: 'quotation', formatted: { startsWith: Q(2) } },
      })
    ).toBe(0)
  })

  it('run again: the enquiry an earlier job made is reused; accepting an enquiry brings its matched quotation', async () => {
    const key = `gmail:sales:${TAG}-again`
    const payload = {
      title: `Fittings ${TAG}`,
      companyKey: `domain:${TAG}.client.example`,
      status: 'quoted',
      date: '2025-08-01T08:00:00Z',
      indusQ: [Q(3)],
    }
    const e1 = await cand.upsertCandidate({
      jobId,
      entity: 'enquiry',
      sourceSystem: 'gmail_sales',
      sourceKey: key,
      payload: payload as never,
      confidence: 'sure',
    })
    const q3 = await cand.upsertCandidate({
      jobId,
      entity: 'quotation',
      sourceSystem: 'zoho_books',
      sourceKey: `zoho.estimate:${TAG}-3`,
      payload: {
        number: Q(3),
        status: 'sent',
        currency: 'AED',
        total: '500',
        date: '2025-08-02',
      } as never,
      confidence: 'likely',
    })
    await cand.decideCandidate({ id: e1, decision: { kind: 'accept' }, userId })
    const first = (await opsDb.importCandidate.findUniqueOrThrow({ where: { id: e1 } })).targetId!
    expect((await opsDb.importCandidate.findUniqueOrThrow({ where: { id: q3 } })).status).toBe(
      'accepted'
    )
    expect(
      (
        await opsDb.quotation.findUniqueOrThrow({
          where: { number: Q(3) },
          select: { enquiryId: true },
        })
      ).enquiryId
    ).toBe(first)

    job2 = (await svc.createImportJob({ sources: ['gmail_sales'], monthsBack: 3, userId })).id
    const e2 = await cand.upsertCandidate({
      jobId: job2,
      entity: 'enquiry',
      sourceSystem: 'gmail_sales',
      sourceKey: key,
      payload: payload as never,
      confidence: 'sure',
    })
    await cand.decideCandidate({ id: e2, decision: { kind: 'accept' }, userId })
    expect((await opsDb.importCandidate.findUniqueOrThrow({ where: { id: e2 } })).targetId).toBe(
      first
    )
    expect(await opsDb.enquiry.count({ where: { title: `Fittings ${TAG}` } })).toBe(1)
    expect(await opsDb.importedRecord.count({ where: { jobId: job2 } })).toBe(0)
  })

  it("directory rows: a principal fills an existing company's blanks and types its profile; a forwarder is isForwarder", async () => {
    fillId = (
      await opsDb.company.create({
        data: {
          name: `Fill ${TAG}`,
          isSupplier: true,
          website: 'https://kept.example',
          primaryDomain: `${TAG}.fill.example`,
          domains: [`${TAG}.fill.example`],
        },
        select: { id: true },
      })
    ).id
    const p = await cand.upsertCandidate({
      jobId,
      entity: 'company',
      sourceSystem: 'uploaded_files',
      sourceKey: `domain:${TAG}.fill.example`,
      payload: {
        name: 'Fill Maker',
        type: 'principal',
        domains: [`${TAG}.fill.example`],
        country: 'IN',
        city: 'Pune',
        website: 'https://other.example',
        phone: '+91 00000 00000',
        categories: ['valves'],
        refs: ['IH-RFQ-2612-P05'],
        seen: { first: '2026-11-16', last: '2026-12-02' },
        contacts: [{ name: 'Sales Desk', email: `sales@${TAG}.fill.example` }],
      } as never,
      confidence: 'sure',
    })
    await cand.decideCandidate({ id: p, decision: { kind: 'accept' }, userId })
    const filled = await opsDb.company.findUniqueOrThrow({
      where: { id: fillId },
      select: {
        country: true,
        city: true,
        website: true,
        phone: true,
        notes: true,
        supplierProfile: { select: { type: true } },
        contacts: { select: { email: true } },
      },
    })
    expect(filled).toMatchObject({
      country: 'IN',
      city: 'Pune',
      website: 'https://kept.example',
      supplierProfile: { type: 'principal' },
    })
    expect(filled.notes).toContain('IH-RFQ-2612-P05')
    expect(filled.contacts.map((c) => c.email)).toContain(`sales@${TAG}.fill.example`)
    expect((await opsDb.importCandidate.findUniqueOrThrow({ where: { id: p } })).targetId).toBe(
      fillId
    )

    const fw = await cand.upsertCandidate({
      jobId,
      entity: 'company',
      sourceSystem: 'uploaded_files',
      sourceKey: `domain:${TAG}.forwarder.example`,
      payload: {
        name: 'Sample Freight',
        type: 'forwarder',
        domains: [`${TAG}.forwarder.example`],
        country: 'United Arab Emirates',
        contacts: [{ email: `ops@${TAG}.forwarder.example` }],
      } as never,
      confidence: 'sure',
    })
    await cand.decideCandidate({ id: fw, decision: { kind: 'accept' }, userId })
    const fwId = (await opsDb.importCandidate.findUniqueOrThrow({ where: { id: fw } })).targetId!
    expect(
      await opsDb.company.findUniqueOrThrow({
        where: { id: fwId },
        select: {
          isForwarder: true,
          isSupplier: true,
          country: true,
          supplierProfile: { select: { type: true } },
        },
      })
    ).toEqual({
      isForwarder: true,
      isSupplier: true,
      country: null,
      supplierProfile: { type: 'forwarder' },
    })
  })
})
