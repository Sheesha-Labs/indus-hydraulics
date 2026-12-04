'use client'

import { JobProgressCard } from '@indus/ops-ui/card'
import { OfflineState } from '@indus/ops-ui/states'

/**
 * Board 223 as a sheet (S36-T04): template skeletons (table and A4, with the inline extraction progress), long-job
 * progress cards, the desktop offline state (the phone queue on the board is out of scope, §1.5) and the five
 * new-list empty states. Fictional names; no session, no database.
 */
const BAR = 'bg-io-line rounded-io-tag block h-2.5'
const CARD = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-4 py-4'

function TableBones() {
  return (
    <div aria-hidden className="rounded-io-ctl border-io-line flex flex-col overflow-hidden border">
      {Array.from({ length: 5 }, (_, i) => (
        <span
          key={i}
          className="border-io-line grid grid-cols-[30px_1fr_40px_40px] gap-4 border-b px-3 py-3 last:border-b-0"
        >
          {[0, 1, 2, 3].map((c) => (
            <span key={c} className={BAR} />
          ))}
        </span>
      ))}
    </div>
  )
}

function A4Bones() {
  return (
    <div
      aria-hidden
      className="bg-io-card shadow-io-e2 flex w-[150px] flex-col gap-2.5 px-3.5 py-4"
    >
      <span className={`${BAR} w-16`} />
      <span className="bg-io-line block h-px" />
      <span className={`${BAR} w-24`} />
      <span className={`${BAR} w-20`} />
      <span className="bg-io-line rounded-io-tag block h-10" />
      <span className={`${BAR} w-full`} />
      <span className={`${BAR} w-28`} />
      <span className={`${BAR} w-20`} />
    </div>
  )
}

const EMPTY: Array<{ title: string; text: string; link: string }> = [
  {
    title: 'Review',
    text: 'Nothing waiting on you. The Assistant did 41 things today.',
    link: 'See what was done →',
  },
  {
    title: 'Mail · Unsure',
    text: 'Nothing unsure. Every email today was filed.',
    link: 'Open Mail →',
  },
  {
    title: 'Assistant log',
    text: 'No actions yet. The first appear once a mailbox is connected.',
    link: 'Connect a mailbox →',
  },
  {
    title: 'Learned preferences',
    text: 'None yet. Edits and choices you make teach the Assistant.',
    link: 'How learning works →',
  },
  {
    title: 'Suppliers',
    text: 'No suppliers yet. Import from past mail or add one.',
    link: 'Bring in your history →',
  },
]

export default function StatesSheet223() {
  return (
    <main
      data-built="kit-states-223"
      className="bg-io-paper min-h-screen w-[1440px] px-[33px] py-[29px]"
    >
      <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] items-start gap-[17px]">
        <section className={CARD}>
          <span className="io-eyebrow">Skeletons · table and A4</span>
          <TableBones />
          <div className="flex items-start gap-3">
            <A4Bones />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <JobProgressCard
                label="Reading RFQ_GPS-MM-25-1203.pdf"
                percent={62}
                line="Page 2 of 3 · 9 lines so far"
              />
              <p className="text-io-ink-3 m-0 text-[12px]">
                Extraction progress keeps the board 34 pattern.
              </p>
            </div>
          </div>
        </section>
        <section className={CARD}>
          <span className="io-eyebrow">Long jobs · progress cards</span>
          <JobProgressCard
            label="Reading 12 months of sales@"
            percent={38}
            line="3,580 of 9,412 emails · about 1 h 40 min left"
          />
          <JobProgressCard
            label="Reading a 40-page tender"
            percent={15}
            line="Page 6 of 40 · about 8 min left"
          />
          <p className="rounded-io-ctl bg-io-info-tint text-io-ink m-0 px-3.5 py-3 text-[12.5px] leading-[1.55]">
            You can leave this page. Today shows these cards until they finish, and you get a note
            when they do.
          </p>
        </section>
        <section className={CARD} data-part="offline-frame">
          <span className="io-eyebrow">Offline · desktop</span>
          <OfflineState lastSynced={new Date('2026-12-04T10:02:00Z')} onRetry={() => undefined} />
        </section>
        <section className={CARD}>
          <span className="io-eyebrow">Empty states · new lists</span>
          {EMPTY.map((e) => (
            <div
              key={e.title}
              className="rounded-io-ctl border-io-stroke flex flex-col gap-1 border border-dashed px-3 py-3 text-[12.5px]"
            >
              <b className="text-io-ink font-medium">{e.title}</b>
              <span className="text-io-ink-2">{e.text}</span>
              <span className="text-io-accent">{e.link}</span>
            </div>
          ))}
          <p className="text-io-ink-3 m-0 text-[12px]">
            Each empty state links to its getting-started step (P25).
          </p>
        </section>
      </div>
    </main>
  )
}
