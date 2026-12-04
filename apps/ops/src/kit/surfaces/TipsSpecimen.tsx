import { TIP_FALLBACK, type TipKey } from '@indus/ops-core'
import { Button } from '@indus/ops-ui/controls'
import { TipBubble } from '@indus/ops-ui/overlay'
import { Chip } from '@indus/ops-ui/status'
import type { ReactNode } from 'react'

/**
 * Board 226 as a sheet: the five guided tips, each under the control it explains, and Settings › Show tips
 * again. Drawn with the real TipBubble and the registry's fallback copy (the console reads the Owner's copy
 * from help_article). Fictional names; no session, no database.
 */
const CARD = 'rounded-io-card border-io-line bg-io-card border'

function Cell({ control, tip }: { control: ReactNode; tip: TipKey }) {
  return (
    <div className="flex flex-col items-start">
      <div className="w-full">{control}</div>
      <div className="relative mt-[14px]">
        <span
          aria-hidden
          className="bg-io-navy absolute -top-[6px] left-6 block size-3 rotate-45"
        />
        <TipBubble text={TIP_FALLBACK[tip].replace('{undo_minutes}', '5')} />
      </div>
    </div>
  )
}

export default function TipsSpecimen() {
  return (
    <main
      data-built="kit-tips"
      className="bg-io-paper grid min-h-screen grid-cols-3 content-start items-start gap-x-[25px] gap-y-6 px-[33px] py-[29px]"
    >
      <Cell
        tip="proposal_card"
        control={
          <div className={CARD}>
            <div className="flex flex-col gap-2 px-[18px] pt-4 pb-3.5">
              <span className="flex items-center gap-2 text-[12px]">
                <span className="rounded-io-tag bg-io-accent-faint text-io-accent px-2 py-0.5">
                  Send RFQ
                </span>
                <span className="text-io-ink-3">IH-RFQ-2611-P04</span>
                <span className="bg-io-navy rounded-io-tag ml-auto px-2 py-0.5 text-[10.5px] tracking-[0.08em] text-white">
                  ASSISTANT
                </span>
              </span>
              <p className="m-0 text-[15px]">Send IH-RFQ-2611-P04 to 3 suppliers.</p>
            </div>
            <div className="border-io-line flex gap-2 border-t px-[18px] py-3">
              <Button variant="primary" size="lg">
                Approve
              </Button>
              <Button size="lg">Edit</Button>
            </div>
          </div>
        }
      />
      <Cell
        tip="why_link"
        control={
          <div
            className={`${CARD} flex items-center justify-between px-[18px] py-[15px] text-[13px]`}
          >
            <span>Group A and Group B for valves</span>
            <span className="text-io-accent text-[12.5px]">Why?</span>
          </div>
        }
      />
      <Cell
        tip="undo_toast"
        control={
          <div className="rounded-io-ctl bg-io-navy flex items-center justify-between px-3.5 py-2.5 text-[12.5px] text-white">
            <span>3 RFQs queued</span>
            <b className="font-medium tabular-nums">Undo 4:52</b>
          </div>
        }
      />
      <Cell
        tip="autopilot_level"
        control={
          <div
            className={`${CARD} flex items-center justify-between px-[18px] py-[15px] text-[13px]`}
          >
            <span>Chase suppliers</span>
            <span className="border-io-stroke rounded-io-tag border px-1.5 py-0.5 text-[11px]">
              Do it, tell you
            </span>
          </div>
        }
      />
      <Cell
        tip="confidence_chip"
        control={
          <div
            className={`${CARD} flex items-center justify-between px-[18px] py-[15px] text-[13px]`}
          >
            <span>Captured · Sample Trading</span>
            <Chip tone="ok" label="Sure" />
          </div>
        }
      />
      <section className={`${CARD} flex flex-col gap-2 px-[18px] py-4`}>
        <span className="io-eyebrow">Settings → Help</span>
        <span className="flex items-center justify-between text-[13px]">
          Show tips again
          <span aria-hidden className="bg-io-stroke relative block h-4.5 w-8 rounded-full">
            <span className="absolute top-0.5 left-0.5 block size-3.5 rounded-full bg-white" />
          </span>
        </span>
        <span className="text-io-ink-3 text-[12px]">Tips you dismissed come back once each.</span>
      </section>
    </main>
  )
}
