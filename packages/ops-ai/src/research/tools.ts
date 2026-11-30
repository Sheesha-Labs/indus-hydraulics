import type Anthropic from '@anthropic-ai/sdk'
import { RESEARCH_REGIONS } from '@indus/ops-core'
import { z } from 'zod'
import { apiSchema } from '../api-schema'

/**
 * The research tools (S13-T01), always in this order so the cached prefix is byte-stable (08 §2.6): web search and
 * web fetch (Anthropic server tools, bounded by `max_uses` per request), then the one client tool, note_candidate,
 * which the sweep loop runs in-process to record each supplier as it is found.
 */
export const SUPPLIER_TYPES = [
  'manufacturer',
  'principal',
  'oem',
  'distributor',
  'stockist',
  'trader',
  'local_shop',
  'forwarder',
  'marketplace',
  'unknown',
] as const

export const noteCandidateSchema = z.strictObject({
  name: z.string().trim().min(2).max(160),
  website: z.string().trim().max(300).nullable(),
  /** ISO 3166-1 alpha-2. */
  country: z.string().trim().length(2).nullable(),
  city: z.string().trim().max(80).nullable(),
  typeGuess: z.enum(SUPPLIER_TYPES),
  listsText: z.string().trim().max(400),
  evidence: z
    .array(
      z.strictObject({
        url: z.string().trim().min(8).max(600),
        quote: z.string().trim().min(3).max(400),
      })
    )
    .min(1)
    .max(4),
  possibleContactPages: z.array(z.string().trim().max(600)).max(4),
  regionFound: z.enum(RESEARCH_REGIONS),
})
export type NotedCandidate = z.infer<typeof noteCandidateSchema>

export const NOTE_CANDIDATE = 'note_candidate'

export interface ResearchToolLimits {
  webSearchUses: number
  webFetchUses: number
}

export function researchTools(limits: ResearchToolLimits): Anthropic.Beta.Messages.BetaToolUnion[] {
  const tools: Anthropic.Beta.Messages.BetaToolUnion[] = [
    { type: 'web_search_20260209', name: 'web_search', max_uses: limits.webSearchUses },
  ]
  if (limits.webFetchUses > 0)
    tools.push({ type: 'web_fetch_20260209', name: 'web_fetch', max_uses: limits.webFetchUses })
  tools.push({
    name: NOTE_CANDIDATE,
    description:
      'Record one supplier that offers the parts in the brief, with at least one verbatim quote from a page you saw. ' +
      'Call it once per supplier as soon as you find one. Never invent an email address or phone number.',
    strict: true,
    input_schema: apiSchema(
      z.toJSONSchema(noteCandidateSchema)
    ) as Anthropic.Beta.Messages.BetaTool.InputSchema,
  })
  return tools
}
