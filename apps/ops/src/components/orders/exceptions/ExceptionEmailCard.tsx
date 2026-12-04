import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { ReactNode } from 'react'

/**
 * S28 · one drafted exception email (the DraftEmailCard of boards 195-201): who it goes to and from which mailbox,
 * the body as it will read, and where it stands. Approval happens in Review (order_exception_email, Draft and ask);
 * the page drafts or redrafts it.
 */
export interface ExceptionEmailCardProps {
  eyebrow: string
  to: string | null
  mailbox: 'sales' | 'purchase'
  body: string | null
  state: string | null
  /** Why it is not drafted (e.g. "Client date not affected"); shown instead of the body. */
  empty?: string
  children?: ReactNode
}

const STATE: Record<string, { tone: 'ok' | 'warn' | 'n' | 'bad'; label: string }> = {
  proposed: { tone: 'warn', label: 'Waiting in Review' },
  later: { tone: 'n', label: 'Later' },
  approved: { tone: 'ok', label: 'Approved · sending' },
  edited_approved: { tone: 'ok', label: 'Approved · sending' },
  queued: { tone: 'ok', label: 'Sending' },
  running: { tone: 'ok', label: 'Sending' },
  done: { tone: 'ok', label: 'Sent' },
  rejected: { tone: 'bad', label: 'Rejected' },
  failed: { tone: 'bad', label: 'Failed' },
  undone: { tone: 'n', label: 'Undone' },
  cancelled: { tone: 'n', label: 'Cancelled' },
}

export default function ExceptionEmailCard({
  eyebrow,
  to,
  mailbox,
  body,
  state,
  empty,
  children,
}: ExceptionEmailCardProps) {
  const s = state ? STATE[state] : null
  return (
    <Card eyebrow={eyebrow}>
      <div data-part="exception-email" className="flex flex-col gap-2.5">
        <p className="text-io-ink-3 m-0 text-[12px]">
          To {to ?? 'no contact on file'} · {mailbox}@
        </p>
        {body ? (
          <div className="border-io-line rounded-io-ctl bg-io-well text-io-ink border px-3.5 py-3 text-[13px] leading-[1.55] whitespace-pre-line">
            {body}
          </div>
        ) : (
          <p className="text-io-ink-2 m-0 text-[12.5px]">{empty ?? 'Not drafted yet.'}</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {children}
          {s ? <Chip tone={s.tone} label={s.label} /> : null}
        </div>
      </div>
    </Card>
  )
}
