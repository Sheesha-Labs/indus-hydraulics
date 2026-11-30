import { EmptyState } from '@indus/ops-ui/states'
import type { Route } from 'next'
import Link from 'next/link'
import type { RfqPlanView } from '../../data/rfq-plan'
import ReviewCardClient from '../review/ReviewCardClient'

/**
 * Board 136 · Send plan (S12-T05): the page header ("Review / Send <ref> · n suppliers", the level chip), the Send
 * card as Review draws it (Approve and send n · Open drafts · Later; Undo after approve), and the rules card.
 */
const RULES = [
  {
    mark: '–',
    title: 'From purchase@, CC sales@',
    text: 'Always. Replies to either land on the enquiry.',
  },
  {
    mark: '–',
    title: 'Supplier business hours',
    text: 'Sent in the supplier’s morning, their time; weekends and holidays follow their country.',
  },
  {
    mark: '–',
    title: 'One approval, many emails',
    text: 'Batch only within one ref; client quotations are never batched.',
  },
  {
    mark: '!',
    title: 'First contact',
    text: 'Marked; a person approves every first email to anyone new.',
  },
] as const

export default function SendPlanPage({ view }: { view: RfqPlanView }) {
  const card = view.card
  const k = card?.rfqPlan?.rows.length ?? 0
  const back = `/enquiries/${view.enquiryRef}/rfqs/${view.rfqRef}?view=plan`
  return (
    <div data-built="rfq-plan" className="flex min-h-0 flex-1 flex-col">
      <header className="border-io-line bg-io-card flex items-center justify-between gap-4 border-b px-7 py-3.5">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="text-io-ink-3 text-[11.5px]">
            <Link href={'/review' as Route} className="hover:text-io-ink io-focus">
              Review
            </Link>
          </nav>
          <h1 className="text-io-ink m-0 text-[18px] font-medium">
            Send {view.rfqRef}
            {k ? ` · ${k} supplier${k === 1 ? '' : 's'}` : ''}
          </h1>
        </div>
        {card ? (
          <span className="border-io-stroke text-io-ink-2 rounded-io-tag border px-2 py-0.5 text-[11.5px]">
            {card.level.label} · Supplier RFQs
          </span>
        ) : null}
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px] items-start gap-5 overflow-auto px-7 py-5">
        <div className="min-w-0">
          {card ? (
            <ReviewCardClient
              card={card}
              editing={false}
              editHref={`/enquiries/${view.enquiryRef}/rfqs/${view.rfqRef}`}
              closeEditHref={back}
              conflictHref={back}
            />
          ) : (
            <EmptyState
              title="No Send card for this RFQ yet"
              text="Draft the RFQs from the Suppliers tab: the drafts are checked, then the Send card arrives here and in Review."
              align="left"
            />
          )}
          {card ? (
            <p className="mt-3 text-[13px]">
              <Link
                href={`/enquiries/${view.enquiryRef}/rfqs/${view.rfqRef}` as Route}
                className="text-io-accent hover:text-io-accent-hover io-focus"
              >
                Open drafts
              </Link>
            </p>
          ) : null}
        </div>
        <aside
          aria-labelledby="rules-title"
          className="rounded-io-card border-io-line bg-io-card flex flex-col border px-5 py-4"
        >
          <h2 id="rules-title" className="io-eyebrow m-0 pb-2">
            Rules
          </h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {RULES.map((r) => (
              <li key={r.title} className="border-io-line flex items-start gap-3 border-t py-3.5">
                <span
                  aria-hidden="true"
                  className={`${r.mark === '!' ? 'bg-io-warn-tint text-io-warn' : 'bg-io-fill text-io-ink-3'} rounded-io-pill grid size-5 flex-none place-items-center text-[11px] font-semibold`}
                >
                  {r.mark}
                </span>
                <div>
                  <p className="text-io-ink m-0 text-[13px]">{r.title}</p>
                  <p className="text-io-ink-3 m-0 text-[12.5px]">{r.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  )
}
