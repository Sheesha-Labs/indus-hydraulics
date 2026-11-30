import type {
  AiCallRecord,
  AiLedger,
  CreateBody,
  FetchedPage,
  Price,
  Transport,
} from '@indus/ops-ai'
import { opsDb } from '@indus/ops-db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S13-T02 on the local database, with replayed model turns (no network, no spend): a person starts a run (sweeps
 * per group × region), a sweep records and extracts a candidate, verification finds contacts on the supplier's
 * own page and sets the priority, the cap stops the run, stop and resume, the cache skips the model, a query that
 * names the client fails the sweep, and the Owner-only extension.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const TAG = `s13r${Date.now().toString(36)}`
const CLIENT = `Example Client Oilfield ${TAG}`

const PRICE: Price = {
  inputPerM: '4.0000',
  outputPerM: '20.0000',
  cacheReadPerM: '0.2000',
  cacheWrite5mPerM: '5.0000',
  cacheWrite1hPerM: '8.0000',
  webSearchPerK: '10.0000',
}

class FakeLedger implements AiLedger {
  calls: AiCallRecord[] = []
  async prices() {
    return PRICE
  }
  async reserve() {
    return `r${this.calls.length}`
  }
  async settle() {}
  async record(c: AiCallRecord) {
    this.calls.push(c)
    return undefined
  }
}

type Message = Awaited<ReturnType<Transport>>
type Block = Message['content'][number]
function msg(content: Block[], stop: string, searches = 0): Message {
  return {
    id: 'm',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content,
    stop_reason: stop,
    stop_sequence: null,
    stop_details: null,
    usage: {
      input_tokens: 1_000,
      output_tokens: 200,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation: null,
      server_tool_use: { web_search_requests: searches },
      service_tier: null,
    },
  } as unknown as Message
}

const SITE = `https://downhole-${TAG}.example`

function noteBlock(query = 'WHP-5K-4AWG wellhead penetrator stockist UAE'): Block[] {
  return [
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query } },
    {
      type: 'web_search_tool_result',
      tool_use_id: 's1',
      content: [
        {
          type: 'web_search_result',
          url: `${SITE}/p/whp`,
          title: 'WHP-5K-4AWG in stock',
          encrypted_content: 'x',
          page_age: null,
        },
      ],
    },
    {
      type: 'tool_use',
      id: 'n1',
      name: 'note_candidate',
      input: {
        name: 'Example Downhole Supplies FZE',
        website: SITE,
        country: 'AE',
        city: 'Jebel Ali',
        typeGuess: 'stockist',
        listsText: 'Wellhead penetrators',
        evidence: [{ url: `${SITE}/p/whp`, quote: 'WHP-5K-4AWG in stock' }],
        possibleContactPages: [`${SITE}/contact`],
        regionFound: 'uae',
      },
    },
  ] as unknown as Block[]
}

const EXTRACTED = {
  candidates: [
    {
      name: 'Example Downhole Supplies FZE',
      website: SITE,
      country: 'AE',
      city: 'Jebel Ali',
      type: 'stockist',
      unbranded: false,
      lists: 'WHP-5K-4AWG listed, in stock',
      verdict: 'Local stock of the exact spec; fastest and no freight.',
      exactPart: true,
      authorised: false,
      localStock: true,
      shipsToUae: 'Local · same day',
      evidence: [{ url: `${SITE}/p/whp`, quote: 'WHP-5K-4AWG in stock' }],
      riskSignals: [],
      namedContacts: [],
      marketplaceUrls: [],
      possibleContactPages: [`${SITE}/contact`],
    },
  ],
}

/** Sweep requests (with tools) get the queued turns; the extraction (structured output) gets EXTRACTED. */
function replay(turns: Message[]): { t: Transport; sweepCalls: () => number } {
  let n = 0
  return {
    sweepCalls: () => n,
    t: async (body: CreateBody) => {
      if (body.tools?.length) {
        const r = turns[n++]
        if (!r) throw new Error('replay exhausted')
        return r
      }
      return msg(
        [{ type: 'text', text: JSON.stringify(EXTRACTED), citations: null } as unknown as Block],
        'end_turn'
      )
    },
  }
}

const fetchPage = async (url: string): Promise<FetchedPage | null> => {
  if (url.endsWith('/robots.txt')) return { url, status: 404, contentType: 'text/plain', body: '' }
  if (url === `${SITE}/contact`)
    return {
      url,
      status: 200,
      contentType: 'text/html',
      body: `<a href="mailto:sales@downhole-${TAG}.example">sales</a> Call +971 4 880 2140`,
    }
  return { url, status: 200, contentType: 'text/html', body: '<p>Home</p>' }
}

describe.skipIf(!DB_URL)('supplier research · local database', () => {
  let research: typeof import('./research')
  let ownerId = ''
  let helperId = ''

  let worlds = 0
  async function world() {
    const n = `${TAG}w${++worlds}`
    const client = await opsDb.company.create({
      data: { name: CLIENT, isClient: true },
      select: { id: true },
    })
    const e = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2096-${String(Date.now()).slice(-6)}`,
        title: `Rig spares ${TAG}`,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'sourcing',
        clientId: client.id,
      },
      select: { id: true, ref: true },
    })
    const g1 = await opsDb.tradeGroup.create({
      data: { enquiryId: e.id, name: 'ESP wellhead penetrators', position: 0 },
      select: { id: true },
    })
    const g2 = await opsDb.tradeGroup.create({
      data: { enquiryId: e.id, name: 'Power-tong spares', position: 1 },
      select: { id: true },
    })
    await opsDb.enquiryLine.createMany({
      data: [
        {
          enquiryId: e.id,
          no: 1,
          description: `Wellhead penetrator WHP-5K-4AWG 5 kV series ${n}`,
          qty: 4,
          uom: 'sets',
          tradeGroupId: g1.id,
        },
        {
          enquiryId: e.id,
          no: 2,
          description: `Tong jaw dies 13-5/8in series ${n}`,
          qty: 2,
          uom: 'sets',
          tradeGroupId: g2.id,
        },
      ],
    })
    return { enquiryId: e.id, ref: e.ref, groups: [g1.id, g2.id], clientId: client.id }
  }

  const emitted: unknown[] = []
  const emit = async (ev: unknown) => {
    emitted.push(ev)
  }

  beforeAll(async () => {
    research = await import('./research')
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    helperId =
      (
        await opsDb.user.findFirst({
          where: { role: 'helper', status: 'active' },
          select: { id: true },
        })
      )?.id ?? ownerId
  })

  afterAll(async () => {
    await opsDb.$disconnect()
  })

  it('a person starts a run: one sweep per group and region, one event', async () => {
    const w = await world()
    const { runId } = await research.startResearchRun({
      enquiryId: w.enquiryId,
      groupIds: w.groups,
      startedById: ownerId,
      emit,
    })
    const sweeps = await opsDb.researchSweep.findMany({
      where: { runId },
      select: { region: true, status: true },
    })
    expect(sweeps).toHaveLength(10)
    expect(new Set(sweeps.map((s) => s.status))).toEqual(new Set(['queued']))
    const run = await opsDb.researchRun.findUniqueOrThrow({
      where: { id: runId },
      select: { capUsd: true, briefs: true },
    })
    expect(run.capUsd.toFixed(2)).toBe('5.00')
    expect(JSON.stringify(run.briefs)).not.toContain(CLIENT)
    expect(JSON.stringify(run.briefs)).toContain('Deliver to: Dubai, UAE')
    expect(emitted.at(-1)).toMatchObject({ name: 'ops/research.requested', data: { runId } })
    await expect(
      research.startResearchRun({
        enquiryId: w.enquiryId,
        groupIds: w.groups,
        startedById: ownerId,
        emit,
      })
    ).rejects.toThrow('already running')
  })

  it('a brief that would name the client is refused before anything is created', async () => {
    const w = await world()
    await opsDb.tradeGroup.update({
      where: { id: w.groups[0]! },
      data: { name: `${CLIENT} spares` },
    })
    await expect(
      research.startResearchRun({
        enquiryId: w.enquiryId,
        groupIds: [w.groups[0]!],
        startedById: ownerId,
        emit,
      })
    ).rejects.toThrow('would name the client')
    expect(await opsDb.researchRun.count({ where: { enquiryId: w.enquiryId } })).toBe(0)
  })

  it('a sweep records, extracts and verifies a candidate; the cache serves the next run', async () => {
    const w = await world()
    const { runId } = await research.startResearchRun({
      enquiryId: w.enquiryId,
      groupIds: [w.groups[0]!],
      startedById: ownerId,
      emit,
    })
    const uae = await opsDb.researchSweep.findFirstOrThrow({
      where: { runId, region: 'uae' },
      select: { id: true },
    })
    const ledger = new FakeLedger()
    const r = replay([
      msg(noteBlock(), 'tool_use', 1),
      msg([{ type: 'text', text: 'Found one.', citations: null } as unknown as Block], 'end_turn'),
    ])
    const out = await research.runOneSweep(uae.id, { transport: r.t, ledger })
    expect(out.status).toBe('done')
    expect(out.candidateIds).toHaveLength(1)
    expect(ledger.calls.map((c) => c.purpose)).toEqual(['research', 'research', 'research'])

    const status = await research.verifyCandidate(out.candidateIds[0]!, { fetchPage })
    expect(status).toBe('verified')
    const c = await opsDb.researchCandidate.findUniqueOrThrow({
      where: { id: out.candidateIds[0]! },
      select: {
        priority: true,
        contacts: true,
        reason: true,
        sweep: { select: { queries: true, currentSearchText: true } },
      },
    })
    expect(c.priority).toBe('a')
    expect(c.reason).toContain('Local stock')
    expect(
      (c.contacts as { value: string; verification: string }[]).map((x) => [
        x.value,
        x.verification,
      ])
    ).toEqual([
      [`sales@downhole-${TAG}.example`, 'on_page'],
      ['+971 4 880 2140', 'on_page'],
    ])
    expect(c.sweep?.currentSearchText).toBe('WHP-5K-4AWG wellhead penetrator stockist UAE')

    await research.cacheSweep(uae.id)
    await research.finishRun(runId)
    const again = await research.startResearchRun({
      enquiryId: w.enquiryId,
      groupIds: [w.groups[0]!],
      startedById: ownerId,
      emit,
    })
    const uae2 = await opsDb.researchSweep.findFirstOrThrow({
      where: { runId: again.runId, region: 'uae' },
      select: { id: true },
    })
    const r2 = replay([])
    const cached = await research.runOneSweep(uae2.id, { transport: r2.t, ledger })
    expect(cached.status).toBe('skipped_cached')
    expect(r2.sweepCalls()).toBe(0)
    await research.finishRun(again.runId)
  })

  it('at the cap the run ends budget_reached and the Owner may allow more once', async () => {
    const w = await world()
    const { runId } = await research.startResearchRun({
      enquiryId: w.enquiryId,
      groupIds: [w.groups[1]!],
      startedById: ownerId,
      emit,
    })
    await opsDb.researchRun.update({ where: { id: runId }, data: { capUsd: '0.010000' } })
    const uae = await opsDb.researchSweep.findFirstOrThrow({
      where: { runId, region: 'uae' },
      select: { id: true },
    })
    await research.runOneSweep(uae.id, {
      transport: replay([
        msg([{ type: 'text', text: 'none', citations: null } as unknown as Block], 'end_turn', 1),
      ]).t,
      ledger: new FakeLedger(),
    })
    expect(await research.runCapReached(runId)).toBe(true)
    expect((await research.finishRun(runId)).status).toBe('budget_reached')
    expect(await opsDb.researchSweep.count({ where: { runId, status: 'budget_reached' } })).toBe(4)

    await expect(
      research.extendResearchCap(runId, { id: helperId, role: 'helper' }, null, emit)
    ).rejects.toThrow('Only the Owner')
    const x = await research.extendResearchCap(runId, { id: ownerId, role: 'owner' }, null, emit)
    expect(x.extraAllowanceUsd).toBe('3.000000')
    expect(await opsDb.researchSweep.count({ where: { runId, status: 'queued' } })).toBe(4)
    await research.finishRun(runId)
    await expect(
      research.extendResearchCap(runId, { id: ownerId, role: 'owner' }, null, emit)
    ).rejects.toThrow('needs a reason')
  })

  it('stop ends the sweep before its next turn; resume re-queues from a region', async () => {
    const w = await world()
    const { runId } = await research.startResearchRun({
      enquiryId: w.enquiryId,
      groupIds: [w.groups[1]!],
      startedById: ownerId,
      emit,
    })
    await research.stopResearchRun(runId, ownerId)
    const uae = await opsDb.researchSweep.findFirstOrThrow({
      where: { runId, region: 'uae' },
      select: { id: true },
    })
    const r = replay([])
    const out = await research.runOneSweep(uae.id, { transport: r.t, ledger: new FakeLedger() })
    expect(out.status).toBe('stopped')
    expect(r.sweepCalls()).toBe(0)
    const done = await research.finishRun(runId)
    expect(done.status).toBe('stopped')
    const run = await opsDb.researchRun.findUniqueOrThrow({
      where: { id: runId },
      select: { resumeFromRegion: true },
    })
    expect(run.resumeFromRegion).toBe('uae')
    await research.resumeResearchRun(runId, 'gcc', ownerId, emit)
    const after = await opsDb.researchRun.findUniqueOrThrow({
      where: { id: runId },
      select: { status: true, stopRequestedAt: true },
    })
    expect(after).toEqual({ status: 'queued', stopRequestedAt: null })
    expect(await opsDb.researchSweep.count({ where: { runId, status: 'queued' } })).toBe(4)
    await opsDb.researchRun.update({ where: { id: runId }, data: { status: 'done' } })
  })

  it('a query that names the client fails the sweep and is logged', async () => {
    const w = await world()
    const { runId } = await research.startResearchRun({
      enquiryId: w.enquiryId,
      groupIds: [w.groups[1]!],
      startedById: ownerId,
      emit,
    })
    const uae = await opsDb.researchSweep.findFirstOrThrow({
      where: { runId, region: 'uae' },
      select: { id: true },
    })
    const leak = noteBlock(`tong dies for ${CLIENT} rig 7`)
    await expect(
      research.runOneSweep(uae.id, {
        transport: replay([msg(leak, 'tool_use', 1)]).t,
        ledger: new FakeLedger(),
      })
    ).rejects.toThrow('named the client')
    const s = await opsDb.researchSweep.findUniqueOrThrow({
      where: { id: uae.id },
      select: { status: true, costUsd: true },
    })
    expect(s.status).toBe('failed')
    expect(s.costUsd.toFixed(6)).toBe('0.018000')
    expect(
      await opsDb.identifierCheckRun.count({
        where: { subjectId: runId, direction: 'query', passed: false },
      })
    ).toBe(1)
    await opsDb.researchRun.update({ where: { id: runId }, data: { status: 'failed' } })
  })
})
