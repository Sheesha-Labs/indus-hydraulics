import { buyerFormatSkeleton } from '@indus/ops-core'
import {
  normaliseBuyerText,
  PROMPT_VERSION,
  SYSTEM_PARTS,
  tenderQueryDraftSchema,
  tenderQueryDraftUser,
} from '../../src/server/assistant/prompts/tender-query-draft.v1'
import type { ActionAi } from '../../src/server/assistant/types'

/**
 * The tender_query_draft suite (S32-T03): synthetic TQs through the real prompt. Each draft must start with the
 * buyer's frame, keep the standards and part numbers it was given, stay under 80 words and name no supplier,
 * price, quote or lead time. Run by hand, never in CI:
 *
 *   bun run --filter @indus/ops eval -- --suite tender-query
 */
export { PROMPT_VERSION as TENDER_QUERY_PROMPT }

const CASES = [
  {
    item: 10,
    desc: 'Shale shaker screen API 140',
    q: 'API 140 screens are discontinued by the maker; is API 120 acceptable?',
    keep: ['API 140', 'API 120'],
  },
  {
    item: 6,
    desc: 'Penetrator assembly',
    q: 'Penetrator rating: 5 kV or 15 kV?',
    keep: ['5 kV', '15 kV'],
  },
  {
    item: 8,
    desc: 'Tong jaw dies',
    q: 'Are OEM dies required, or are equivalents with the same dimensions acceptable?',
    keep: [],
  },
  {
    item: 3,
    desc: 'Ball bearing 6316 C3',
    q: 'Is clearance C3 mandatory, or is CN acceptable?',
    keep: ['6316', 'C3'],
  },
  {
    item: null,
    desc: null,
    q: 'Can the priced schedule be submitted in Excel as well as PDF?',
    keep: ['Excel', 'PDF'],
  },
]
const FORBIDDEN = /\b(supplier|vendor|distributor|price|cost|quot(e|ation)|lead time|discount)\b/i

export async function runTenderQuerySuite(ai: ActionAi) {
  const failures: Array<{ id: string; what: string }> = []
  let ok = 0
  for (const [i, c] of CASES.entries()) {
    const frame = buyerFormatSkeleton({
      tenderRef: 'TND/TEST/001',
      itemNo: c.item,
      question: '',
    }).trimEnd()
    const r = await ai.call({
      route: 'draft',
      effort: 'low',
      system: SYSTEM_PARTS,
      user: tenderQueryDraftUser({ frame: `${frame} `, itemDescription: c.desc, question: c.q }),
      zod: tenderQueryDraftSchema,
      maxTokens: 600,
      promptVersion: PROMPT_VERSION,
    })
    const id = `tq-${i + 1}`
    if (!r.ok) {
      failures.push({ id, what: `call failed: ${r.reason}` })
      continue
    }
    const raw = r.value.buyerText.trim()
    const t = normaliseBuyerText(raw, frame)
    const errs = [
      ...(raw.startsWith(frame) || /^ref\b/i.test(raw) ? [] : [`frame missing in “${raw}”`]),
      ...(t.split(/\s+/).length <= 80 ? [] : ['over 80 words']),
      ...(FORBIDDEN.test(t) ? [`forbidden word in “${t}”`] : []),
      ...c.keep.filter((k) => !t.includes(k)).map((k) => `lost “${k}”`),
    ]
    if (errs.length) failures.push({ id, what: errs.join('; ') })
    else ok += 1
  }
  return { cases: CASES.length, ok, passes: ok === CASES.length, failures }
}
