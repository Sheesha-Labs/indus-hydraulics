import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Prisma } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S20-T01 on the local database, with Zoho itself faked at fetch:
 *   client   org not pinned refused before any call · organization_id and the token header on every call ·
 *            429 backs off 2/4/8/16 s then gives up retriable · a refresh by compare-and-set (the loser reads the
 *            winner's token) · invalid_code disconnects and raises sync_error · writes refused while read-only ·
 *            no delete method exists
 *   push     dry run of an estimate logs the payload and makes no POST · an estimate number already in Zoho and not
 *            ours fails visibly · a mapped one is an update · live refused while read-only · a contact dry run
 *   poll     a page writes the object map and INDUS/Q observations; the cursor only moves forward
 */
const DB_URL = localDatabaseUrl()
process.env.ZOHO_CLIENT_ID ??= 'zoho-test-client'
process.env.ZOHO_CLIENT_SECRET ??= 'zoho-test-secret'
process.env.NEXT_PUBLIC_OPS_BASE_URL ??= 'http://localhost:3150'
process.env.OPS_TOKEN_KEYS ??= JSON.stringify({ t1: Buffer.alloc(32).toString('base64') })
process.env.OPS_TOKEN_KEY_ACTIVE ??= 't1'
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'

const h = vi.hoisted(() => ({ notices: [] as Array<{ event: string; title: string }> }))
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
vi.mock('../../inngest/emit', () => ({
  emitEvent: async () => true,
  emitEventOrThrow: async () => undefined,
}))
vi.mock('../notify/raise', () => ({
  raiseNotification: async (n: { event: string; title: string }) => {
    h.notices.push(n)
    return { created: 1 }
  },
}))

const { opsDb, PrismaClient } = await import('@indus/ops-db')
const su = new PrismaClient({ datasourceUrl: SUPER })
const { sealTokens, loadZohoConnection, openTokens } = await import('./tokens')
const { ZohoClient, ZOHO_CLIENT_METHODS } = await import('./client')
const { runZohoPush } = await import('./push')
const { pollPage, advanceCursor, cursorFor, pollDue } = await import('./poll')
const { ZohoError } = await import('./types')

const TAG = `zh${Date.now()}`
type Call = { url: string; method: string; headers: Record<string, string>; body?: string }

function fakeFetch(answer: (c: Call) => { status?: number; json: unknown }) {
  const calls: Call[] = []
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const c: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {})),
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    }
    calls.push(c)
    const a = answer(c)
    return Response.json(a.json, { status: a.status ?? 200 })
  }) as unknown as typeof fetch
  return { fn, calls }
}

async function connect(over: { pinned?: boolean; readOnly?: boolean; expiresInMs?: number } = {}) {
  await opsDb.integrationConnection.upsert({
    where: { provider: 'zoho_books' },
    create: { provider: 'zoho_books' },
    update: {},
  })
  await opsDb.integrationConnection.update({
    where: { provider: 'zoho_books' },
    data: {
      status: 'connected',
      tokensEnc: sealTokens({
        refresh: 'r-1',
        access: 'a-1',
        accessExpiresAt: Date.now() + (over.expiresInMs ?? 3_600_000),
      }),
      apiDomain: 'https://www.zohoapis.ae',
      accountsServer: 'https://accounts.zoho.ae',
      dataCentre: 'ae',
      externalOrg: over.pinned === false ? null : '600000001',
      orgName: over.pinned === false ? null : 'Example Org',
      readOnly: over.readOnly ?? true,
      cursor: {},
    },
  })
  return (await loadZohoConnection())!
}

const noCount = async () => ({ count: 1, crossed: null, over: false })
const noSleep = vi.fn(async (_ms: number) => undefined)

describe.skipIf(!DB_URL)('Zoho Books connector · local database', () => {
  let companyId: string
  let quotationId: string
  let number: string

  beforeAll(async () => {
    companyId = (
      await opsDb.company.create({
        data: {
          name: `Sample Client ${TAG}`,
          isClient: true,
          country: 'AE',
          primaryDomain: `${TAG}.example.test`,
          domains: [`${TAG}.example.test`],
        },
        select: { id: true },
      })
    ).id
    const enq = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2099-${String(Date.now()).slice(-7)}`,
        title: 'Zoho test',
        clientId: companyId,
        receivedVia: 'manual',
        receivedAt: new Date(),
      },
      select: { id: true },
    })
    number = `INDUS/Q9${String(Date.now()).slice(-6)}`
    quotationId = (
      await opsDb.quotation.create({
        data: {
          enquiryId: enq.id,
          clientId: companyId,
          number,
          currency: 'AED',
          vatTreatment: 'local_standard',
          lines: {
            create: [
              {
                position: 1,
                lineNo: 1,
                description: 'Hose assembly 1/2in',
                qty: new Prisma.Decimal(10),
                uom: 'EA',
                rate: new Prisma.Decimal('125.5'),
                taxPct: new Prisma.Decimal(5),
                status: 'priced',
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
    await opsDb.zohoMapping.upsert({
      where: { object_localKey: { object: 'tax_rate', localKey: 'standard' } },
      create: { object: 'tax_rate', localKey: 'standard', zohoId: 'tax-5' },
      update: {},
    })
    await opsDb.zohoMapping.upsert({
      where: { object_localKey: { object: 'tax_rate', localKey: 'zero_rated' } },
      create: { object: 'tax_rate', localKey: 'zero_rated', zohoId: 'tax-0' },
      update: {},
    })
    await opsDb.company.update({ where: { id: companyId }, data: { zohoContactId: `zc-${TAG}` } })
  })

  beforeEach(() => {
    h.notices.length = 0
    noSleep.mockClear()
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.zohoSyncLog.deleteMany({ where: { localId: { in: [quotationId, companyId] } } })
      await t.zohoObjectMap.deleteMany({
        where: { OR: [{ opsId: quotationId }, { zohoId: { startsWith: TAG } }] },
      })
      await t.externalNumberObservation.deleteMany({
        where: { sourceRef: { startsWith: `zoho.estimate:${TAG}` } },
      })
      await t.zohoSyncCursor.deleteMany({})
      await t.quotationLine.deleteMany({ where: { quotationId } })
      await t.quotation.deleteMany({ where: { id: quotationId } })
      await t.enquiry.deleteMany({ where: { clientId: companyId } })
      await t.company.deleteMany({ where: { id: companyId } })
      await t.integrationConnection.deleteMany({ where: { provider: 'zoho_books' } })
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  describe('client', () => {
    it('refuses every call until an organisation is pinned', async () => {
      const conn = await connect({ pinned: false })
      const f = fakeFetch(() => ({ json: { code: 0 } }))
      const c = new ZohoClient(conn, { fetch: f.fn, countCall: noCount, sleep: noSleep })
      await expect(c.listEstimates()).rejects.toMatchObject({ code: 'ZOHO_ORG_NOT_PINNED' })
      expect(f.calls).toHaveLength(0)
    })

    it('sends organization_id and the token header on every call, at the stored API domain', async () => {
      const conn = await connect()
      const f = fakeFetch(() => ({
        json: {
          code: 0,
          estimates: [{ estimate_id: '1', estimate_number: 'INDUS/Q10001' }],
          page_context: { has_more_page: false },
        },
      }))
      const c = new ZohoClient(conn, { fetch: f.fn, countCall: noCount, sleep: noSleep })
      const page = await c.listEstimates()
      expect(page.items).toHaveLength(1)
      const url = new URL(f.calls[0]!.url)
      expect(url.origin + url.pathname).toBe('https://www.zohoapis.ae/books/v3/estimates')
      expect(url.searchParams.get('organization_id')).toBe('600000001')
      expect(url.searchParams.get('sort_column')).toBe('last_modified_time')
      expect(f.calls[0]!.headers.authorization).toBe('Zoho-oauthtoken a-1')
    })

    it('429 backs off 2, 4, 8, 16 s, then gives up with a retriable error', async () => {
      const conn = await connect()
      let n = 0
      const ok = fakeFetch(() =>
        ++n === 1 ? { status: 429, json: { code: 1070 } } : { json: { code: 0, contacts: [] } }
      )
      await new ZohoClient(conn, {
        fetch: ok.fn,
        countCall: noCount,
        sleep: noSleep,
      }).listContacts()
      expect(noSleep.mock.calls.map((c) => c[0])).toEqual([2_000])
      noSleep.mockClear()
      const never = fakeFetch(() => ({ status: 429, json: {} }))
      const err = await new ZohoClient(conn, {
        fetch: never.fn,
        countCall: noCount,
        sleep: noSleep,
      })
        .listContacts()
        .catch((e) => e)
      expect(err).toBeInstanceOf(ZohoError)
      expect(err).toMatchObject({ code: 'ZOHO_RATE_LIMITED', retriable: true })
      expect(noSleep.mock.calls.map((c) => c[0])).toEqual([2_000, 4_000, 8_000, 16_000])
    })

    it('refreshes by compare-and-set: the instance that lost reads the winner’s token', async () => {
      const conn = await connect({ expiresInMs: 30_000 })
      const winner = fakeFetch((c) =>
        c.url.includes('/oauth/v2/token')
          ? { json: { access_token: 'a-win', expires_in: 3600 } }
          : { json: { code: 0, contacts: [] } }
      )
      const loser = fakeFetch((c) =>
        c.url.includes('/oauth/v2/token')
          ? { json: { access_token: 'a-lose', expires_in: 3600 } }
          : { json: { code: 0, contacts: [] } }
      )
      const a = new ZohoClient(conn, { fetch: winner.fn, countCall: noCount, sleep: noSleep })
      const b = new ZohoClient(conn, { fetch: loser.fn, countCall: noCount, sleep: noSleep })
      await a.listContacts()
      await b.listContacts()
      expect(winner.calls[0]!.url).toBe('https://accounts.zoho.ae/oauth/v2/token')
      // b read the row before a wrote it, lost the compare-and-set and used a's token.
      expect(loser.calls.at(-1)!.headers.authorization).toBe('Zoho-oauthtoken a-win')
      expect(openTokens((await loadZohoConnection())!.tokensEnc)?.access).toBe('a-win')
    })

    it('a revoked refresh token disconnects and raises sync_error', async () => {
      const conn = await connect({ expiresInMs: 0 })
      const f = fakeFetch(() => ({ json: { error: 'invalid_code' } }))
      await expect(
        new ZohoClient(conn, { fetch: f.fn, countCall: noCount, sleep: noSleep }).listContacts()
      ).rejects.toMatchObject({
        code: 'ZOHO_AUTH_REVOKED',
      })
      expect((await loadZohoConnection())!.status).toBe('disconnected')
      expect(h.notices.map((n) => n.event)).toEqual(['sync_error'])
    })

    it('refuses writes while read-only, and has no delete method at all', async () => {
      const conn = await connect({ readOnly: true })
      const f = fakeFetch(() => ({ json: { code: 0 } }))
      await expect(
        new ZohoClient(conn, { fetch: f.fn, countCall: noCount, sleep: noSleep }).createContact({
          contact_name: 'X',
          company_name: 'X',
          contact_type: 'customer',
        })
      ).rejects.toMatchObject({ code: 'ZOHO_READ_ONLY' })
      expect(f.calls).toHaveLength(0)
      expect(ZOHO_CLIENT_METHODS.some((m) => /delete|remove|void/i.test(m))).toBe(false)
      const proto = Object.getOwnPropertyNames(ZohoClient.prototype)
      expect(proto.some((m) => /delete|remove/i.test(m))).toBe(false)
    })
  })

  describe('push', () => {
    it('dry run of an estimate: payload logged, Zoho only read, no POST', async () => {
      const conn = await connect()
      const f = fakeFetch(() => ({ json: { code: 0, estimates: [] } }))
      const client = new ZohoClient(conn, { fetch: f.fn, countCall: noCount, sleep: noSleep })
      const out = await runZohoPush(
        { type: 'estimate', id: quotationId },
        { client, mode: 'dry_run' }
      )
      expect(out).toMatchObject({
        status: 'dry_run',
        summary: `Dry run: would create estimate ${number}`,
      })
      expect(f.calls.every((c) => c.method === 'GET')).toBe(true)
      const row = await opsDb.zohoSyncLog.findUniqueOrThrow({ where: { id: out.logId! } })
      expect(row).toMatchObject({
        status: 'dry_run',
        direction: 'push',
        object: 'estimate',
        localType: 'quotation',
      })
      expect(row.payload).toMatchObject({
        estimate_number: number,
        customer_id: `zc-${TAG}`,
        currency_code: 'AED',
      })
      expect(row.payloadHash).toMatch(/^[0-9a-f]{64}$/)
    })

    it('an estimate number already in Zoho and not ours fails visibly', async () => {
      const conn = await connect()
      const f = fakeFetch(() => ({
        json: { code: 0, estimates: [{ estimate_id: `${TAG}-other`, estimate_number: number }] },
      }))
      const client = new ZohoClient(conn, { fetch: f.fn, countCall: noCount, sleep: noSleep })
      const out = await runZohoPush(
        { type: 'estimate', id: quotationId },
        { client, mode: 'dry_run' }
      )
      expect(out).toMatchObject({ status: 'error', summary: `${number} already exists in Zoho` })
    })

    it('a mapped estimate is an update; live is refused while read-only', async () => {
      await opsDb.zohoObjectMap.create({
        data: {
          opsType: 'quotation',
          opsId: quotationId,
          zohoModule: 'estimates',
          zohoId: `${TAG}-mine`,
          zohoNumber: number,
        },
      })
      const conn = await connect()
      const f = fakeFetch(() => ({
        json: { code: 0, estimates: [{ estimate_id: `${TAG}-mine`, estimate_number: number }] },
      }))
      const client = new ZohoClient(conn, { fetch: f.fn, countCall: noCount, sleep: noSleep })
      expect(
        await runZohoPush({ type: 'estimate', id: quotationId }, { client, mode: 'dry_run' })
      ).toMatchObject({
        status: 'dry_run',
        summary: `Dry run: would update estimate ${number}`,
      })
      const live = await runZohoPush(
        { type: 'estimate', id: quotationId },
        { client, mode: 'live' }
      )
      expect(live).toMatchObject({
        status: 'error',
        summary: 'Zoho Books is connected read-only; pushes start at cutover.',
      })
      expect(f.calls.some((c) => c.method !== 'GET')).toBe(false)
    })

    it('without a connection a dry run still builds, checks and logs the payload', async () => {
      const out = await runZohoPush(
        { type: 'estimate', id: quotationId },
        { client: null, mode: 'dry_run' }
      )
      expect(out.summary).toContain('not checked against Zoho')
    })

    it('a company already linked is unchanged; an unlinked one dry-runs a create', async () => {
      expect(
        await runZohoPush({ type: 'contact', id: companyId }, { client: null, mode: 'dry_run' })
      ).toMatchObject({ status: 'unchanged' })
      await opsDb.company.update({ where: { id: companyId }, data: { zohoContactId: null } })
      const out = await runZohoPush(
        { type: 'contact', id: companyId },
        { client: null, mode: 'dry_run' }
      )
      expect(out.status).toBe('dry_run')
      const row = await opsDb.zohoSyncLog.findUniqueOrThrow({ where: { id: out.logId! } })
      expect(row.payload).toMatchObject({
        contact_type: 'customer',
        tax_treatment: 'vat_not_registered',
      })
      await opsDb.company.update({ where: { id: companyId }, data: { zohoContactId: `zc-${TAG}` } })
    })
  })

  describe('poll', () => {
    it('a page writes the object map and INDUS/Q observations; the cursor only moves forward', async () => {
      const conn = await connect()
      const rows = [
        {
          estimate_id: `${TAG}-e1`,
          estimate_number: 'INDUS/Q19001-R2',
          last_modified_time: '2026-11-20T10:00:00+0400',
        },
        {
          estimate_id: `${TAG}-e2`,
          estimate_number: 'EST-0007',
          last_modified_time: '2026-11-19T10:00:00+0400',
        },
        {
          estimate_id: `${TAG}-e3`,
          estimate_number: 'INDUS/Q19000',
          last_modified_time: '2026-11-01T10:00:00+0400',
        },
      ]
      const f = fakeFetch(() => ({
        json: { code: 0, estimates: rows, page_context: { has_more_page: true } },
      }))
      const client = new ZohoClient(conn, { fetch: f.fn, countCall: noCount, sleep: noSleep })
      // Stops at the first row older than the cursor less the overlap: e3 is not written.
      const r = await pollPage('estimates', 1, new Date('2026-11-10T00:00:00Z'), client)
      expect(r).toMatchObject({ written: 2, observations: 1, more: false })
      const obs = await opsDb.externalNumberObservation.findMany({
        where: { sourceRef: { startsWith: `zoho.estimate:${TAG}` } },
      })
      expect(obs.map((o) => [o.formatted, Number(o.value), o.source])).toEqual([
        ['INDUS/Q19001-R2', 19001, 'zoho'],
      ])
      await advanceCursor('estimates', r.newest, 1)
      await advanceCursor('estimates', '2026-01-01T00:00:00.000Z', 1)
      const c = await cursorFor('estimates')
      expect(c.reached?.toISOString()).toBe('2026-11-20T06:00:00.000Z')
      expect(c.since?.toISOString()).toBe('2026-11-20T05:50:00.000Z')
    })

    it('runs every tick in UAE working hours, only on the hour otherwise', () => {
      const cal = { holidays: [], weekends: { default: [6, 0], byCountry: { AE: [6, 0] } } }
      expect(pollDue(new Date('2026-12-08T06:15:00Z'), cal)).toBe(true) // Tue 10:15 Dubai
      expect(pollDue(new Date('2026-12-08T15:15:00Z'), cal)).toBe(false) // Tue 19:15
      expect(pollDue(new Date('2026-12-08T15:00:00Z'), cal)).toBe(true) // Tue 19:00
      expect(pollDue(new Date('2026-12-05T06:15:00Z'), cal)).toBe(false) // Sat 10:15
      const holiday = {
        ...cal,
        holidays: [{ country: 'AE', date: '2026-12-08', kind: 'public_holiday' as const }],
      }
      expect(pollDue(new Date('2026-12-08T06:15:00Z'), holiday)).toBe(false)
    })
  })
})
