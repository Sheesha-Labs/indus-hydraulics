import { Button } from '@indus/ops-ui/controls'
import { Chip, Tag } from '@indus/ops-ui/status'
import type { ReactNode } from 'react'

/**
 * Board 147 · capture states (S15-T06): the edge cases for boards 142–146 in the capture screens' own words, neutral
 * names. The live states render where they happen: a password-protected file asks ask_open_copy in Review (the
 * drafted request, Approve draft); a poor image shows Unsure with the readable values marked and the rest "can't
 * read" on 142 and asks for a clearer copy; a quote over several emails is one quote with each value tagged with its
 * source (142 Sources); a portal link becomes a download task for the Owner; no currency asks the question in the
 * thread (143); a copy forwarded twice is one quote with two sources (142); the manual drop sits on the Compare tab;
 * capturing shows on the Compare list until the quote lands. No session, no database.
 */
function Frame({ title, board, children }: { title: string; board: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-4 py-4"
    >
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="io-eyebrow m-0">{title}</h2>
        <span className="text-io-ink-3 text-[11.5px]">{board}</span>
      </header>
      {children}
    </section>
  )
}

const Lead = ({ children }: { children: ReactNode }) => (
  <p className="text-io-ink m-0 text-[13px] leading-[1.5]">{children}</p>
)
const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-io-ink-3 m-0 text-[12px] leading-[1.5]">{children}</p>
)

export default function QuoteStatesSpecimen() {
  return (
    <main className="bg-io-paper min-h-screen w-[1440px] px-8 py-7">
      <h1 className="sr-only">Capture states</h1>
      <p className="text-io-ink-2 m-0 mb-5 text-[13px]">
        Edge cases for boards 142–146. Uncertainty follows board 221.
      </p>
      <div className="grid grid-cols-4 items-start gap-4">
        <Frame title="Password-protected PDF" board="142">
          <Lead>EVC-Q-2041.pdf is locked.</Lead>
          <p className="bg-io-paper border-io-line rounded-io-ctl text-io-ink m-0 border px-3.5 py-3 text-[13px]">
            Dear Ms Example, the attachment is password-protected; could you send an open copy?
          </p>
          <div>
            <Button variant="primary">Approve draft</Button>
          </div>
        </Frame>
        <Frame title="Poor image" board="142 · 221">
          <Chip tone="warn" label="Unsure" className="w-full" />
          <Lead>Photo of a printed quote; 2 of 5 prices unreadable.</Lead>
          <Note>
            Readable values captured and highlighted; lines 3 and 5 marked “can’t read”. Ask for a
            clearer copy?
          </Note>
        </Frame>
        <Frame title="Quote over 3 emails" board="144">
          <Lead>Example Seals Ltd: prices 14 Nov, lead times 15 Nov, freight 16 Nov.</Lead>
          <Note>Merged view: one quote, each value tagged with the email it came from.</Note>
        </Frame>
        <Frame title="Portal link instead of a file" board="141">
          <Lead>“Your quote is ready on our portal.”</Lead>
          <Note>
            Task for the Owner to download it; the Assistant never logs in. The file is then dropped
            in (manual path).
          </Note>
        </Frame>
        <Frame title="Currency not stated" board="143">
          <Chip tone="warn" label="Ask" className="w-full" />
          <Lead>Sample Automation Spares: “Line 4: 268.00 each.”</Lead>
          <Note>
            UAE supplier, so AED is likely but not assumed. Question drafted in the thread.
          </Note>
        </Frame>
        <Frame title="Forwarded twice" board="91">
          <Lead>EVC-Q-2041 forwarded to purchase@ after it arrived there.</Lead>
          <Note>Deduplicated by quote number and file hash; one quote, two sources listed.</Note>
        </Frame>
        <Frame title="Manual path" board="142">
          <div className="border-io-stroke rounded-io-ctl flex flex-col items-center gap-3 border border-dashed px-4 py-5 text-center">
            <span className="text-io-ink text-[13px]">
              Drop a PDF, Excel or photo, or paste prices
            </span>
            <span className="text-io-ink-3 text-[12px]">
              For quotes handed over or sent on WhatsApp
            </span>
          </div>
          <Note>Opens the same capture view (142), source shown and values highlighted.</Note>
        </Frame>
        <Frame title="Capturing" board="142">
          <span className="flex items-center gap-2">
            <Tag kind="assistant">Assistant</Tag>
            <span className="text-io-ink-3 text-[12.5px]">Reading EVC-Q-2041.pdf</span>
          </span>
          <span aria-hidden className="bg-io-fill rounded-io-pill block h-2.5 w-3/4" />
          <span aria-hidden className="bg-io-fill rounded-io-pill block h-2.5 w-1/2" />
        </Frame>
      </div>
    </main>
  )
}
