import { OptionGroup } from '@indus/ops-ui/assistant'
import { Button } from '@indus/ops-ui/controls'
import { Banner, Chip } from '@indus/ops-ui/status'
import type { ReactNode } from 'react'

/**
 * Board 141 · RFQ states (S14-T04): the edge cases for boards 134–140 in the RFQ screens' own words, neutral names.
 * The live states render where they happen — Bounced on the tracker (137) with the resend card (S05, verified
 * on-page addresses only for an RFQ), the sending limit and a mailbox down as banners on the RFQs tab, a reply to
 * sales@ marked on the tracker row, a reply to an old ref as the S05 link card, an NDA or portal request as a task
 * on Today, a reply in another language with the S05 English summary in Mail. No session, no database.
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

export default function RfqStatesSpecimen() {
  return (
    <main className="bg-io-paper min-h-screen w-[1440px] px-8 py-7">
      <h1 className="sr-only">RFQ states</h1>
      <p className="text-io-ink-2 m-0 mb-5 text-[13px]">
        Edge cases for boards 134–140. Failures follow board 222: never retried automatically after
        approval.
      </p>
      <div className="grid grid-cols-3 items-start gap-4">
        <Frame title="Bounced" board="137 · 222">
          <Chip tone="bad" label="Bounced" className="w-full" />
          <Lead>rfq@example-rig.example · “mailbox full”, 13 Nov 10:53.</Lead>
          <OptionGroup
            name="bounced"
            legend="Choose"
            defaultValue="resend"
            items={[
              {
                value: 'resend',
                title: 'Resend to sales@example-rig.example',
                sub: 'Found on their contact page, verified',
              },
              { value: 'drop', title: 'Drop from this RFQ' },
            ]}
          />
        </Frame>
        <Frame title="Sending limit hit" board="136 · 89">
          <Banner tone="warn" icon="warn">
            purchase@ reached 500 sends today. 4 RFQs queued.
          </Banner>
          <Note>
            Queued in order; they go at 00:05 Dubai, or at the supplier’s 09:00 if later. Nothing is
            resent from sales@.
          </Note>
        </Frame>
        <Frame title="Reply to sales@" board="91">
          <Lead>Example Bearing Co replied to sales@ instead of purchase@.</Lead>
          <Note>
            Captured on the same ref by subject and thread; shown with “arrived at sales@”. The
            purchase@ owner still sees it.
          </Note>
        </Frame>
        <Frame title="Reply to an old ref" board="91 · 104">
          <Lead>
            Sample Seiki Co. replied to IH-RFQ-2609-P11 (September) with 6316-C3 and 32222 prices.
          </Lead>
          <OptionGroup
            name="old-ref"
            legend="Choose"
            defaultValue="link"
            items={[
              {
                value: 'link',
                title: 'Link to IH-RFQ-2611-P04',
                sub: 'Matched by 2 part numbers · Likely',
              },
              { value: 'keep', title: 'Keep on the old ref' },
            ]}
          />
        </Frame>
        <Frame title="NDA or portal registration" board="Today">
          <Lead>
            Example Hengtai Bearing Co.: “Please register on our supplier portal to receive a
            quotation.”
          </Lead>
          <Note>
            Task for Krishan: register or decline. The Assistant never signs up, signs or accepts
            terms.
          </Note>
          <div>
            <Button size="md" variant="secondary">
              Open task
            </Button>
          </div>
        </Frame>
        <Frame title="Reply in Chinese" board="91">
          <Lead>Example Screen Co replied in Chinese.</Lead>
          <div className="rounded-io-ctl border-io-line bg-io-paper flex flex-col gap-1.5 border px-4 py-3">
            <span className="io-eyebrow">Summary · English</span>
            <span className="text-io-ink text-[13px]">
              API 140 discontinued; API 120 or 170 in stock, USD 96 per panel, 10 days.
            </span>
          </div>
          <Note>
            Original kept on the thread; prices captured from the original, not the summary.
          </Note>
        </Frame>
      </div>
    </main>
  )
}
