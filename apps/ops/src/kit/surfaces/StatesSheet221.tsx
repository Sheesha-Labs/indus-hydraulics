import { UNSURE_KIND_LABEL, type UnsureKind } from '@indus/ops-core'
import { UnsureQuestion } from '@indus/ops-ui/assistant'

/**
 * Board 221 as a sheet (S36-T02): "The one pattern" and seven Unsure instances, each drawn with the console's one
 * Unsure card. Fictional names; no session, no database.
 */
const CASES: Array<{
  kind: UnsureKind
  ref?: string
  question: string
  evidence: string
  options: [string, string]
}> = [
  {
    kind: 'classification',
    ref: 'P03 94',
    question: 'What is this email?',
    evidence:
      'From a known supplier’s sales address, but it has no RFQ reference and lists 40 prices.',
    options: ['Supplier price list', 'New enquiry'],
  },
  {
    kind: 'reply_attribution',
    question: 'Which RFQ is this quote for?',
    evidence:
      'Supplier A has two open RFQs. The PDF says “your enquiry of 15 Sep”, and both were sent that day.',
    options: ['IH-RFQ-2609-P07 · valves', 'IH-RFQ-2609-P04 · gaskets'],
  },
  {
    kind: 'line_mapping',
    question: 'Which client line is supplier item 3?',
    evidence:
      'Item 3 “22320 CC/W33” matches line 3 (22320 EK) by size but is a different make and cage.',
    options: ['Line 3 · as alternative', 'Not quoted'],
  },
  {
    kind: 'part_number',
    ref: 'P06 112',
    question: 'Is it -08 or -O8?',
    evidence:
      'The last character is smudged on the scanned RFQ. The description says “-08 JIC female”.',
    options: ['4SH-12-1/2-08', 'Ask the client'],
  },
  {
    kind: 'price_ambiguity',
    question: 'EUR 1.560 or EUR 1,560?',
    evidence:
      'The supplier writes 1.560,00 (European decimals). Per piece or per set is not stated for line 2.',
    options: ['EUR 1,560.00 per piece', 'EUR 1,560.00 per set'],
  },
  {
    kind: 'client_identity',
    question: 'Is this an existing client?',
    evidence:
      'New domain sample-client-me.example, name “Sample Client Services”. Existing client is sample-client.example.',
    options: ['Same client · add domain', 'New client'],
  },
  {
    kind: 'duplicate_enquiry',
    ref: 'P03 92',
    question: 'Same as ENQ-2026-0433?',
    evidence:
      'Website form 10 minutes earlier: same 14 part numbers, same contact name, different email address.',
    options: ['Merge into ENQ-2026-0433', 'Keep separate'],
  },
]

export default function StatesSheet221() {
  return (
    <main
      data-built="kit-states-221"
      className="bg-io-paper min-h-screen w-[1440px] px-[33px] py-[29px]"
    >
      <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] items-start gap-[17px]">
        <section className="rounded-io-card border-io-accent bg-io-card flex flex-col gap-3 border px-4 py-4">
          <span className="io-eyebrow text-io-accent">The one pattern</span>
          <ol className="text-io-ink m-0 flex list-none flex-col gap-0.5 p-0 text-[12.5px]">
            <li>1 · Unsure chip and the question in plain words</li>
            <li>2 · What it is unsure about, with the evidence</li>
            <li>3 · The two best options as buttons, plus “Something else”</li>
          </ol>
          <p className="text-io-ink-3 m-0 text-[12px] leading-[1.5]">
            Nothing unsure is ever written into a record. Choosing an option records “Decided by”
            and teaches the Assistant (P06 115).
          </p>
        </section>
        {CASES.map((c) => (
          <UnsureQuestion
            key={c.kind}
            kindLabel={UNSURE_KIND_LABEL[c.kind]}
            {...(c.ref ? { boardRef: c.ref } : {})}
            question={c.question}
            evidence={c.evidence}
            options={[
              { key: 'a', label: c.options[0] },
              { key: 'b', label: c.options[1] },
            ]}
          />
        ))}
      </div>
    </main>
  )
}
