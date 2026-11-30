import type Anthropic from '@anthropic-ai/sdk'
import {
  REGION_LABEL,
  scanQuery,
  type Finding,
  type IdentityTerm,
  type ResearchRegion,
} from '@indus/ops-core'
import { monthKey } from '../budget'
import { buildSystem, type SystemPart } from '../cache-layout'
import { costUsd, estimateUsd, parsePrice, tokenCounts, type Price } from '../cost'
import type { AiLedger } from '../ledger'
import { MODELS } from '../models'
import { SERVER_FALLBACK_BETA, type CreateBody, type Transport } from '../structured-call'
import { addUsd, gteUsd, microToUsd, usdToMicro } from './money'
import { SourceTexts } from './sources'
import { NOTE_CANDIDATE, noteCandidateSchema, researchTools, type NotedCandidate } from './tools'

/**
 * One research sweep: one trade group in one region (S13-T01). Opus 5.5 with web search, web fetch and the
 * note_candidate client tool, driven by a manual loop rather than the SDK Tool Runner: the pinned SDK (0.92) does
 * not resume `pause_turn` in the runner, and every turn must be followed by three checks the runner has no hook for.
 *
 * After each model turn, in this order:
 *  1. the turn's cost is settled and recorded (purpose research) — spend is never lost, whatever follows;
 *  2. every search query and fetched URL that ran (server_tool_use blocks, including those issued from the dynamic
 *     filter's code) is reported and scanned against the client deny list; a hit ends the sweep with
 *     IdentifierInQueryError. Server-tool searches run inside the API call, so a query cannot be stopped before it
 *     runs: the guarantee is that the model never receives client identity (the brief is checked before the first
 *     call) and that any leak is caught after one turn and stops the run;
 *  3. the sub-cap (spent ≥ cap → budget_reached), the stop flag (stopped) and the turn cap.
 *
 * `max_uses` bounds what one turn can overshoot the cap by.
 */
export interface ExecutedQuery {
  kind: 'search' | 'fetch' | 'code'
  text: string
  turn: number
}

export type SweepStatus = 'done' | 'stopped' | 'budget_reached' | 'budget_paused' | 'failed'

export interface SweepInput {
  brief: string
  region: ResearchRegion
  system: readonly SystemPart[]
  promptVersion: string
  limits: { webSearchUses: number; webFetchUses: number; maxTurns: number }
  /** 6-decimal USD. */
  subCapUsd: string
  deny: readonly IdentityTerm[]
  /** Checked before each turn: the stop button. */
  shouldStop?: () => Promise<boolean> | boolean
  /** Runs the note_candidate tool: records the row; `alreadyKnown` lets the model move on. */
  onCandidate: (c: NotedCandidate) => Promise<{ recorded: boolean; alreadyKnown: boolean }>
  onQueries?: (q: readonly ExecutedQuery[]) => Promise<void> | void
  actionId?: string | null
  enquiryId?: string | null
  maxTokens?: number
  /** Wall-clock budget for the sweep: no new turn starts after it (the Inngest step has 300 s). */
  deadlineMs?: number
  ledger: AiLedger
  transport: Transport
  now?: () => Date
}

export interface SweepResult {
  status: SweepStatus
  reason: string | null
  /** 6-decimal USD, every turn of this sweep. */
  costUsd: string
  turns: number
  queries: ExecutedQuery[]
  noted: NotedCandidate[]
  sources: SourceTexts
  /** The model's own text, for the extraction pass. */
  transcriptText: string
  callIds: string[]
}

export class IdentifierInQueryError extends Error {
  constructor(
    readonly query: ExecutedQuery,
    readonly findings: readonly Finding[],
    readonly partial: Omit<SweepResult, 'status' | 'reason'>
  ) {
    super('A research query named the client; the run is stopped')
    this.name = 'IdentifierInQueryError'
  }
}

type Msg = Anthropic.Beta.Messages.BetaMessageParam
type Block = Anthropic.Beta.Messages.BetaContentBlock

const REGION_HINT: Readonly<Record<ResearchRegion, string>> = {
  uae: 'Search for suppliers in the United Arab Emirates (Dubai, Jebel Ali, Sharjah, Abu Dhabi, Ajman).',
  gcc: 'Search for suppliers elsewhere in the GCC: Saudi Arabia, Oman, Qatar, Bahrain and Kuwait.',
  india: 'Search for manufacturers and exporters in India.',
  oem_authorised:
    'Search for the original maker and its authorised distributors serving the Middle East (maker locator pages).',
  china: 'Search for manufacturers and exporters in China with websites of their own.',
}

export function sweepUser(brief: string, region: ResearchRegion): string {
  return [
    `<brief>\n${brief}\n</brief>`,
    `<region name="${REGION_LABEL[region]}">${REGION_HINT[region]}</region>`,
    'Record each supplier you find with note_candidate. When you have searched this region well, stop.',
  ].join('\n')
}

function serverQueries(content: readonly Block[], turn: number): ExecutedQuery[] {
  const out: ExecutedQuery[] = []
  for (const b of content) {
    if (b.type !== 'server_tool_use') continue
    const input = b.input as Record<string, unknown>
    if (b.name === 'web_search' && typeof input.query === 'string')
      out.push({ kind: 'search', text: input.query, turn })
    else if (b.name === 'web_fetch' && typeof input.url === 'string')
      out.push({ kind: 'fetch', text: input.url, turn })
    else out.push({ kind: 'code', text: JSON.stringify(input), turn })
  }
  return out
}

function collectSources(content: readonly Block[], sources: SourceTexts): string[] {
  const text: string[] = []
  for (const b of content) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      for (const r of b.content) sources.add(r.url, r.title)
    } else if (b.type === 'web_fetch_tool_result' && b.content.type === 'web_fetch_result') {
      const doc = b.content.content
      if (doc.source.type === 'text') sources.add(b.content.url, doc.source.data)
      if (doc.title) sources.add(b.content.url, doc.title)
    } else if (b.type === 'text') {
      text.push(b.text)
      for (const c of b.citations ?? [])
        if (c.type === 'web_search_result_location') sources.add(c.url, c.cited_text)
    }
  }
  return text
}

/** A web search or fetch in this turn failed because the request's max_uses was spent. */
function usesExceeded(content: readonly Block[]): boolean {
  return content.some(
    (b) =>
      (b.type === 'web_search_tool_result' || b.type === 'web_fetch_tool_result') &&
      !Array.isArray(b.content) &&
      (b.content as { type?: string; error_code?: string }).error_code === 'max_uses_exceeded'
  )
}

function turnEstimate(price: Price, chars: number, maxTokens: number, searches: number): string {
  const tokens = estimateUsd({ chars, maxTokens, price })
  // searches × (USD per thousand × 10^4) / 1000 → USD × 10^4; to micro-dollars ÷ 100.
  const searchMicro = (BigInt(searches) * parsePrice(price.webSearchPerK)) / 100n / 1000n
  return microToUsd(usdToMicro(tokens) + searchMicro)
}

export async function runSweep(i: SweepInput): Promise<SweepResult> {
  const now = i.now ?? (() => new Date())
  const model = MODELS.opus
  const maxTokens = i.maxTokens ?? 16_000
  const system = buildSystem(i.system)
  const tools = researchTools(i.limits)
  const systemChars = i.system.reduce((n, p) => n + p.text.length, 0)
  const price = await i.ledger.prices(model, now())

  const messages: Msg[] = [{ role: 'user', content: sweepUser(i.brief, i.region) }]
  const sources = new SourceTexts()
  const queries: ExecutedQuery[] = []
  const noted: NotedCandidate[] = []
  const transcript: string[] = []
  const callIds: string[] = []
  let spent = '0.000000'
  let turns = 0

  const result = (status: SweepStatus, reason: string | null): SweepResult => ({
    status,
    reason,
    costUsd: spent,
    turns,
    queries,
    noted,
    sources,
    transcriptText: transcript.join('\n\n'),
    callIds,
  })

  const startedAt = Date.now()
  while (turns < i.limits.maxTurns) {
    if (await i.shouldStop?.()) return result('stopped', 'Stopped by a person')
    if (i.deadlineMs !== undefined && Date.now() - startedAt > i.deadlineMs)
      return result('done', 'Time limit reached')
    if (gteUsd(spent, i.subCapUsd)) return result('budget_reached', 'Sub-cap reached')

    const chars = systemChars + JSON.stringify(messages).length
    const reservationId = await i.ledger.reserve({
      month: monthKey(now()),
      estUsd: turnEstimate(price, chars, maxTokens, i.limits.webSearchUses),
      purpose: 'research',
      actionId: i.actionId ?? null,
    })
    if (reservationId === null)
      return result('budget_paused', 'The monthly Assistant budget paused research')

    const body: CreateBody = {
      model,
      max_tokens: maxTokens,
      system,
      tools,
      messages,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      betas: [SERVER_FALLBACK_BETA as Anthropic.Beta.AnthropicBeta],
      fallbacks: 'default',
    }
    const started = Date.now()
    const base = {
      actionId: i.actionId ?? null,
      enquiryId: i.enquiryId ?? null,
      purpose: 'research' as const,
      model,
      promptVersion: i.promptVersion,
      effort: 'medium',
      reservationId,
    }
    let res: Anthropic.Beta.Messages.BetaMessage
    try {
      res = await i.transport(body)
    } catch (e) {
      await i.ledger.settle(reservationId, '0.000000')
      await i.ledger.record({
        ...base,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        cacheWrite1hTokens: 0,
        webSearches: 0,
        costUsd: '0.000000',
        latencyMs: Date.now() - started,
        ok: false,
        error: e instanceof Error ? e.message.slice(0, 300) : 'request failed',
      })
      throw e
    }

    turns += 1
    const cost = costUsd(res.usage, price)
    spent = addUsd(spent, cost)
    await i.ledger.settle(reservationId, cost)
    const id = await i.ledger.record({
      ...base,
      model: res.model || model,
      ...tokenCounts(res.usage),
      costUsd: cost,
      latencyMs: Date.now() - started,
      ok: res.stop_reason !== 'refusal',
      stopReason: res.stop_reason,
    })
    if (typeof id === 'string') callIds.push(id)

    transcript.push(...collectSources(res.content, sources))
    const ran = serverQueries(res.content, turns)
    queries.push(...ran)
    if (ran.length) await i.onQueries?.(ran)
    for (const q of ran) {
      const findings = scanQuery(q.text, i.deny)
      if (findings.length) {
        const { status: _s, reason: _r, ...partial } = result('failed', null)
        throw new IdentifierInQueryError(q, findings, partial)
      }
    }

    messages.push({ role: 'assistant', content: res.content as unknown as Msg['content'] })

    if (res.stop_reason === 'pause_turn') continue
    // The search allowance of one request ran out (the dynamic filter's code spends it fast) and the model stopped:
    // a new request has a fresh allowance, so carry on within the turn cap and the sub-cap.
    if (res.stop_reason === 'end_turn' && usesExceeded(res.content) && turns < i.limits.maxTurns) {
      messages.push({
        role: 'user',
        content:
          'You have more searches now. Continue searching this region, and record each supplier you find with note_candidate.',
      })
      continue
    }
    if (res.stop_reason === 'refusal')
      return result(
        'failed',
        `Declined by the model (${res.stop_details?.category ?? 'no category'})`
      )
    if (res.stop_reason !== 'tool_use')
      return result('done', res.stop_reason === 'end_turn' ? null : res.stop_reason)

    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = []
    for (const b of res.content) {
      if (b.type !== 'tool_use') continue
      if (b.name !== NOTE_CANDIDATE) {
        results.push({
          type: 'tool_result',
          tool_use_id: b.id,
          is_error: true,
          content: 'Unknown tool',
        })
        continue
      }
      const parsed = noteCandidateSchema.safeParse(b.input)
      if (!parsed.success) {
        results.push({
          type: 'tool_result',
          tool_use_id: b.id,
          is_error: true,
          content: `Not recorded: ${parsed.error.issues[0]?.message ?? 'invalid input'}`,
        })
        continue
      }
      noted.push(parsed.data)
      const r = await i.onCandidate(parsed.data)
      results.push({
        type: 'tool_result',
        tool_use_id: b.id,
        content: JSON.stringify({ recorded: r.recorded, alreadyKnown: r.alreadyKnown }),
      })
    }
    messages.push({ role: 'user', content: results })
  }
  return result('done', 'Turn cap reached')
}
