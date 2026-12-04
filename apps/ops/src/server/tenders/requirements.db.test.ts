import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Tender requirements on the local database (S32-T02): the action's write saves spans and upserts by key (a
 * re-read updates instead of duplicating), remembers approved makes for the buyer; N/A needs a note; evidence
 * from the company store sets ready; a renewal notice marks the requirements that lean on the document ready
 * and leaves the company document's file as it was.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => 0 }))

const action = await import('../assistant/actions/tender-requirements')
const req = await import('./requirements')

describe.skipIf(!DB_URL)('tender requirements · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const owner = { id: '', role: 'owner' as const }
  const ids = {
    buyer: '',
    enquiry: '',
    tender: '',
    file: '',
    doc: '',
    iso: '',
    isoFile: '',
    notice: '',
  }

  const span = (q: string) => ({
    field: 'requirement.0',
    sourceKind: 'pdf' as const,
    sourceId: ids.file,
    page: 4,
    sheet: null,
    cellRef: null,
    charStart: null,
    charEnd: null,
    bbox: null,
    quote: q,
    resolved: 'exact' as const,
    textHash: null,
  })
  const verified = (extra: Array<Record<string, unknown>> = []) => ({
    failure: null,
    escalated: null,
    questions: [],
    rows: [
      {
        category: 'commercial',
        text: 'Bid validity 90 days',
        key: 'commercial:bid validity 90 days',
        quote: 'Bids shall remain valid for 90 days',
        page: 4,
        evidenceKind: 'bid_pack',
        confidence: 'sure',
        status: 'ready',
        complianceDocumentId: null,
        note: null,
        commodity: null,
        approvedMakes: [],
        span: span('Bids shall remain valid for 90 days'),
      },
      {
        category: 'approved_makes',
        text: 'Approved makes for bearings',
        key: 'approved_makes:approved makes for bearings',
        quote: 'Bearings: Make A or Make B only',
        page: 6,
        evidenceKind: 'approved_makes',
        confidence: 'sure',
        status: 'missing',
        complianceDocumentId: null,
        note: null,
        commodity: `bearings ${stamp}`,
        approvedMakes: ['Make A', 'Make B'],
        span: span('Bearings: Make A or Make B only'),
      },
      ...extra,
    ],
  })

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    ids.buyer = (
      await opsDb.company.create({ data: { name: `Sample Buyer Co ${stamp}`, isClient: true } })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2096-${stamp}1`,
          title: 'Requirements fixture',
          clientId: ids.buyer,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'sourcing',
          isTender: true,
        },
      })
    ).id
    ids.tender = (
      await opsDb.tender.create({
        data: {
          enquiryId: ids.enquiry,
          tenderRef: `TND/TEST/${stamp}`,
          buyerCompanyId: ids.buyer,
          closingAt: new Date('2025-11-20T08:00:00Z'),
          bidValidityDays: 90,
        },
      })
    ).id
    const f = await opsDb.storedFile.create({
      data: {
        bucket: 'ops-uploads',
        path: `tender/${ids.enquiry}/x.pdf`,
        filename: 'Tender.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 10,
        sha256: stamp.padEnd(64, '0'),
        source: 'upload',
      },
    })
    ids.file = f.id
    ids.doc = (
      await opsDb.document.create({
        data: {
          kind: 'tender_document',
          direction: 'received',
          status: 'received',
          enquiryId: ids.enquiry,
          versions: {
            create: { version: 1, fileId: f.id, createdByKind: 'user', createdById: owner.id },
          },
        },
      })
    ).id
    ids.isoFile = (
      await opsDb.storedFile.create({
        data: {
          bucket: 'ops-company',
          path: `iso-${stamp}.pdf`,
          filename: 'iso.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 10,
          sha256: stamp.padEnd(64, '0'),
          source: 'upload',
        },
      })
    ).id
    ids.iso = (
      await opsDb.complianceDocument.create({
        data: {
          kind: 'iso_certificate',
          title: `ISO 9001 certificate ${stamp}`,
          expiresAt: new Date('2025-11-30'),
          fileId: ids.isoFile,
        },
      })
    ).id
    ids.notice = (
      await opsDb.document.create({
        data: { kind: 'other', direction: 'received', status: 'received', enquiryId: ids.enquiry },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.approved_make WHERE "buyerId" = $1::uuid`,
        ids.buyer
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.tender_requirement WHERE "tenderId" = $1::uuid`,
        ids.tender
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.source_span WHERE "sourceId" = $1::uuid`, ids.file)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.document_version WHERE "documentId" = ANY($1::uuid[])`,
        [ids.doc, ids.notice]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.document WHERE id = ANY($1::uuid[])`, [
        ids.doc,
        ids.notice,
      ])
      await t.$executeRawUnsafe(`DELETE FROM ops.compliance_document WHERE id = $1::uuid`, ids.iso)
      await t.$executeRawUnsafe(`DELETE FROM ops.stored_file WHERE id = ANY($1::uuid[])`, [
        ids.file,
        ids.isoFile,
      ])
      await t.$executeRawUnsafe(`DELETE FROM ops.tender WHERE id = $1::uuid`, ids.tender)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        [ids.enquiry, ids.buyer]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.buyer)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('writes rows with spans and remembers approved makes; a re-read does not duplicate', async () => {
    const actionId = '00000000-0000-7000-8000-000000000001'
    const r = await opsDb.$transaction((tx) =>
      action.write(tx, verified() as never, ids.doc, actionId)
    )
    expect(r.note).toBe('2 requirements added')
    const rows = await opsDb.tenderRequirement.findMany({
      where: { tenderId: ids.tender },
      orderBy: { position: 'asc' },
    })
    expect(rows.map((x) => [x.text, x.status, x.sourcePage])).toEqual([
      ['Bid validity 90 days', 'ready', 4],
      ['Approved makes for bearings', 'missing', 6],
    ])
    expect(rows.every((x) => x.sourceSpanId && x.sourceQuote)).toBe(true)
    const makes = await opsDb.approvedMake.findMany({
      where: { buyerId: ids.buyer },
      orderBy: { make: 'asc' },
    })
    expect(makes.map((m) => [m.make, m.lastTenderRef])).toEqual([
      ['Make A', `TND/TEST/${stamp}`],
      ['Make B', `TND/TEST/${stamp}`],
    ])
    // A person's status stays on a re-read.
    await opsDb.tenderRequirement.update({
      where: { id: rows[1]!.id },
      data: { status: 'in_progress' },
    })
    const again = await opsDb.$transaction((tx) =>
      action.write(
        tx,
        verified([
          {
            category: 'technical',
            text: 'EN 10204 3.1 MTC for bearings',
            key: 'technical:en 10204 3 1 mtc for bearings',
            quote: 'EN 10204 3.1',
            page: 2,
            evidenceKind: 'supplier_certificates',
            confidence: 'sure',
            status: 'missing',
            complianceDocumentId: null,
            note: null,
            commodity: null,
            approvedMakes: [],
            span: span('EN 10204 3.1'),
          },
        ]) as never,
        ids.doc,
        actionId
      )
    )
    expect(again.note).toBe('1 requirement added · 2 refreshed')
    expect(await opsDb.tenderRequirement.count({ where: { tenderId: ids.tender } })).toBe(3)
    expect(
      (await opsDb.tenderRequirement.findUniqueOrThrow({ where: { id: rows[1]!.id } })).status
    ).toBe('in_progress')
  })

  it('N/A needs a note; evidence from the store sets ready', async () => {
    const [a, b] = await opsDb.tenderRequirement.findMany({
      where: { tenderId: ids.tender },
      orderBy: { position: 'asc' },
    })
    await expect(
      opsDb.$transaction((tx) =>
        req.setRequirementStatus(tx, a!.id, { status: 'not_applicable', note: '' }, owner)
      )
    ).rejects.toThrow(/Say why/)
    const audit = await opsDb.$transaction((tx) =>
      req.setRequirementStatus(
        tx,
        a!.id,
        { status: 'not_applicable', note: 'Not asked of traders' },
        owner
      )
    )
    expect(audit[0]).toMatchObject({ before: 'ready', after: 'not_applicable' })
    await opsDb.$transaction((tx) =>
      req.attachEvidence(tx, b!.id, { complianceDocumentId: ids.iso }, ids.tender)
    )
    expect((await opsDb.tenderRequirement.findUniqueOrThrow({ where: { id: b!.id } })).status).toBe(
      'ready'
    )
  })

  it('a renewal notice marks the leaning requirements ready and leaves the certificate file', async () => {
    const b = (
      await opsDb.tenderRequirement.findMany({
        where: { tenderId: ids.tender },
        orderBy: { position: 'asc' },
      })
    )[1]!
    await opsDb.tenderRequirement.update({ where: { id: b.id }, data: { status: 'missing' } })
    await opsDb.$transaction((tx) =>
      req.attachRenewalNotice(tx, ids.iso, ids.notice, ids.tender, ids.enquiry)
    )
    const after = await opsDb.tenderRequirement.findUniqueOrThrow({ where: { id: b.id } })
    expect(after).toMatchObject({
      status: 'ready',
      evidenceDocumentId: ids.notice,
      note: 'Renewal notice attached',
    })
    expect(
      (await opsDb.complianceDocument.findUniqueOrThrow({ where: { id: ids.iso } })).fileId
    ).toBe(ids.isoFile)
  })
})
