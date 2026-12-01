import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { computeLandedForQuote } from './landed'

/**
 * After a supplier quote is confirmed (S16): land it. Called after the confirm's transaction has committed, never
 * inside it. A failure is logged and never undoes the confirm; Compare offers "Recompute" and the next confirm on
 * the enquiry lands it again.
 */
export async function afterQuoteConfirmed(quoteId: string): Promise<{ written: number }> {
  try {
    const r = await computeLandedForQuote(quoteId)
    return { written: r.written }
  } catch (error) {
    Sentry.withScope((scope) => {
      scope.setTag('step', 'landed')
      Sentry.captureException(error)
    })
    return { written: 0 }
  }
}
