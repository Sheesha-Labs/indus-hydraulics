import type Anthropic from '@anthropic-ai/sdk'
import type { IdentityTerm } from '@indus/ops-core'
import { describe, expect, it } from 'vitest'
import type { Price } from '../cost'
import type { AiCallRecord, AiLedger, ReserveInput } from '../ledger'
import type { CreateBody, Transport } from '../structured-call'
import { BriefNotSafeError, buildBrief, groupSignature } from './brief'
import { checkEvidence, type ExtractedCandidate } from './extract'
import { fetchContacts, fetchEvidencePages, type FetchedPage } from './fetch-contacts'
import { addUsd, gteUsd, subUsd } from './money'
import { parseRobots } from './robots'
import { SourceTexts } from './sources'
import { IdentifierInQueryError, runSweep, type SweepInput } from './sweep'
import { researchTools } from './tools'

/**
 * S13-T01 replay tests: recorded-shape message sequences over invented .example domains, no network. Budget stop
 * mid-sweep, the stop flag, pause_turn continuation, a query naming the client, evidence that is not on its page,
 * and contacts verified only on the supplier's own pages.
 */
const PRICE: Price = {
  inputPerM: '4.0000',
  outputPerM: '20.0000',
  cacheReadPerM: '0.2000',
  cacheWrite5mPerM: '5.0000',
  cacheWrite1hPerM: '8.0000',
  webSearchPerK: '10.0000',
}

class FakeLedger implements AiLedger {
  refuse = false
  reserves: ReserveInput[] = []
  settles: Array<[string, string]> = []
  calls: AiCallRecord[] = []
  async prices(): Promise<Price> {
    return PRICE
  }
  async reserve(input: ReserveInput): Promise<string | null> {
    this.reserves.push(input)
    return this.refuse ? null : `r${this.reserves.length}`
  }
  async settle(id: string, actual: string): Promise<void> {
    this.settles.push([id, actual])
  }
  async record(call: AiCallRecord): Promise<string | undefined> {
    this.calls.push(call)
    return `c${this.calls.length}`
  }
}

type Block = Anthropic.Beta.Messages.BetaContentBlock

/** One turn: 1,000 input and 200 output tokens (USD 0.008) plus USD 0.01 per search. */
function turn(content: Block[], stop: Anthropic.Beta.Messages.BetaStopReason, searches = 0) {
  return {
    id: 'msg_replay',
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
      server_tool_use: { web_search_requests: searches, web_fetch_requests: 0 },
      service_tier: null,
    },
  } as unknown as Anthropic.Beta.Messages.BetaMessage
}

const search = (id: string, query: string): Block =>
  ({ type: 'server_tool_use', id, name: 'web_search', input: { query } }) as unknown as Block

const results = (id: string, rows: { url: string; title: string }[]): Block =>
  ({
    type: 'web_search_tool_result',
    tool_use_id: id,
    content: rows.map((r) => ({
      type: 'web_search_result',
      url: r.url,
      title: r.title,
      encrypted_content: 'x',
      page_age: null,
    })),
  }) as unknown as Block

const fetched = (id: string, url: string, text: string): Block =>
  ({
    type: 'web_fetch_tool_result',
    tool_use_id: id,
    content: {
      type: 'web_fetch_result',
      url,
      retrieved_at: null,
      content: {
        type: 'document',
        title: null,
        citations: null,
        source: { type: 'text', media_type: 'text/plain', data: text },
      },
    },
  }) as unknown as Block

const note = (id: string, name: string, url: string, quote: string): Block =>
  ({
    type: 'tool_use',
    id,
    name: 'note_candidate',
    input: {
      name,
      website: url,
      country: 'AE',
      city: 'Jebel Ali',
      typeGuess: 'stockist',
      listsText: 'Wellhead penetrators',
      evidence: [{ url, quote }],
      possibleContactPages: [],
      regionFound: 'uae',
    },
  }) as unknown as Block

const text = (t: string): Block => ({ type: 'text', text: t, citations: null }) as unknown as Block

function transport(turns: Anthropic.Beta.Messages.BetaMessage[]): {
  t: Transport
  bodies: CreateBody[]
} {
  const bodies: CreateBody[] = []
  let n = 0
  return {
    bodies,
    t: async (body) => {
      bodies.push(structuredClone(body))
      const r = turns[n++]
      if (!r) throw new Error('replay exhausted')
      return r
    },
  }
}

const DENY: IdentityTerm[] = [{ term: 'Sample Client Oilfield', kind: 'company_name' }]

function input(t: Transport, ledger: FakeLedger, over: Partial<SweepInput> = {}): SweepInput {
  return {
    brief: 'Parts:\n- WHP-5K-4AWG penetrator · 4 sets',
    region: 'uae',
    system: [{ id: 's', text: 'Find suppliers.' }],
    promptVersion: 'research_sweep@1',
    limits: { webSearchUses: 4, webFetchUses: 3, maxTurns: 6 },
    subCapUsd: '1.000000',
    deny: DENY,
    onCandidate: async () => ({ recorded: true, alreadyKnown: false }),
    ledger,
    transport: t,
    ...over,
  }
}

describe('runSweep', () => {
  it('records candidates, sends tool results, ends on end_turn and costs every turn', async () => {
    const ledger = new FakeLedger()
    const recorded: string[] = []
    const { t, bodies } = transport([
      turn(
        [
          search('s1', 'WHP-5K-4AWG wellhead penetrator UAE stockist'),
          results('s1', [{ url: 'https://downhole.example/p/whp', title: 'WHP-5K-4AWG in stock' }]),
          note(
            'n1',
            'Example Downhole Supplies',
            'https://downhole.example/p/whp',
            'WHP-5K-4AWG in stock'
          ),
        ],
        'tool_use',
        1
      ),
      turn([text('Found one stockist in Jebel Ali.')], 'end_turn'),
    ])
    const r = await runSweep(
      input(t, ledger, {
        onCandidate: async (c) => {
          recorded.push(c.name)
          return { recorded: true, alreadyKnown: false }
        },
      })
    )
    expect(r.status).toBe('done')
    expect(r.turns).toBe(2)
    expect(recorded).toEqual(['Example Downhole Supplies'])
    // turn 1: 0.004 + 0.004 + 0.01 search; turn 2: 0.008
    expect(r.costUsd).toBe('0.026000')
    expect(ledger.calls.map((c) => c.purpose)).toEqual(['research', 'research'])
    expect(r.queries).toEqual([
      { kind: 'search', text: 'WHP-5K-4AWG wellhead penetrator UAE stockist', turn: 1 },
    ])
    // The tool result went back as the next user turn, and the system prompt is cached.
    const second = bodies[1]!.messages.at(-1)!
    expect(second.role).toBe('user')
    expect(JSON.stringify(second.content)).toContain('"recorded\\":true')
    expect(JSON.stringify(bodies[0]!.system)).toContain('"ttl":"1h"')
    expect(bodies[0]!.tools!.map((x) => (x as { name: string }).name)).toEqual([
      'web_search',
      'web_fetch',
      'note_candidate',
    ])
  })

  it('stops at the sub-cap between turns', async () => {
    const ledger = new FakeLedger()
    const loop = () =>
      turn(
        [search('s', 'penetrator 5 kV'), note('n', 'Example A', 'https://a.example', 'penetrator')],
        'tool_use',
        4
      )
    const { t } = transport([loop(), loop(), loop()])
    const r = await runSweep(input(t, ledger, { subCapUsd: '0.090000' }))
    // 0.048 a turn: after two turns 0.096 ≥ 0.09
    expect(r).toMatchObject({ status: 'budget_reached', turns: 2, costUsd: '0.096000' })
  })

  it('the stop flag ends the sweep before the next turn', async () => {
    const ledger = new FakeLedger()
    let stop = false
    const { t } = transport([
      turn([note('n', 'Example A', 'https://a.example', 'penetrator')], 'tool_use'),
      turn([text('more')], 'end_turn'),
    ])
    const r = await runSweep(
      input(t, ledger, {
        shouldStop: () => stop,
        onCandidate: async () => {
          stop = true
          return { recorded: true, alreadyKnown: false }
        },
      })
    )
    expect(r).toMatchObject({ status: 'stopped', turns: 1 })
  })

  it('continues a paused turn and counts it', async () => {
    const ledger = new FakeLedger()
    const { t, bodies } = transport([
      turn([search('s', 'penetrator 3-1/8in 5000 psi')], 'pause_turn', 1),
      turn([text('done')], 'end_turn'),
    ])
    const r = await runSweep(input(t, ledger))
    expect(r).toMatchObject({ status: 'done', turns: 2 })
    expect(bodies[1]!.messages.at(-1)!.role).toBe('assistant')
  })

  it('a query that names the client stops the sweep, after its cost is recorded', async () => {
    const ledger = new FakeLedger()
    const { t } = transport([
      turn([search('s', 'penetrators for Sample Client Oilfield rig 7')], 'end_turn', 1),
    ])
    const err = await runSweep(input(t, ledger)).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(IdentifierInQueryError)
    expect((err as IdentifierInQueryError).partial.costUsd).toBe('0.018000')
    expect(ledger.calls).toHaveLength(1)
  })

  it('a monthly budget refusal pauses research without calling the model', async () => {
    const ledger = new FakeLedger()
    ledger.refuse = true
    const { t, bodies } = transport([])
    const r = await runSweep(input(t, ledger))
    expect(r.status).toBe('budget_paused')
    expect(bodies).toHaveLength(0)
  })

  it('a turn that ran out of searches continues with a fresh request', async () => {
    const ledger = new FakeLedger()
    const spent = {
      type: 'web_search_tool_result',
      tool_use_id: 's2',
      content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' },
    } as unknown as Block
    const { t, bodies } = transport([
      turn(
        [search('s1', 'penetrator 5 kV'), spent, text('The search tool hit its limit.')],
        'end_turn',
        4
      ),
      turn([note('n', 'Example A', 'https://a.example', 'penetrator')], 'tool_use'),
      turn([text('done')], 'end_turn'),
    ])
    const r = await runSweep(input(t, ledger))
    expect(r).toMatchObject({ status: 'done', turns: 3 })
    expect(r.noted).toHaveLength(1)
    expect(JSON.stringify(bodies[1]!.messages.at(-1))).toContain('You have more searches now')
  })

  it('a refusal ends the sweep as failed', async () => {
    const ledger = new FakeLedger()
    const { t } = transport([turn([], 'refusal')])
    const r = await runSweep(input(t, ledger))
    expect(r.status).toBe('failed')
  })

  it('a malformed note is answered with an error and not recorded', async () => {
    const ledger = new FakeLedger()
    const bad = {
      type: 'tool_use',
      id: 'x',
      name: 'note_candidate',
      input: { name: 'X' },
    } as unknown as Block
    const seen: string[] = []
    const { t } = transport([turn([bad], 'tool_use'), turn([text('ok')], 'end_turn')])
    const r = await runSweep(
      input(t, ledger, {
        onCandidate: async (c) => {
          seen.push(c.name)
          return { recorded: true, alreadyKnown: false }
        },
      })
    )
    expect(r.status).toBe('done')
    expect(seen).toEqual([])
  })
})

describe('evidence and sources', () => {
  it('a quote counts only on its own page', () => {
    const s = new SourceTexts()
    s.add('https://downhole.example/p/whp/', 'Penetrator WHP-5K-4AWG   in stock, 6 sets')
    const c = {
      evidence: [
        { url: 'https://downhole.example/p/whp', quote: 'WHP-5K-4AWG in stock' },
        { url: 'https://other.example/', quote: 'WHP-5K-4AWG in stock' },
        { url: 'https://downhole.example/p/whp', quote: 'ships worldwide' },
      ],
    } as ExtractedCandidate
    const r = checkEvidence(c, s)
    expect(r.verifiedEvidence).toHaveLength(1)
    expect(r.pendingEvidence).toHaveLength(2)
  })

  it('fetched page text counts as a source in a sweep', async () => {
    const ledger = new FakeLedger()
    const { t } = transport([
      turn(
        [fetched('f', 'https://maker.example/range', 'Own design 5 kV #4 AWG penetrator')],
        'end_turn'
      ),
    ])
    const r = await runSweep(input(t, ledger))
    expect(r.sources.supports('https://maker.example/range', 'own design 5 kv #4 awg')).toBe(true)
  })
})

describe('buildBrief', () => {
  const lines = [
    {
      lineNo: 6,
      partNumber: 'WHP-5K-4AWG',
      description: 'Wellhead penetrator, 5 kV',
      qty: '4',
      uom: 'sets',
    },
  ]

  it('carries the parts, the policy and Dubai, and a stable signature', () => {
    const b = buildBrief({
      groupName: 'ESP wellhead penetrators',
      lines,
      policy: 'exact_only',
      doNotOffer: ['WHP-5K-4AWG-H29'],
      deny: DENY,
    })
    expect(b.text).toContain('WHP-5K-4AWG')
    expect(b.text).toContain('Do not offer: WHP-5K-4AWG-H29')
    expect(b.text).toContain('Deliver to: Dubai, UAE')
    expect(b.signature).toBe(groupSignature([...lines]))
  })

  it('refuses a brief that names the client', () => {
    expect(() =>
      buildBrief({
        groupName: 'Sample Client Oilfield spares',
        lines,
        policy: 'unknown',
        doNotOffer: [],
        deny: DENY,
      })
    ).toThrow(BriefNotSafeError)
  })
})

describe('fetchContacts', () => {
  const site = 'https://downhole.example'
  function pages(map: Record<string, { status?: number; body: string; type?: string }>) {
    const asked: string[] = []
    const fetchPage = async (url: string): Promise<FetchedPage | null> => {
      asked.push(url)
      const p = map[url]
      if (!p) return { url, status: 404, contentType: 'text/html', body: '' }
      return { url, status: p.status ?? 200, contentType: p.type ?? 'text/html', body: p.body }
    }
    return { asked, fetchPage }
  }

  it('returns only what is on the page, honours robots and refuses other domains', async () => {
    const { asked, fetchPage } = pages({
      [`${site}/robots.txt`]: { body: 'User-agent: *\nDisallow: /private', type: 'text/plain' },
      [`${site}/`]: { body: '<footer>Call +971 4 880 2140</footer>' },
      [`${site}/contact`]: {
        body: '<a href="mailto:sales@downhole.example">Email</a> and design@agency.example',
      },
    })
    const r = await fetchContacts({
      website: site,
      pages: [`${site}/private/team`, 'https://elsewhere.example/contact'],
      named: [{ kind: 'email', value: 'ceo@downhole.example', url: 'https://directory.example/x' }],
      userAgent: 'IndusOperations/1.0',
      pageCap: 4,
      fetchPage,
    })
    const byValue = Object.fromEntries(r.contacts.map((c) => [c.value, c.verification]))
    expect(byValue).toEqual({
      '+971 4 880 2140': 'on_page',
      'sales@downhole.example': 'on_page',
      'design@agency.example': 'directory_only',
      'ceo@downhole.example': 'directory_only',
    })
    expect(r.robotsBlocked).toBe(true)
    expect(asked).not.toContain(`${site}/private/team`)
    expect(asked).not.toContain('https://elsewhere.example/contact')
    expect(r.pages.find((p) => p.url.startsWith('https://elsewhere'))?.outcome).toBe('off_domain')
  })

  it('stops at the page cap', async () => {
    const { asked, fetchPage } = pages({})
    await fetchContacts({
      website: site,
      pages: [`${site}/a`, `${site}/b`, `${site}/c`, `${site}/d`, `${site}/e`],
      userAgent: 'IndusOperations/1.0',
      pageCap: 4,
      fetchPage,
    })
    expect(asked.filter((u) => !u.endsWith('robots.txt'))).toHaveLength(4)
  })
})

describe('fetchEvidencePages', () => {
  it('reads evidence pages on other sites to check quotes, honouring robots and the cap', async () => {
    const asked: string[] = []
    const fetchPage = async (url: string): Promise<FetchedPage | null> => {
      asked.push(url)
      if (url === 'https://directory.example/robots.txt')
        return {
          url,
          status: 200,
          contentType: 'text/plain',
          body: 'User-agent: *\nDisallow: /private',
        }
      if (url.endsWith('/robots.txt'))
        return { url, status: 404, contentType: 'text/plain', body: '' }
      return {
        url,
        status: 200,
        contentType: 'text/html',
        body: `<p>Listing ${url}: API 140 screens</p>`,
      }
    }
    const s = await fetchEvidencePages(
      [
        'https://directory.example/listing/1',
        'https://directory.example/private/2',
        'http://plain.example/x',
        'https://maker.example/a',
        'https://maker.example/b',
      ],
      { userAgent: 'IndusOperations/1.0', cap: 2, fetchPage }
    )
    expect(s.supports('https://directory.example/listing/1', 'API 140 screens')).toBe(true)
    expect(asked).not.toContain('https://directory.example/private/2')
    expect(asked).not.toContain('http://plain.example/x')
    expect(asked.filter((u) => !u.endsWith('robots.txt'))).toHaveLength(2)
  })
})

describe('robots and money', () => {
  it('our own group wins over *, longest rule wins', () => {
    const p = parseRobots(
      'User-agent: *\nDisallow: /\n\nUser-agent: IndusOperations\nDisallow: /admin\nAllow: /admin/contact',
      'IndusOperations/1.0'
    )
    expect(p('/products')).toBe(true)
    expect(p('/admin/x')).toBe(false)
    expect(p('/admin/contact')).toBe(true)
    expect(parseRobots('User-agent: *\nDisallow: /', 'IndusOperations/1.0')('/')).toBe(false)
  })

  it('adds and compares 6-decimal USD exactly', () => {
    expect(addUsd('0.100000', '0.200000')).toBe('0.300000')
    expect(subUsd('0.1', '0.3')).toBe('0.000000')
    expect(gteUsd('5.000000', '5')).toBe(true)
  })

  it('tool list is in a fixed order and skips fetch when it has no uses', () => {
    expect(
      researchTools({ webSearchUses: 4, webFetchUses: 0 }).map((t) => (t as { name: string }).name)
    ).toEqual(['web_search', 'note_candidate'])
  })
})
