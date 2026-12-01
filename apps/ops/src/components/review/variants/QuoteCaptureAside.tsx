import type { Route } from 'next'
import Link from 'next/link'
import type { QuoteCapturePreview } from '../../../data/proposal-mapper'

/**
 * The #17 card's aside (S15-T05): the captured quote (board 142) and, while exceptions are open, the board 143 page
 * that decides them. The card's Approve waits until the last exception is decided (that confirms the quote).
 */
export default function QuoteCaptureAside({ capture }: { capture: QuoteCapturePreview }) {
  const n = capture.exceptions
  return (
    <div data-part="quote-capture-aside" className="flex flex-col gap-2 text-[12.5px]">
      {n ? (
        <Link
          href={`/review/quotes/${capture.enquiryRef}` as Route}
          className="text-io-accent hover:text-io-accent-hover io-focus font-medium"
        >
          Resolve {n} exception{n === 1 ? '' : 's'} →
        </Link>
      ) : null}
      <Link
        href={`/enquiries/${capture.enquiryRef}/compare/quotes/${capture.quoteId}` as Route}
        className="text-io-accent hover:text-io-accent-hover io-focus"
      >
        Open the captured quote
      </Link>
      <p className="text-io-ink-3 m-0">
        Every value is shown where it was read in the supplier’s original.
      </p>
    </div>
  )
}
