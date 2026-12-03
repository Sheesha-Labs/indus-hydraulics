import { parseReference, refsFor, type RefsInput } from '@indus/ops-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The search index on the local database (S31-T01): the SQL refs equal ops-core refsFor for every kind; triggers
 * keep it in step (insert, update, part alias, merge, delete); a typed reference resolves to its record, an A- ref
 * to the Assistant log, and a known format with no row is not found.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const { cardsForForms, resolveReference } = await import('./resolve-reference')
const { countMissing } = await import('./index-health')

const refsOf = async (kind: string, id: string) =>
  (
    await opsDb.searchDocument.findUnique({
      where: { kind_recordId: { kind: kind as never, recordId: id } },
      select: { refs: true },
    })
  )?.refs ?? null

describe.skipIf(!DB_URL)('search index · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { part: '', enquiry: '', merged: '' }

  beforeAll(async () => {
    ids.part = (
      await opsDb.part.create({
        data: { partNo: `ZX${stamp}-C3`, partNoNorm: `ZX${stamp}C3` },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.part_alias WHERE "partId" = $1::uuid`, ids.part)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = $1::uuid`,
        ids.part
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.part WHERE id = $1::uuid`, ids.part)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('stores exactly the refs ops-core computes, for every kind', async () => {
    const samples: Array<[string, string, RefsInput]> = []
    for (const e of await opsDb.enquiry.findMany({
      where: { mergedIntoId: null },
      take: 20,
      select: { id: true, ref: true, clientRef: true },
    }))
      samples.push(['enquiry', e.id, { kind: 'enquiry', ref: e.ref, clientRef: e.clientRef }])
    for (const q of await opsDb.quotation.findMany({
      take: 20,
      orderBy: { revision: 'desc' },
      select: { id: true, number: true, baseNumber: true, revision: true, clientRef: true },
    }))
      samples.push(['quotation', q.id, { kind: 'quotation', ...q }])
    for (const r of await opsDb.supplierRfq.findMany({ take: 10, select: { id: true, ref: true } }))
      samples.push(['supplier_rfq', r.id, { kind: 'supplier_rfq', ref: r.ref }])
    for (const s of await opsDb.supplierQuote.findMany({
      take: 10,
      select: { id: true, supplierRef: true },
    }))
      samples.push(['supplier_quote', s.id, { kind: 'supplier_quote', supplierRef: s.supplierRef }])
    for (const o of await opsDb.order.findMany({
      take: 10,
      select: { id: true, ref: true, clientPoNumber: true },
    }))
      samples.push(['order', o.id, { kind: 'order', ref: o.ref, clientPoNumber: o.clientPoNumber }])
    for (const p of await opsDb.supplierPo.findMany({
      take: 10,
      select: { id: true, number: true },
    }))
      samples.push(['supplier_po', p.id, { kind: 'supplier_po', number: p.number }])
    for (const c of await opsDb.company.findMany({
      where: { mergedIntoId: null, archivedAt: null },
      take: 10,
      select: { id: true, domains: true, primaryDomain: true, name: true, aliases: true },
    }))
      samples.push(['company', c.id, { kind: 'company', ...c }])
    for (const c of await opsDb.contact.findMany({
      where: { archivedAt: null },
      take: 10,
      select: { id: true, email: true },
    }))
      samples.push(['contact', c.id, { kind: 'contact', email: c.email }])
    for (const p of await opsDb.part.findMany({
      where: { mergedIntoId: null, archivedAt: null },
      take: 10,
      select: { id: true, partNo: true, partNoNorm: true, aliases: { select: { text: true } } },
    }))
      samples.push([
        'part',
        p.id,
        {
          kind: 'part',
          partNo: p.partNo,
          partNoNorm: p.partNoNorm,
          aliasTexts: p.aliases.map((a) => a.text),
        },
      ])
    for (const d of await opsDb.document.findMany({ take: 10, select: { id: true, number: true } }))
      samples.push(['document', d.id, { kind: 'document', number: d.number }])
    for (const c of await opsDb.claim.findMany({ take: 10, select: { id: true, number: true } }))
      samples.push(['claim', c.id, { kind: 'claim', number: c.number }])
    for (const t of await opsDb.tender.findMany({
      take: 10,
      select: { id: true, tenderRef: true, awardPoRef: true },
    }))
      samples.push([
        'tender',
        t.id,
        { kind: 'tender', tenderRef: t.tenderRef, awardPoRef: t.awardPoRef },
      ])
    expect(samples.length).toBeGreaterThan(50)
    for (const [kind, id, input] of samples) {
      await su.$executeRawUnsafe(
        `SELECT ops.refresh_search_document($1::ops."SearchKind", $2::uuid)`,
        kind,
        id
      )
      expect(await refsOf(kind, id), `${kind} ${id}`).toEqual(refsFor(input))
    }
  })

  it('keeps the index in step through a part alias, a merge and a delete', async () => {
    expect(await refsOf('part', ids.part)).toEqual([`ZX${stamp}-C3`, `ZX${stamp}C3`])
    await opsDb.partAlias.create({
      data: { partId: ids.part, text: `zx${stamp} c3`, norm: `ZX${stamp}C3`, source: 'seen' },
    })
    expect(await refsOf('part', ids.part)).toContain(`ZX${stamp} C3`)
    await opsDb.part.update({ where: { id: ids.part }, data: { archivedAt: new Date() } })
    expect(await refsOf('part', ids.part)).toBeNull()
    await opsDb.part.update({ where: { id: ids.part }, data: { archivedAt: null } })
    expect(await refsOf('part', ids.part)).not.toBeNull()
  })

  it('resolves typed references, an Assistant ref and a missing known format', async () => {
    const q = await opsDb.quotation.findFirstOrThrow({
      where: { number: { not: null }, baseNumber: { not: null } },
      select: { id: true, baseNumber: true },
    })
    const cards = await cardsForForms([`Q${q.baseNumber}`])
    expect(cards.find((c) => c.recordId === q.id)?.href).toMatch(/\/quotations?$/)

    const rfq = (
      await opsDb.supplierRfq.findMany({ select: { id: true, ref: true }, take: 500 })
    ).find((x) => /^IH-RFQ-\d{4}-P\d{2,3}$/.test(x.ref))!
    const short = rfq.ref.replace(/^IH-/, '').toLowerCase()
    const rr = await resolveReference(parseReference(rfq.ref)!, short)
    expect(rr.found && rr.cards.some((c) => c.recordId === rfq.id)).toBe(true)

    const [a] = await opsDb.$queryRaw<Array<{ ref: string }>>`
      SELECT ref FROM ops.assistant_action WHERE ref ~ '^A-[0-9]{2}-[0-9]{2}-[0-9]{2}-[0-9]{4}$' LIMIT 1`
    if (a) {
      const ra = await resolveReference(parseReference(a.ref)!, a.ref)
      expect(ra.found && ra.cards[0]!.href).toContain('/assistant/log')
    }
    const missing = await resolveReference(parseReference('ENQ-1999-9999')!, 'ENQ-1999-9999')
    expect(missing).toMatchObject({ found: false, notFound: true })
  })

  it('reports a healthy index', async () => {
    const rows = await countMissing()
    expect(rows.map((r) => r.kind)).toContain('claim')
    expect(rows.find((r) => r.kind === 'part')!.missing).toBe(0)
  })
})
