/**
 * The board 116 estimate (S20-T03, C33): a real time and cost, never a constant ("about 3 h"). Pure.
 *
 *   time  Gmail allows the job 3,000 quota units a minute. Every message is listed and metadata-read (the pre-pass,
 *         20 units each plus 5 a page of 500); about 60 % survive the pre-filter and cost 120 units each to read in
 *         full. Plus an hour for the Batches turnaround. Rounded UP to whole hours.
 *   cost  per thread a classification on the small model; a quarter of client threads also an extraction on the
 *         larger one; one company naming per ten threads. Batch rates are half the list price. Zoho and the old
 *         admin cost no model calls.
 */
export interface ModelPrice {
  /** USD per million input tokens. */
  inputPerMtok: number
  outputPerMtok: number
}

export interface EstimateInput {
  /** Messages per selected mailbox in range (Gmail's resultSizeEstimate). */
  messages: { sales?: number; purchase?: number }
  /** Threads per selected mailbox (about a third of messages when unknown). */
  threads?: { sales?: number; purchase?: number }
  small: ModelPrice
  large: ModelPrice
}

export const GMAIL_UNITS_PER_MINUTE = 3_000
export const PREPASS_UNITS = 20
export const FULL_UNITS = 120
export const SURVIVING = 0.6
export const BATCH_TURNAROUND_MINUTES = 60
export const BATCH_FACTOR = 0.5

const TOKENS = {
  classify: { input: 2_500, output: 300 },
  extract: { input: 4_000, output: 800 },
  company: { input: 600, output: 100 },
}

const usd = (t: { input: number; output: number }, p: ModelPrice) =>
  ((t.input * p.inputPerMtok + t.output * p.outputPerMtok) / 1_000_000) * BATCH_FACTOR

export function importEstimate(i: EstimateInput): {
  hours: number
  usd: number
  messages: number
  threads: number
} {
  const messages = (i.messages.sales ?? 0) + (i.messages.purchase ?? 0)
  const tSales = i.threads?.sales ?? Math.ceil((i.messages.sales ?? 0) / 3)
  const tPurchase = i.threads?.purchase ?? Math.ceil((i.messages.purchase ?? 0) / 3)
  const threads = tSales + tPurchase
  const units =
    messages * PREPASS_UNITS + Math.ceil(messages / 500) * 5 + messages * SURVIVING * FULL_UNITS
  const minutes = units / GMAIL_UNITS_PER_MINUTE + (messages > 0 ? BATCH_TURNAROUND_MINUTES : 0)
  const cost =
    threads * SURVIVING * usd(TOKENS.classify, i.small) +
    tSales * SURVIVING * 0.25 * usd(TOKENS.extract, i.large) +
    Math.ceil((threads * SURVIVING) / 10) * usd(TOKENS.company, i.large)
  return {
    hours: messages > 0 ? Math.max(1, Math.ceil(minutes / 60)) : 0,
    usd: Math.ceil(cost * 100) / 100,
    messages,
    threads,
  }
}
