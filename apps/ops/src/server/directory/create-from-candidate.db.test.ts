import { opsDb } from '@indus/ops-db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import {
  seedCoverage,
  seedRun,
  type ResearchSeed,
  type RunSeed,
} from '../sourcing/testing/research-seed'

/**
 * S13-T05 on the local database: a candidate becomes a Contact-only supplier with verified contacts only (a
 * directory-only value is a note, never a Contact); a directory duplicate reuses the company; Add to this RFQ needs a
 * verified email and marks the recipient first contact; and the send card for that RFQ always asks.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const TAG = `s13c${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('candidate → supplier · local database', () => {
  let svc: typeof import('./create-from-candidate')
  let seed: ResearchSeed
  let run: RunSeed
  let ownerId = ''

  beforeAll(async () => {
    svc = await import('./create-from-candidate')
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    seed = await seedCoverage(opsDb, { tag: TAG, ref: `ENQ-2091-${String(Date.now()).slice(-6)}` })
    run = await seedRun(opsDb, seed, { tag: TAG, startedById: ownerId })
  })

  afterAll(async () => {
    await opsDb.$disconnect()
  })

  it('verified contacts become Contacts; a directory-only phone is a note only', async () => {
    const id = run.candidateIds['Example Oilfield Trading LLC']!
    const r = await opsDb.$transaction((tx) =>
      svc.createSupplierFromCandidate(tx, id, { id: ownerId })
    )
    expect(r.created).toBe(true)
    const company = await opsDb.company.findUniqueOrThrow({
      where: { id: r.companyId },
      select: {
        source: true,
        notes: true,
        supplierProfile: {
          select: { tier: true, foundByRunId: true, foundPriority: true, type: true },
        },
        contacts: { select: { email: true, phone: true, sourceKind: true, sourceUrl: true } },
      },
    })
    expect(company.source).toBe('research')
    expect(company.supplierProfile).toMatchObject({
      tier: 'contact_only',
      foundByRunId: run.runId,
      foundPriority: 'b',
      type: 'trader',
    })
    expect(company.contacts).toHaveLength(1)
    expect(company.contacts[0]).toMatchObject({ sourceKind: 'verified_on_page' })
    expect(company.contacts[0]!.email).toContain('info@')
    expect(company.contacts.some((c) => c.phone === '+971 2 555 7712')).toBe(false)
    expect(company.notes).toContain('+971 2 555 7712')
    expect(company.notes).toContain('never used for sending')
  })

  it('a directory duplicate reuses the known company', async () => {
    const id = run.candidateIds['Sample Electricals Deira']!
    const r = await opsDb.$transaction((tx) =>
      svc.createSupplierFromCandidate(tx, id, { id: ownerId })
    )
    expect(r).toMatchObject({ created: false, companyId: seed.supplierIds[2] })
  })

  it('Add to this RFQ needs a verified email', async () => {
    const id = run.candidateIds['Sample Tong & Tools WLL']!
    await expect(
      opsDb.$transaction((tx) => svc.addCandidateToRfq(tx, id, { id: ownerId }))
    ).rejects.toThrow('No verified contact')
  })

  it('adds a first-contact draft recipient, and the send card always asks for it', async () => {
    const id = run.candidateIds['Example Penetrator Systems Pvt Ltd']!
    const r = await opsDb.$transaction((tx) => svc.addCandidateToRfq(tx, id, { id: ownerId }))
    const rec = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: r.recipientId },
      select: {
        status: true,
        firstContact: true,
        contact: { select: { sourceKind: true } },
        askCurrency: true,
      },
    })
    expect(rec).toMatchObject({
      status: 'draft',
      firstContact: true,
      contact: { sourceKind: 'verified_on_page' },
      askCurrency: 'USD',
    })
    const c = await opsDb.researchCandidate.findUniqueOrThrow({
      where: { id },
      select: { status: true },
    })
    expect(c.status).toBe('added_to_rfq')

    await import('../assistant/actions')
    const { actionDefinition } = await import('../assistant/registry')
    const def = actionDefinition('send_supplier_rfqs')!
    const ctx = await def.guardrailContext!({
      actionKey: 'send_supplier_rfqs',
      subjectType: 'supplier_rfq',
      subjectId: r.rfqId,
      enquiryId: seed.enquiryId,
      trigger: 'rfq.drafted',
      origin: 'live',
      sourceVersion: 'test',
    })
    expect(ctx).toMatchObject({ counterpartyIsNew: true })
  })
})
