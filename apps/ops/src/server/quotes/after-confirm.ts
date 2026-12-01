import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { opsDb } from '@indus/ops-db'
import { requestActionQuietly } from '../assistant/request'
import { versionOf } from './compare-load'
import { computeLandedForQuote } from './landed'

/**
 * After a supplier quote is confirmed (S16): land it. Called after the confirm's transaction has committed, never
 * inside it. A failure is logged and never undoes the confirm; Compare offers "Recompute" and the next confirm on
 * the enquiry lands it again.
 */
export async function afterQuoteConfirmed(quoteId: string): Promise<{ written: number }> {
  try {
    const r = await computeLandedForQuote(quoteId)
    await requestRecommendation(quoteId)
    return { written: r.written }
  } catch (error) {
    Sentry.withScope((scope) => {
      scope.setTag('step', 'landed')
      Sentry.captureException(error)
    })
    return { written: 0 }
  }
}

/**
 * #18 (S16-T04) once the enquiry's landed costs change: the version is the set of current landed rows, so an
 * unchanged Compare asks nothing new. Queued quietly; a person's confirm never fails because of it.
 */
export async function requestRecommendation(quoteId: string): Promise<void> {
  const q = await opsDb.supplierQuote.findUnique({
    where: { id: quoteId },
    select: { enquiryId: true },
  })
  if (!q) return
  const rows = await opsDb.landedCost.findMany({
    where: { isCurrent: true, enquiryLine: { enquiryId: q.enquiryId } },
    select: { inputsHash: true },
  })
  if (!rows.length) return
  const version = versionOf(rows.map((x) => x.inputsHash))
  await requestActionQuietly({
    actionKey: 'recommend_sources',
    subjectType: 'enquiry',
    subjectId: q.enquiryId,
    enquiryId: q.enquiryId,
    trigger: 'quote.confirmed',
    origin: 'live',
    sourceVersion: version,
  })
}
