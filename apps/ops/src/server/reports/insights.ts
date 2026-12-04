import 'server-only'
import { createHash } from 'node:crypto'
import { structuredCall } from '@indus/ops-ai'
import {
  buildWinLossFacts,
  factsKey,
  verifyInsight,
  type Fact,
  type ReportPeriod,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { loadWinLossReport } from '../../data/reports/winloss'
import { emitEvent } from '../../inngest/emit'
import { aiLedger } from '../assistant/ai-ledger'
import { assistantTransport } from '../assistant/model'
import { isAssistantPaused } from '../assistant/state'
import {
  insightsSchema,
  insightsUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
} from '../assistant/prompts/report-insights.v1'
import { getSetting } from '../settings/get'

/**
 * Report insight notes (S33-T03/T04). The page never calls the model: it reads the stored note for the current data
 * hash, and when there is none it sends `ops/report.insights.requested` (deduplicated per report, period, scope,
 * data hash and day) and shows the two most significant facts meanwhile. The job loads the facts, asks the model
 * (no database connection held), keeps only insights that pass verifyInsight, and stores them.
 */
export const REPORT_INSIGHTS_REQUESTED = 'ops/report.insights.requested' as const

export type InsightReport = 'winloss' | 'pipeline'

export interface StoredInsight {
  text: string
  factIds: string[]
}

export interface InsightScope {
  report: InsightReport
  periodKey: string
  /** role:margins | role:masked (maskKey). */
  scopeKey: string
}

export const dataHashOf = (facts: readonly Fact[]): string =>
  createHash('sha256').update(factsKey(facts)).digest('hex').slice(0, 32)

const maskedScope = (scopeKey: string) => scopeKey.endsWith(':masked')

/** Ask for a note (fire and forget; the event id makes it once a day per data hash). */
export async function requestInsights(
  s: InsightScope & { dataHash: string },
  now = new Date()
): Promise<boolean> {
  const day = now.toISOString().slice(0, 10)
  return emitEvent({
    name: REPORT_INSIGHTS_REQUESTED,
    id: `reports:${s.report}:${s.periodKey}:${s.scopeKey}:${s.dataHash}:${day}`,
    data: { report: s.report, periodKey: s.periodKey, scopeKey: s.scopeKey },
  })
}

/** The facts for a scope, and the company names a masked note must not contain. */
export async function loadReportFacts(
  s: InsightScope,
  now = new Date()
): Promise<{ facts: Fact[]; deniedNames: string[] }> {
  const role = s.scopeKey.startsWith('owner') ? 'owner' : 'helper'
  const viewer = {
    id: '00000000-0000-0000-0000-000000000000',
    role,
    canSeeMargins: !maskedScope(s.scopeKey),
    canSendSupplierMail: false,
    canEditChaserRules: false,
  } as const
  const currency = (await getSetting('reports.currency')).code
  if (s.report === 'winloss') {
    const r = await loadWinLossReport(s.periodKey as ReportPeriod, viewer, currency, now)
    return {
      facts: buildWinLossFacts({
        rows: r.enquiries,
        trades: r.trades,
        currency: r.fx.currency,
        marginsVisible: !r.marginsHidden,
      }),
      deniedNames: [...new Set(r.enquiries.flatMap((e) => (e.clientName ? [e.clientName] : [])))],
    }
  }
  const { pipelineFactsFor } = await import('./pipeline-facts')
  const owner = (['all', 'owner', 'helper'] as const).find((o) => o === s.periodKey) ?? 'all'
  return pipelineFactsFor(viewer, currency, now, owner)
}

export interface GenerateResult {
  status: 'stored' | 'paused' | 'budget' | 'failed' | 'empty'
  insights: StoredInsight[]
  dropped: Array<{ text: string; reason: string }>
  aiCallId: string | null
  costUsd: string
}

type Caller = typeof structuredCall

/** One model call over the facts; verified survivors only. Holds no database connection across the call. */
export async function generateInsights(
  s: InsightScope & { facts: readonly Fact[]; deniedNames: readonly string[] },
  deps: { call?: Caller; paused?: () => Promise<boolean> } = {}
): Promise<GenerateResult> {
  const none = { insights: [], dropped: [], aiCallId: null, costUsd: '0.000000' }
  if (!s.facts.length) return { status: 'empty', ...none }
  if (await (deps.paused ?? isAssistantPaused)()) return { status: 'paused', ...none }
  const res = await (deps.call ?? structuredCall)({
    route: 'draft',
    effort: 'low',
    purpose: 'summarise',
    system: SYSTEM_PARTS,
    user: insightsUser({ report: s.report, period: s.periodKey, facts: s.facts }),
    zod: insightsSchema,
    maxTokens: 600,
    promptVersion: PROMPT_VERSION,
    enquiryId: null,
    actionId: null,
    ledger: aiLedger,
    transport: assistantTransport(),
  })
  if (!res.ok)
    return { status: res.reason === 'budget' ? 'budget' : 'failed', ...none, costUsd: res.costUsd }
  const kept: StoredInsight[] = []
  const dropped: GenerateResult['dropped'] = []
  for (const i of res.value.insights) {
    const verdict = verifyInsight(i, s.facts, {
      masked: maskedScope(s.scopeKey),
      deniedNames: s.deniedNames,
    })
    if (verdict.ok) kept.push({ text: i.text.trim(), factIds: [...i.factIds] })
    else {
      dropped.push({ text: i.text, reason: verdict.reason })
      console.warn('report insight dropped', { report: s.report, reason: verdict.reason })
    }
  }
  return {
    status: 'stored',
    insights: kept,
    dropped,
    aiCallId: res.callIds?.[0] ?? null,
    costUsd: res.costUsd,
  }
}

/** Store the verified note for (report, period, scope, data hash); a repeat is a no-op. */
export async function storeInsights(
  s: InsightScope & {
    facts: readonly Fact[]
    insights: readonly StoredInsight[]
    aiCallId: string | null
  }
): Promise<string> {
  const hash = dataHashOf(s.facts)
  const row = await opsDb.reportInsight.upsert({
    where: {
      report_periodKey_scopeKey_dataHash: {
        report: s.report,
        periodKey: s.periodKey,
        scopeKey: s.scopeKey,
        dataHash: hash,
      },
    },
    create: {
      report: s.report,
      periodKey: s.periodKey,
      scopeKey: s.scopeKey,
      dataHash: hash,
      facts: s.facts as unknown as Prisma.InputJsonValue,
      insights: s.insights as unknown as Prisma.InputJsonValue,
      aiCallId: s.aiCallId,
      promptVersion: PROMPT_VERSION,
    },
    update: {},
    select: { id: true },
  })
  return row.id
}

/** Has this exact note been written already? */
export async function hasInsight(s: InsightScope & { dataHash: string }): Promise<boolean> {
  return (
    (await opsDb.reportInsight.count({
      where: {
        report: s.report,
        periodKey: s.periodKey,
        scopeKey: s.scopeKey,
        dataHash: s.dataHash,
      },
    })) > 0
  )
}
