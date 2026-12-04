/**
 * The Assistant eval runner (S05-T04, ADR-25, CLAUDE.md §9.11 and §13.6). A prompt or model change runs this
 * first; the scores and the cost go in the PR.
 *
 *   bun run --filter @indus/ops eval -- --suite classify --set synthetic --model claude-haiku-5-5
 *   bun run --filter @indus/ops eval -- --suite link --set golden
 *   bun run --filter @indus/ops eval -- --suite learn                       (S07-T05, learn-preferences@1)
 *   bun run --filter @indus/ops eval -- --suite extract [--model …] [--repeat 2] (S08-T02; extract_lines@2 since S09-T04)
 *   bun run --filter @indus/ops eval -- --suite qualify                     (S09-T06, qualify_enquiry@1)
 *   bun run --filter @indus/ops eval -- --suite identifier [--set golden]   (S12-T01b; identifier_check@2 since S37-T05; recall 100%; --only <id> --repeat n)
 *   bun run --filter @indus/ops eval -- --suite research [--set golden] [--live] [--limit n]  (S13-T07, research_sweep@1)
 *   bun run --filter @indus/ops eval -- --suite capture [--model …] [--limit n] [--only <variant>]  (S15-T01b, capture_supplier_quote@1)
 *   bun run --filter @indus/ops eval -- --suite recommend [--dry-run]       (S16-T04, recommend_sources@1; dry run = no model)
 *   bun run --filter @indus/ops eval -- --suite price [--dry-run]           (S17-T02, price_quotation@1; dry run = code reasons)
 *   bun run --filter @indus/ops eval -- --suite answer-question            (S31-T02, S35-T04 rfq_coverage: answer_question@2; 23 of 23)
 *   bun run --filter @indus/ops eval -- --suite tender-requirements [--only <case>]  (S32-T02, tender_requirements@1)
 *   bun run --filter @indus/ops eval -- --suite tender-query                 (S32-T03, tender_query_draft@1)
 *   bun run --filter @indus/ops eval -- --suite approved-makes               (S32-T04, approved_makes_check@1)
 *   bun run --filter @indus/ops eval -- --suite report-insights              (S33-T03, report_insights@1)
 *
 * It runs the real action code (propose + verify of classify_mail and link_mail) over fixtures, with an
 * in-memory ledger (no database writes) and the Messages API through OPS_ANTHROPIC_API_KEY (use the low-limit
 * dev key). Without a key, only the cases that need no model run, and the rest are reported as skipped.
 *
 * The golden set is private (real mail, labelled by Ayush) and lives only in the ops-evals bucket; golden.ts
 * copies it to $TMPDIR/ops-evals for the run. It is never written into the repository.
 */
import { tmpdir } from 'node:os'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  anthropicClient,
  anthropicTransport,
  structuredCall,
  type AiCallRecord,
  type AiLedger,
  type Price,
} from '@indus/ops-ai'
import {
  learnedPreferencesSchema,
  runDetectors,
  type LearnedPreferences,
  type LinkCandidate,
  type SenderRole,
} from '@indus/ops-core'
import classifyDef from '../src/server/assistant/actions/classify-mail'
import linkDef from '../src/server/assistant/actions/link-mail'
import qualifyDef from '../src/server/assistant/actions/qualify-enquiry'
import { PROMPT_VERSION as QUALIFY_PROMPT } from '../src/server/assistant/prompts/qualify-enquiry.v1'
import { gatheredOf, scoreQualify, type QualifyCase } from './scorers/qualify'
import type { ActionAi } from '../src/server/assistant/types'
import { headersFromFlags, NEW_TEXT_MAX, type MailInput } from '../src/server/mail/facts'
import { loadGolden } from './golden'
import {
  buildClientDenyList,
  runDeterministicCheck,
  type ClientIdentityFacts,
} from '@indus/ops-core'
import { judgeWithModel, type CheckContent } from '../src/server/identity/check'
import { factLines } from '../src/server/identity/fact-lines'
import { PROMPT_VERSION as IDENTIFIER_PROMPT } from '../src/server/assistant/prompts/identifier-check.v2'
import { scoreIdentifier, type IdentifierCase, type IdentifierOutcome } from './scorers/identifier'
import { scoreResearch } from './scorers/research'
import {
  replayFetcher,
  replayTransport,
  runResearchBrief,
  type ResearchFixture,
} from './research-suite'
import { runCaptureSuite } from './capture/suite'
import { runRecommendSuite } from './recommend/suite'
import { ANSWER_PROMPT, runAnswerSuite } from './answer-question/suite'
import { runTenderSuite, TENDER_REQUIREMENTS_PROMPT } from './tender-requirements/suite'
import { runTenderQuerySuite, TENDER_QUERY_PROMPT } from './tender-query/suite'
import { APPROVED_MAKES_PROMPT, runApprovedMakesSuite } from './approved-makes/suite'
import { REPORT_INSIGHTS_PROMPT, runReportInsightsSuite } from './report-insights/suite'
import { runPriceSuite } from './price/suite'
import { PROMPT_VERSION as PRICE_PROMPT } from '../src/server/assistant/prompts/price-quotation.v1'
import { PROMPT_VERSION as RECOMMEND_PROMPT } from '../src/server/assistant/prompts/recommend-sources.v1'
import { PROMPT_VERSION as CAPTURE_PROMPT_VERSION } from '../src/server/assistant/prompts/capture-supplier-quote.v1'
import { safePageFetcher } from '../src/server/sourcing/page-fetch'
import { scoreClassify, type ClassifyCase } from './scorers/classify'
import { scoreLink, type LinkCase } from './scorers/link'
import { scoreLearn, type LearnCase } from './scorers/learn'
import { scoreExtract, type ExpectedLine, type ExtractCaseResult } from './scorers/extract'
import {
  PROMPT_VERSION as EXTRACT_PROMPT_VERSION,
  unitReference,
} from '../src/server/assistant/prompts/extract-lines.v2'
import { buildCandidates, unsureShare } from '../src/server/intake/candidates'
import {
  ESCALATE_UNSURE_SHARE,
  ESCALATION_MODEL,
  EXTRACT_MODEL,
  planChunks,
  runExtraction,
  startingModel,
} from '../src/server/intake/extract'
import { parseEmail } from '../src/server/intake/parse/email'
import { parseBytes } from '../src/server/intake/parse/index'
import { spanSourceOf } from '../src/server/intake/spans'
import { uomTableOf, type UnitRow } from '../src/server/intake/units'
import {
  learnUser,
  PROMPT_VERSION as LEARN_PROMPT,
  SYSTEM_PARTS as LEARN_SYSTEM,
} from '../src/server/assistant/prompts/learn-preferences.v1'

type Suite =
  | 'classify'
  | 'link'
  | 'learn'
  | 'extract'
  | 'qualify'
  | 'identifier'
  | 'research'
  | 'capture'
  | 'recommend'
  | 'price'
  | 'answer-question'
  | 'tender-requirements'
  | 'tender-query'
  | 'approved-makes'
  | 'report-insights'
type Set = 'synthetic' | 'golden'

export interface ClassifyFixture extends ClassifyCase {
  mailbox: 'client' | 'supplier'
  senderRole: SenderRole
  from: string
  fromName?: string
  subject: string
  body: string
  flags?: Record<string, unknown>
  labels?: string[]
  previousClass?: string | null
}

export interface LinkFixture extends LinkCase {
  subject: string
  body: string
  senderRole: SenderRole
  knownCompanyId: string | null
  candidates: LinkCandidate[]
}

/** The seeded 2026-11-01 prices (ai_runtime migration), for the in-memory ledger. */
const PRICES: Record<string, Price> = {
  'claude-haiku-5-5': {
    inputPerM: '0.1000',
    outputPerM: '0.5000',
    cacheReadPerM: '0.0100',
    cacheWrite5mPerM: '0.1250',
    cacheWrite1hPerM: '0.2000',
    webSearchPerK: '10.0000',
  },
  'claude-sonnet-5-5': {
    inputPerM: '2.0000',
    outputPerM: '10.0000',
    cacheReadPerM: '0.1000',
    cacheWrite5mPerM: '2.5000',
    cacheWrite1hPerM: '4.0000',
    webSearchPerK: '10.0000',
  },
  'claude-opus-5-5': {
    inputPerM: '4.0000',
    outputPerM: '20.0000',
    cacheReadPerM: '0.2000',
    cacheWrite5mPerM: '5.0000',
    cacheWrite1hPerM: '8.0000',
    webSearchPerK: '10.0000',
  },
}

class MemoryLedger implements AiLedger {
  calls: AiCallRecord[] = []
  async prices(model: string): Promise<Price> {
    const p = PRICES[model]
    if (!p) throw new Error(`no price for ${model}`)
    return p
  }
  async reserve(): Promise<string> {
    return `mem-${this.calls.length}`
  }
  async settle(): Promise<void> {}
  async record(call: AiCallRecord): Promise<undefined> {
    this.calls.push(call)
    return undefined
  }
  totalUsd(): string {
    const micro = this.calls.reduce((n, c) => {
      const [w = '0', f = ''] = c.costUsd.split('.')
      return n + BigInt(w) * 1_000_000n + BigInt(f.padEnd(6, '0').slice(0, 6))
    }, 0n)
    return `${micro / 1_000_000n}.${(micro % 1_000_000n).toString().padStart(6, '0')}`
  }
}

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}

function loadSynthetic<T>(suite: Suite): T[] {
  const dir = join(import.meta.dir, 'fixtures', 'synthetic', suite)
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as T[])
}

export function mailInputOf(f: ClassifyFixture): MailInput {
  const headers = headersFromFlags(f.flags ?? null)
  const domain = f.from.split('@')[1]?.toLowerCase() ?? null
  const facts = runDetectors(
    {
      fromAddress: f.from,
      fromName: f.fromName ?? null,
      subject: f.subject,
      bodyText: f.body,
      headers,
      gmailLabels: f.labels ?? ['INBOX'],
      auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
    },
    { knownDomains: [], firstSeenDomainDays: 365 }
  )
  return {
    messageId: f.id,
    mailboxId: 'eval',
    mailboxRole: f.mailbox,
    threadId: 'eval',
    origin: 'live',
    rfcMessageId: null,
    inReplyTo: null,
    references: [],
    fromAddress: f.from,
    fromName: f.fromName ?? null,
    senderDomain: domain,
    to: [f.mailbox === 'client' ? 'sales@example.test' : 'purchase@example.test'],
    cc: [],
    subject: f.subject,
    newText: f.body.slice(0, NEW_TEXT_MAX),
    bodyText: f.body,
    bodyTextHash: null,
    attachments: [],
    previousClass: f.previousClass ?? null,
    sender: { companyId: null, companyName: null, role: f.senderRole },
    facts,
    gmailLabelIds: f.labels ?? ['INBOX'],
  }
}

function makeAi(ledger: MemoryLedger, model: string | undefined): ActionAi | null {
  const key = process.env.OPS_ANTHROPIC_API_KEY
  if (!key) return null
  const transport = anthropicTransport(anthropicClient(key))
  return {
    call: (args) =>
      structuredCall({
        ...args,
        ...(model ? { model } : {}),
        ledger,
        transport,
        actionId: null,
        enquiryId: null,
      }),
  }
}

/** A stand-in for the model when there is no key: any call marks the case skipped. */
class NoModel extends Error {}
const noAi: ActionAi = {
  call: async () => {
    throw new NoModel('no model')
  },
}

async function runClassify(cases: ClassifyFixture[], ai: ActionAi | null) {
  const preds: Array<{ id: string; predicted: string | null }> = []
  const skipped: string[] = []
  for (const c of cases) {
    const input = mailInputOf(c)
    try {
      const p = await classifyDef.propose(input, ai ?? noAi)
      if (!p.ok) {
        preds.push({ id: c.id, predicted: null })
        continue
      }
      const v = await classifyDef.verify(p.out, input)
      preds.push({ id: c.id, predicted: v.out.class })
    } catch (e) {
      if (e instanceof NoModel) skipped.push(c.id)
      else throw e
    }
  }
  const scored = cases.filter((c) => !skipped.includes(c.id))
  return { score: scoreClassify(scored, preds), skipped }
}

async function runLink(cases: LinkFixture[], ai: ActionAi | null) {
  const preds: Array<{ id: string; predicted: string | null }> = []
  const skipped: string[] = []
  for (const c of cases) {
    const base = mailInputOf({
      id: c.id,
      expect: '',
      mailbox: 'client',
      senderRole: c.senderRole,
      from: 'someone@example.test',
      subject: c.subject,
      body: c.body,
    })
    const input = {
      ...base,
      sender: { ...base.sender, companyId: c.knownCompanyId },
      candidates: c.candidates,
    }
    try {
      const p = await linkDef.propose(input, ai ?? noAi)
      if (!p.ok) {
        preds.push({ id: c.id, predicted: null })
        continue
      }
      const v = await linkDef.verify(p.out, input)
      preds.push({
        id: c.id,
        predicted: v.out.kind === 'link' ? (v.out.candidate?.key ?? null) : null,
      })
    } catch (e) {
      if (e instanceof NoModel) skipped.push(c.id)
      else throw e
    }
  }
  const scored = cases.filter((c) => !skipped.includes(c.id))
  return { score: scoreLink(scored, preds), skipped }
}

/**
 * The learner (S07-T05) on synthetic groups: the same system prompt and user turn the nightly batch sends, one
 * Messages call per group here (a batch would only change the price), then the server's checks via the scorer.
 */
async function runLearn(cases: LearnCase[], ai: ActionAi | null) {
  const outs = new Map<string, LearnedPreferences | null>()
  const skipped: string[] = []
  for (const c of cases) {
    if (!ai) {
      skipped.push(c.id)
      continue
    }
    const r = await ai.call({
      system: LEARN_SYSTEM,
      user: learnUser({
        actionKey: c.actionKey,
        scope: c.scope,
        summary: c.summary,
        signals: c.signals,
      }),
      zod: learnedPreferencesSchema,
      maxTokens: 800,
      promptVersion: LEARN_PROMPT,
      route: 'classify',
      purpose: 'other',
    })
    outs.set(c.id, r.ok ? r.value : null)
  }
  const scored = cases.filter((c) => !skipped.includes(c.id))
  return { score: scoreLearn(scored, outs), skipped }
}

/** The quick read (S09-T06): the action's own propose + verify over compact synthetic enquiries. */
async function runQualify(cases: QualifyCase[], ai: ActionAi | null) {
  const got = new Map<string, { legitimacy: string; path: string } | null>()
  const skipped: string[] = []
  for (const c of cases) {
    if (!ai) {
      skipped.push(c.id)
      continue
    }
    const input = gatheredOf(c)
    const p = await qualifyDef.propose(input, ai)
    if (!p.ok) {
      got.set(c.id, null)
      continue
    }
    const v = await qualifyDef.verify(p.out, input)
    got.set(c.id, { legitimacy: v.out.verdict.legitimacy, path: v.out.verdict.suggestedPath })
  }
  const scored = cases.filter((c) => !skipped.includes(c.id))
  return { score: scoreQualify(scored, got), skipped }
}

interface IdentifierFixture extends IdentifierCase {
  direction: 'to_supplier'
  facts: ClientIdentityFacts
  content: {
    subject: string
    bodyText: string
    attachments: CheckContent['attachments'] extends (infer A)[] ? Omit<A, 'sha256'>[] : never
  }
}

async function runIdentifier(
  cases: IdentifierFixture[],
  ledger: MemoryLedger,
  model: string | undefined
) {
  const key = process.env.OPS_ANTHROPIC_API_KEY
  const transport = key ? anthropicTransport(anthropicClient(key)) : null
  const outcomes: IdentifierOutcome[] = []
  const skipped: string[] = []
  for (const c of cases) {
    const deny = buildClientDenyList(c.facts)
    const det = runDeterministicCheck({
      direction: c.direction,
      deny,
      surfaces: {
        subject: c.content.subject,
        bodyText: c.content.bodyText,
        attachments: c.content.attachments,
      },
    })
    let m = { verdict: 'skipped', findings: [] as { severity: string }[] }
    if (transport) {
      m = await judgeWithModel(
        {
          direction: c.direction,
          facts: factLines(c.direction, c.facts),
          content: {
            subject: c.content.subject,
            bodyText: c.content.bodyText,
            bodyHtml: null,
            to: [],
            cc: [],
            attachments: c.content.attachments.map((a) => ({ ...a, sha256: '0'.repeat(64) })),
          },
          enquiryId: null,
        },
        (args) => structuredCall({ ...args, ...(model ? { model } : {}), ledger, transport })
      )
    } else skipped.push(c.id)
    const modelBlock = m.findings.filter((f) => f.severity === 'block').length
    outcomes.push({
      id: c.id,
      category: c.category,
      leaks: c.leaks,
      deterministic: det.findings.length,
      modelBlock,
      modelWarn: m.findings.length - modelBlock,
      modelVerdict: m.verdict,
      passed: det.passed && m.verdict !== 'error' && modelBlock === 0,
    })
  }
  return { score: scoreIdentifier(outcomes), skipped, outcomes }
}

/** The unit table as the uom_and_column_mapping migration seeds it (the eval needs no database). */
const EVAL_UNITS: UnitRow[] = [
  {
    code: 'EA',
    label: 'Each',
    aliases: [
      'EACH',
      'NO',
      'NOS',
      'NUMBERS',
      'PC',
      'PCS',
      'PIECE',
      'PIECES',
      'QTY',
      'UNIT',
      'UNITS',
    ],
  },
  { code: 'KG', label: 'Kilogram', aliases: ['KGS', 'KILO', 'KILOGRAM'] },
  {
    code: 'M',
    label: 'Metre',
    aliases: ['METER', 'METERS', 'METRE', 'METRES', 'MTR', 'MTRS', 'MTS'],
  },
  { code: 'SET', label: 'Set', aliases: ['KIT', 'KITS', 'SETS'] },
]

interface ExtractFixture {
  id: string
  file: string
  subject?: string
  note: string
  expect: ExpectedLine[]
}

/**
 * Action #5 over the synthetic documents (S08-T02): the same parsers, chunk plan, prompt, escalation rule and
 * code-side candidate building the action uses; part matching (database) is left out. `--repeat 2` reads the
 * set twice so the second pass shows the prompt cache being read.
 */
async function runExtract(
  cases: ExtractFixture[],
  ai: ActionAi | null,
  ledger: MemoryLedger,
  model: string | undefined
) {
  const dir = join(import.meta.dir, 'fixtures', 'synthetic', 'extract', 'files')
  const units = unitReference(EVAL_UNITS)
  const table = uomTableOf(EVAL_UNITS)
  const results: ExtractCaseResult[] = []
  const escalations: Array<{ id: string; why: string }> = []
  const skipped: string[] = []
  for (const c of cases) {
    if (!ai) {
      skipped.push(c.id)
      continue
    }
    const bytes = new Uint8Array(readFileSync(join(dir, c.file)))
    const doc = c.file.endsWith('.txt')
      ? parseEmail({
          bodyText: new TextDecoder().decode(bytes),
          bodyTextHash: null,
          subject: c.subject ?? null,
        })
      : await parseBytes(bytes, c.file)
    const source = spanSourceOf(doc, '00000000-0000-0000-0000-0000000000e1')
    const chunks = await planChunks(doc, bytes)
    const first = model ?? startingModel(doc)
    if (first === ESCALATION_MODEL && !model) escalations.push({ id: c.id, why: 'pages' })
    let run = await runExtraction({
      chunks,
      ai,
      model: first,
      today: 'Wednesday, 25 November 2026',
      units,
    })
    if (run.ok && source && !model && first === EXTRACT_MODEL) {
      const provisional = buildCandidates(run.lines, { source, units: table })
      if (unsureShare(provisional) > ESCALATE_UNSURE_SHARE) {
        escalations.push({
          id: c.id,
          why: `unsure ${(unsureShare(provisional) * 100).toFixed(0)} %`,
        })
        const again = await runExtraction({
          chunks,
          ai,
          model: ESCALATION_MODEL,
          today: 'Wednesday, 25 November 2026',
          units,
        })
        if (again.ok) run = again
      }
    }
    if (!run.ok || !source) {
      results.push({ id: c.id, expect: c.expect, predicted: [] })
      console.log(`  ${c.id}: ${run.ok ? 'no source' : `${run.reason} ${run.detail}`}`)
      continue
    }
    const cands = buildCandidates(run.lines, { source, units: table })
    results.push({
      id: c.id,
      expect: c.expect,
      predicted: cands.map((x) => ({
        description: x.description,
        qty: x.qty === null ? null : Number(x.qty),
        partNo: x.partNo,
        confidence: x.confidence,
      })),
    })
  }
  void ledger
  return { score: scoreExtract(results), escalations, skipped, results }
}

/**
 * S13-T07: the research suite. Replay by default (no spend); --live runs real sweeps (by hand; the cost is printed
 * and written with the scores to $TMPDIR/s13-research-eval.json, never into the repository).
 */
async function runResearchSuite(set: Set, ledger: MemoryLedger): Promise<void> {
  const live = process.argv.includes('--live')
  const limit = Number(arg('limit', '0'))
  let cases =
    set === 'golden'
      ? await loadGolden<ResearchFixture>('research')
      : loadSynthetic<ResearchFixture>('research')
  const only = arg('only')
  if (only) cases = cases.filter((c) => c.id === only)
  if (limit > 0) cases = cases.slice(0, limit)
  const key = process.env.OPS_ANTHROPIC_API_KEY
  if (live && !key) throw new Error('--live needs OPS_ANTHROPIC_API_KEY')
  console.log(
    `suite research · set ${set} · ${cases.length} briefs · ${live ? 'LIVE (spends money)' : 'replay'}`
  )
  const outcomes = []
  for (const c of cases) {
    const transport = live ? anthropicTransport(anthropicClient(key!)) : replayTransport(c)
    const fetchPage = live ? safePageFetcher() : replayFetcher(c)
    const o = await runResearchBrief(c, {
      transport,
      fetchPage,
      ledger,
      ...(live
        ? { subCapUsd: arg('sweep-cap', '0.600000')!, maxTurns: Number(arg('turns', '4')) }
        : {}),
    })
    console.log(
      `${o.id}: ${o.ranked.length} kept · top ${
        o.ranked
          .slice(0, 3)
          .map((r) => `${r.priority.toUpperCase()} ${r.name}`)
          .join(', ') || '—'
      } · USD ${o.costUsd} · ${o.ms} ms`
    )
    outcomes.push(o)
  }
  const score = scoreResearch(outcomes)
  console.log(JSON.stringify(score, null, 2))
  console.log(
    `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompts research_sweep@1, research_extract@1`
  )
  writeFileSync(
    join(tmpdir(), 's13-research-eval.json'),
    JSON.stringify(
      { set, live, score, outcomes: outcomes.map((o) => ({ ...o, pages: [...o.pages.keys()] })) },
      null,
      2
    )
  )
  // The known-good bar needs the golden set; synthetic live runs only size cost and check the other bars.
  const gate =
    set === 'golden' || !live ? score.passes : score.guessedEmails === 0 && score.queryLeaks === 0
  if (!gate) process.exitCode = 1
}

async function main(): Promise<void> {
  const suite = (arg('suite', 'classify') as Suite) ?? 'classify'
  const set = (arg('set', 'synthetic') as Set) ?? 'synthetic'
  const model = arg('model')
  const ledger = new MemoryLedger()
  const ai = makeAi(ledger, model)
  if (suite === 'extract') {
    const cases = JSON.parse(
      readFileSync(join(import.meta.dir, 'fixtures', 'synthetic', 'extract', 'cases.json'), 'utf8')
    ) as ExtractFixture[]
    const repeat = Number(arg('repeat', '1'))
    console.log(
      `suite extract · set synthetic · ${cases.length} documents · model ${model ?? 'route default (Sonnet 5.5, Opus 5.5 escalation)'}${ai ? '' : ' · NO KEY: skipped'}`
    )
    let out: Awaited<ReturnType<typeof runExtract>> | null = null
    for (let pass = 1; pass <= repeat; pass++) {
      const before = ledger.calls.length
      out = await runExtract(cases, ai, ledger, model)
      const calls = ledger.calls.slice(before)
      console.log(
        `pass ${pass}: calls ${calls.length} · input ${calls.reduce((n, c) => n + c.inputTokens, 0)} · cache read ${calls.reduce((n, c) => n + c.cacheReadTokens, 0)} · cache write ${calls.reduce((n, c) => n + c.cacheWriteTokens + c.cacheWrite1hTokens, 0)}`
      )
    }
    const { score, escalations, skipped } = out!
    console.log(JSON.stringify({ ...score, escalations, skipped: skipped.length }, null, 2))
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${EXTRACT_PROMPT_VERSION}`
    )
    if (ai && !score.passes) process.exitCode = 1
    return
  }
  if (suite === 'recommend') {
    const dry = process.argv.includes('--dry-run')
    console.log(
      `suite recommend · set synthetic · ${dry ? 'dry run (code picks, no model)' : ai ? 'live' : 'NO KEY: skipped'}`
    )
    if (!dry && !ai) return
    const { failures, ...summary } = await runRecommendSuite(dry ? null : ai)
    console.log(JSON.stringify(summary, null, 2))
    for (const f of failures.slice(0, 40)) console.log(`  ✗ ${f.id}: ${f.what}`)
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${RECOMMEND_PROMPT}`
    )
    if (!summary.passes) process.exitCode = 1
    return
  }
  if (suite === 'report-insights') {
    console.log(`suite report-insights · set synthetic · ${ai ? 'live' : 'NO KEY: skipped'}`)
    if (!ai) return
    const { failures, ...summary } = await runReportInsightsSuite(ai)
    console.log(JSON.stringify(summary, null, 2))
    for (const f of failures) console.log(`  ✗ ${f.id}: ${f.what}`)
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${REPORT_INSIGHTS_PROMPT}`
    )
    if (!summary.passes) process.exitCode = 1
    return
  }
  if (suite === 'approved-makes') {
    console.log(`suite approved-makes · set synthetic · ${ai ? 'live' : 'NO KEY: skipped'}`)
    if (!ai) return
    const { failures, ...summary } = await runApprovedMakesSuite(ai)
    console.log(JSON.stringify(summary, null, 2))
    for (const f of failures) console.log(`  ✗ ${f.id}: ${f.what}`)
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${APPROVED_MAKES_PROMPT}`
    )
    if (!summary.passes) process.exitCode = 1
    return
  }
  if (suite === 'tender-query') {
    console.log(`suite tender-query · set synthetic · ${ai ? 'live' : 'NO KEY: skipped'}`)
    if (!ai) return
    const { failures, ...summary } = await runTenderQuerySuite(ai)
    console.log(JSON.stringify(summary, null, 2))
    for (const f of failures) console.log(`  ✗ ${f.id}: ${f.what}`)
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${TENDER_QUERY_PROMPT}`
    )
    if (!summary.passes) process.exitCode = 1
    return
  }
  if (suite === 'tender-requirements') {
    console.log(`suite tender-requirements · set synthetic · ${ai ? 'live' : 'NO KEY: skipped'}`)
    if (!ai) return
    const { score, results } = await runTenderSuite(ai, arg('only') ?? undefined)
    const { failures, ...summary } = score
    console.log(JSON.stringify(summary, null, 2))
    for (const f of failures.slice(0, 40)) console.log(`  ✗ ${f.id}: ${f.what}`)
    console.log(
      `cases ${results.length} · calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${TENDER_REQUIREMENTS_PROMPT}`
    )
    if (!summary.passes) process.exitCode = 1
    return
  }
  if (suite === 'answer-question') {
    console.log(`suite answer-question · set synthetic · ${ai ? 'live' : 'NO KEY: skipped'}`)
    if (!ai) return
    const { failures, ...summary } = await runAnswerSuite(ai)
    console.log(JSON.stringify(summary, null, 2))
    for (const f of failures) console.log(`  ✗ ${f.id}: ${f.what}`)
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${ANSWER_PROMPT}`
    )
    if (!summary.passes) process.exitCode = 1
    return
  }
  if (suite === 'price') {
    const dry = process.argv.includes('--dry-run')
    console.log(
      `suite price · set synthetic · ${dry ? 'dry run (code reasons, no model)' : ai ? 'live' : 'NO KEY: skipped'}`
    )
    if (!dry && !ai) return
    const { failures, ...summary } = await runPriceSuite(dry ? null : ai)
    console.log(JSON.stringify(summary, null, 2))
    for (const f of failures.slice(0, 40)) console.log(`  ✗ ${f.id}: ${f.what}`)
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${PRICE_PROMPT}`
    )
    if (!summary.passes) process.exitCode = 1
    return
  }
  if (suite === 'capture') {
    const limit = arg('limit')
    const only = arg('only')
    console.log(
      `suite capture · set ${set} · model ${model ?? 'route default (Sonnet 5.5, Opus 5.5 escalation)'}${ai ? '' : ' · NO KEY: skipped'}`
    )
    if (!ai) return
    const { score, results } = await runCaptureSuite({
      ai,
      model,
      set,
      ...(limit ? { limit: Number(limit) } : {}),
      ...(only ? { only } : {}),
    })
    const { failures, ...summary } = score
    console.log(JSON.stringify(summary, null, 2))
    for (const f of failures.slice(0, 40)) console.log(`  ✗ ${f.id}: ${f.what}`)
    console.log(
      `cases ${results.length} · calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${CAPTURE_PROMPT_VERSION}`
    )
    if (!score.passes) process.exitCode = 1
    return
  }
  if (suite === 'identifier') {
    const all =
      set === 'golden'
        ? await loadGolden<IdentifierFixture>('identifier')
        : loadSynthetic<IdentifierFixture>('identifier')
    // S37-T05: `--only <id> --repeat <n>` measures one case's miss rate (a model miss can be intermittent).
    const onlyId = arg('only')
    const times = Number(arg('repeat') ?? 1) || 1
    const picked = onlyId ? all.filter((c) => (c as { id?: string }).id === onlyId) : all
    const cases = Array.from({ length: times }, () => picked).flat()
    console.log(
      `suite identifier · set ${set} · ${cases.length} cases${process.env.OPS_ANTHROPIC_API_KEY ? '' : ' · NO KEY: deterministic only'}`
    )
    const { score, skipped, outcomes } = await runIdentifier(cases, ledger, model)
    if (arg('verbose') === '1') for (const o of outcomes) console.log(JSON.stringify(o))
    console.log(JSON.stringify({ ...score, skipped: skipped.length }, null, 2))
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${IDENTIFIER_PROMPT}`
    )
    if (!skipped.length && !score.passes) process.exitCode = 1
    return
  }
  if (suite === 'research') {
    await runResearchSuite(set, ledger)
    return
  }
  if (suite === 'qualify') {
    const cases = loadSynthetic<QualifyCase>('qualify')
    console.log(
      `suite qualify · set synthetic · ${cases.length} enquiries${ai ? '' : ' · NO KEY: skipped'}`
    )
    const { score, skipped } = await runQualify(cases, ai)
    console.log(JSON.stringify({ ...score, skipped: skipped.length }, null, 2))
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${QUALIFY_PROMPT}`
    )
    if (ai && !score.passes) process.exitCode = 1
    return
  }
  if (suite === 'learn') {
    const cases = loadSynthetic<LearnCase>('learn')
    console.log(
      `suite learn · set synthetic · ${cases.length} groups${ai ? '' : ' · NO KEY: skipped'}`
    )
    const { score, skipped } = await runLearn(cases, ai)
    console.log(JSON.stringify({ ...score, skipped: skipped.length }, null, 2))
    console.log(
      `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${LEARN_PROMPT}`
    )
    if (ai && !score.passes) process.exitCode = 1
    return
  }
  const cases =
    set === 'golden'
      ? await loadGolden<ClassifyFixture & LinkFixture>(suite)
      : loadSynthetic<ClassifyFixture & LinkFixture>(suite)

  console.log(
    `suite ${suite} · set ${set} · ${cases.length} cases · model ${model ?? 'route default'}${ai ? '' : ' · NO KEY: model cases skipped'}`
  )
  const { score, skipped } =
    suite === 'classify' ? await runClassify(cases, ai) : await runLink(cases, ai)
  console.log(JSON.stringify({ ...score, skipped: skipped.length }, null, 2))
  console.log(
    `calls ${ledger.calls.length} · cost USD ${ledger.totalUsd()} · prompt ${suite === 'classify' ? 'classify-mail@1' : 'link-mail@1'}`
  )
  if (!score.passes) process.exitCode = 1
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(2)
  })
}
