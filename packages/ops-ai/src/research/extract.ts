import { RISK_FLAG_KINDS, type Evidence } from '@indus/ops-core'
import { z } from 'zod'
import type { SystemPart } from '../cache-layout'
import type { AiLedger } from '../ledger'
import { structuredCall, type Transport } from '../structured-call'
import type { SourceTexts } from './sources'
import { SUPPLIER_TYPES, type NotedCandidate } from './tools'

/**
 * The structured pass after a sweep (S13-T01, Sonnet 5.5): one clean record per supplier from the sweep's notes
 * and the model's own text — type, what it lists, whether it ships to the UAE, evidence quotes and risk signals.
 * Code then checks every evidence quote against the text Ops saw for that URL: a quote that is not there is
 * `pending` (the verify step fetches the supplier's own page and checks again); a candidate with no checkable
 * evidence at all is dropped there, never shown.
 */
export const extractedCandidateSchema = z.object({
  name: z.string().min(2).max(160),
  website: z.string().max(300).nullable(),
  country: z.string().length(2).nullable(),
  city: z.string().max(80).nullable(),
  type: z.enum(SUPPLIER_TYPES),
  /** "Manufacturer (unbranded)" on board 124. */
  unbranded: z.boolean(),
  lists: z.string().max(400),
  /** One line for the card: "Local stock of the exact spec; fastest and no freight." */
  verdict: z.string().max(200),
  /** The exact part number, or a listed range containing it, appears on the supplier's own site. */
  exactPart: z.boolean(),
  authorised: z.boolean(),
  localStock: z.boolean(),
  /** "Local · same day", "Yes · by road 4 days", "Yes · sea 4 weeks", or null when unknown. */
  shipsToUae: z.string().max(80).nullable(),
  evidence: z.array(z.object({ url: z.string().max(600), quote: z.string().max(400) })).max(4),
  riskSignals: z
    .array(
      z.object({
        kind: z.enum(RISK_FLAG_KINDS),
        url: z.string().max(600),
        quote: z.string().max(300),
      })
    )
    .max(5),
  /** Contacts the model saw named somewhere: never sendable; the verify step fetches the supplier's own pages. */
  namedContacts: z
    .array(
      z.object({
        kind: z.enum(['email', 'phone', 'person']),
        value: z.string().max(160),
        url: z.string().max(600),
      })
    )
    .max(6),
  marketplaceUrls: z.array(z.string().max(600)).max(3),
  possibleContactPages: z.array(z.string().max(600)).max(4),
})
export type ExtractedCandidate = z.infer<typeof extractedCandidateSchema>

export const extractOutSchema = z.object({ candidates: z.array(extractedCandidateSchema).max(30) })

export interface CheckedCandidate extends ExtractedCandidate {
  verifiedEvidence: Evidence[]
  pendingEvidence: Evidence[]
}

export function checkEvidence(c: ExtractedCandidate, sources: SourceTexts): CheckedCandidate {
  const verifiedEvidence: Evidence[] = []
  const pendingEvidence: Evidence[] = []
  for (const e of c.evidence)
    (sources.supports(e.url, e.quote) ? verifiedEvidence : pendingEvidence).push(e)
  return { ...c, verifiedEvidence, pendingEvidence }
}

export interface ExtractInput {
  noted: readonly NotedCandidate[]
  transcriptText: string
  sources: SourceTexts
  brief: string
  system: readonly SystemPart[]
  promptVersion: string
  maxCandidates: number
  actionId?: string | null
  enquiryId?: string | null
  ledger: AiLedger
  transport: Transport
}

export type ExtractResult =
  | { ok: true; candidates: CheckedCandidate[]; costUsd: string; callIds: string[] }
  | { ok: false; reason: string; costUsd: string; callIds: string[] }

export function extractUser(i: Pick<ExtractInput, 'noted' | 'transcriptText' | 'brief'>): string {
  return [
    `<brief>\n${i.brief}\n</brief>`,
    `<notes>\n${JSON.stringify(i.noted)}\n</notes>`,
    `<research>\n${i.transcriptText.slice(0, 40_000)}\n</research>`,
  ].join('\n')
}

export async function extractCandidates(i: ExtractInput): Promise<ExtractResult> {
  if (!i.noted.length) return { ok: true, candidates: [], costUsd: '0.000000', callIds: [] }
  const r = await structuredCall({
    route: 'extract',
    purpose: 'research',
    system: i.system,
    user: extractUser(i),
    zod: extractOutSchema,
    maxTokens: 8_000,
    promptVersion: i.promptVersion,
    actionId: i.actionId ?? null,
    enquiryId: i.enquiryId ?? null,
    ledger: i.ledger,
    transport: i.transport,
  })
  if (!r.ok) return { ok: false, reason: r.detail, costUsd: r.costUsd, callIds: r.callIds }
  const seen = new Set<string>()
  const candidates = r.value.candidates
    .filter((c) => {
      const k = c.name.trim().toLowerCase()
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .map((c) => checkEvidence(c, i.sources))
    .slice(0, i.maxCandidates)
  return { ok: true, candidates, costUsd: r.costUsd, callIds: r.callIds }
}
