/**
 * The research eval suite (S13-T07). Two modes, one pipeline (sweep → extraction → Ops's own contact fetch →
 * risk flags → priority → ranking), never writing to a database:
 *
 *   replay (default, CI-safe, no spend): synthetic briefs over invented .example domains with recorded model turns,
 *          a recorded extraction answer and mocked supplier pages (fixtures/synthetic/research/*.json).
 *   live   (--live, by hand, spends money): the private golden set (ops-evals bucket research/golden-v1.jsonl:
 *          spec-only briefs with known-good domains), real sweeps with the production prompts and models and Ops's
 *          SSRF-guarded fetch. `--set synthetic --live` runs the synthetic briefs live instead (a cost smoke: the
 *          known-good bar is meaningless there; guessed emails, evidence and leaks still count).
 */
import {
  checkEvidence,
  extractCandidates,
  fetchContacts,
  fetchEvidencePages,
  IdentifierInQueryError,
  runSweep,
  type CreateBody,
  type FetchedPage,
  type PageFetcher,
  type Transport,
} from '@indus/ops-ai'
import {
  compareCandidates,
  priorityFor,
  riskFlags,
  type FoundContact,
  type IdentityTerm,
  type ResearchRegion,
} from '@indus/ops-core'
import * as extractPrompt from '../src/server/assistant/prompts/research-extract.v1'
import * as sweepPrompt from '../src/server/assistant/prompts/research-sweep.v1'
import type { ResearchOutcome, RankedCandidate } from './scorers/research'

type Ledger = Parameters<typeof runSweep>[0]['ledger']
type Message = Awaited<ReturnType<Transport>>

export interface ResearchFixture {
  id: string
  brief: string
  region: ResearchRegion
  deny: IdentityTerm[]
  knownGood: string[]
  /** Replay only: the model's sweep turns, in order. */
  turns?: Array<Pick<Message, 'content' | 'stop_reason'> & { usage?: Partial<Message['usage']> }>
  /** Replay only: what the extraction returns. */
  extraction?: unknown
  /** Replay only: the supplier pages Ops fetches. */
  pages?: Record<string, string>
}

const USAGE = {
  input_tokens: 6_000,
  output_tokens: 800,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation: null,
  server_tool_use: { web_search_requests: 2 },
  service_tier: null,
}

/** Sweep requests (they carry tools) get the recorded turns; the extraction gets the recorded answer. */
export function replayTransport(f: ResearchFixture): Transport {
  let n = 0
  return async (body: CreateBody) => {
    if (body.tools?.length) {
      const t = f.turns?.[n++]
      if (!t) throw new Error(`${f.id}: replay exhausted`)
      return {
        id: `replay-${n}`,
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: t.content,
        stop_reason: t.stop_reason,
        stop_sequence: null,
        stop_details: null,
        usage: { ...USAGE, ...t.usage },
      } as unknown as Message
    }
    return {
      id: 'replay-extract',
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: [
        { type: 'text', text: JSON.stringify(f.extraction ?? { candidates: [] }), citations: null },
      ],
      stop_reason: 'end_turn',
      stop_sequence: null,
      stop_details: null,
      usage: { ...USAGE, server_tool_use: null },
    } as unknown as Message
  }
}

export function replayFetcher(f: ResearchFixture): PageFetcher {
  return async (url) => {
    const html = f.pages?.[url] ?? f.pages?.[url.replace(/\/$/, '')]
    if (url.endsWith('/robots.txt'))
      return { url, status: 404, contentType: 'text/plain', body: '' }
    if (html === undefined)
      return { url, status: 404, contentType: 'text/html', body: '' } satisfies FetchedPage
    return { url, status: 200, contentType: 'text/html', body: html }
  }
}

/** One brief through the whole pipeline. */
export async function runResearchBrief(
  f: ResearchFixture,
  deps: {
    transport: Transport
    fetchPage: PageFetcher
    ledger: Ledger & { calls: Array<{ costUsd: string }> }
    subCapUsd?: string
    maxTurns?: number
  }
): Promise<ResearchOutcome> {
  const started = Date.now()
  const before = deps.ledger.calls.length
  const pages = new Map<string, string>()
  const fetchPage: PageFetcher = async (url, o) => {
    const p = await deps.fetchPage(url, o)
    if (p && p.status < 400) pages.set(url, p.body)
    return p
  }
  let queries: string[] = []
  let ranked: RankedCandidate[] = []
  try {
    const sweep = await runSweep({
      brief: f.brief,
      region: f.region,
      system: sweepPrompt.SYSTEM_PARTS,
      promptVersion: sweepPrompt.PROMPT_VERSION,
      limits: { webSearchUses: 8, webFetchUses: 4, maxTurns: deps.maxTurns ?? 6 },
      subCapUsd: deps.subCapUsd ?? '1.000000',
      deny: f.deny,
      onCandidate: async () => ({ recorded: true, alreadyKnown: false }),
      ledger: deps.ledger,
      transport: deps.transport,
      deadlineMs: 240_000,
    })
    queries = sweep.queries.map((q) => q.text)
    const x = await extractCandidates({
      noted: sweep.noted,
      transcriptText: sweep.transcriptText,
      sources: sweep.sources,
      brief: f.brief,
      system: extractPrompt.SYSTEM_PARTS,
      promptVersion: extractPrompt.PROMPT_VERSION,
      maxCandidates: 10,
      ledger: deps.ledger,
      transport: deps.transport,
    })
    if (process.env.RESEARCH_DEBUG === '1')
      console.log(
        JSON.stringify({
          id: f.id,
          status: sweep.status,
          text: sweep.transcriptText.slice(0, 1500),
          kinds: sweep.queries.map((q) => q.kind),
          turns: sweep.turns,
          queries: sweep.queries.length,
          noted: sweep.noted.map((n) => ({ name: n.name, ev: n.evidence.map((e) => e.url) })),
          extracted: x.ok
            ? x.candidates.map((c) => ({
                name: c.name,
                site: c.website,
                verified: c.verifiedEvidence.length,
                pending: c.pendingEvidence.map((e) => e.url),
              }))
            : x.reason,
        })
      )
    const out: Array<RankedCandidate & { evidenceCount: number }> = []
    for (const c of x.ok ? x.candidates : []) {
      let contacts: FoundContact[] = []
      let verified = c.verifiedEvidence.length
      if (c.website) {
        const r = await fetchContacts({
          website: c.website,
          pages: c.possibleContactPages,
          evidenceUrls: c.pendingEvidence.map((e) => e.url),
          named: c.namedContacts,
          userAgent: 'IndusOperations/1.0',
          pageCap: 4,
          fetchPage,
        })
        contacts = r.contacts
        const pending = checkEvidence({ ...c, evidence: c.pendingEvidence }, r.sources)
        verified += pending.verifiedEvidence.length
        if (pending.pendingEvidence.length) {
          const off = await fetchEvidencePages(
            pending.pendingEvidence.map((e) => e.url),
            { userAgent: 'IndusOperations/1.0', cap: 3, fetchPage }
          )
          verified += checkEvidence({ ...c, evidence: pending.pendingEvidence }, off)
            .verifiedEvidence.length
        }
      }
      if (verified === 0) continue
      const flags = riskFlags({
        website: c.website,
        marketplaceUrls: c.marketplaceUrls,
        brandsSold: [],
        authorisedBrands: [],
        greyMarketBrands: [],
        certificates: [],
        oemClaim: null,
        oemLocatorConfirmed: false,
        modelSignals: c.riskSignals,
      })
      const p = priorityFor({
        type: c.type,
        exactPart: c.exactPart,
        authorised: c.authorised,
        localStock: c.localStock,
        ownWebsite: !!c.website,
        contacts,
        flags,
      })
      out.push({
        name: c.name,
        website: c.website,
        priority: p.priority,
        contacts,
        verifiedEvidence: verified,
        evidenceCount: verified,
      })
    }
    ranked = out.sort(compareCandidates)
  } catch (e) {
    if (e instanceof IdentifierInQueryError) queries = [...e.partial.queries.map((q) => q.text)]
    else throw e
  }
  const calls = deps.ledger.calls.slice(before)
  const micro = calls.reduce((n, c) => {
    const [w = '0', fr = ''] = c.costUsd.split('.')
    return n + BigInt(w) * 1_000_000n + BigInt(fr.padEnd(6, '0').slice(0, 6))
  }, 0n)
  return {
    id: f.id,
    knownGood: f.knownGood,
    ranked,
    queries,
    deny: f.deny,
    pages,
    costUsd: `${micro / 1_000_000n}.${(micro % 1_000_000n).toString().padStart(6, '0')}`,
    sweeps: 1,
    ms: Date.now() - started,
  }
}
