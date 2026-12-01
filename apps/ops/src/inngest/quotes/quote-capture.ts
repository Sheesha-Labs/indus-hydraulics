import { afterCapture } from '../../server/quotes/after-capture'
import { loadManualCapture, loadMessageCapture } from '../../server/quotes/load'
import { persistCapture } from '../../server/quotes/persist'
import { runCaptureStep } from '../../server/quotes/run-capture'
import { emitEvent } from '../emit'
import { defineOpsFunction } from '../define'

/**
 * ops.quote.capture (S15-T03, #17; architecture §4.8 "capture"): a supplier reply classified supplier_quote, or a
 * manual drop, read into supplier quotes. load (DB) → capture (Storage + model, no database connection held) →
 * persist (one transaction per message) → after (the #17 card or automatic confirm, ask_open_copy, the portal
 * task, labels). Live lane, one run per message; an event repeated for the same content does nothing new.
 * (S08's `ops.capture.document` is the enquiry intake's capture; this is the supplier quote's.)
 */
export const QUOTE_CAPTURE_REQUESTED = 'ops/quote.capture.requested' as const

export const quoteCapture = defineOpsFunction(
  {
    id: 'ops.quote.capture',
    lane: 'live',
    perKey: { key: 'event.data.key', limit: 1 },
    retries: 2,
    pause: 'wait',
  },
  [{ event: QUOTE_CAPTURE_REQUESTED }],
  async ({ event, step }) => {
    const d = event.data as { messageId?: string; recipientId?: string; storedFileId?: string }
    const ctx = await step.run('load', () =>
      d.messageId
        ? loadMessageCapture(d.messageId)
        : loadManualCapture({ recipientId: d.recipientId!, storedFileId: d.storedFileId! })
    )
    if (!ctx) return { skipped: 'nothing to capture' }
    if (!ctx.rfq) return { skipped: 'no RFQ for this reply' }
    const captured = await step.run('capture', () => runCaptureStep(ctx))
    const persisted = await step.run('persist', () => persistCapture(ctx, captured))
    const after = await step.run('after', () =>
      afterCapture(ctx, persisted, captured.result.prechecks)
    )
    if (ctx.messageId)
      await step.run('labels', () =>
        emitEvent({
          name: 'ops/review.changed',
          id: `quote-labels:${ctx.messageId}`,
          data: { messageId: ctx.messageId },
        })
      )
    return {
      quotes: persisted.quotes.map((q) => `${q.outcome}:${q.status}`),
      recipient: persisted.recipient,
      model: captured.result.model,
      requested: after.requested.length,
      task: after.task,
    }
  }
)
