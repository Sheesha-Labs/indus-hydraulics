/**
 * The pipeline (S33-T01, board 55): the C7 display column of a stored enquiry stage, and the probability that
 * weighs it (a quotation's own probability wins over the stage default from `reports.stage_probabilities`). Pure.
 */
export const PIPELINE_COLUMNS = [
  'enquiry',
  'sourcing',
  'quotes_in',
  'quoted',
  'negotiation',
] as const
export type PipelineColumn = (typeof PIPELINE_COLUMNS)[number]

export const PIPELINE_COLUMN_LABEL: Readonly<Record<PipelineColumn, string>> = {
  enquiry: 'Enquiry',
  sourcing: 'Sourcing',
  quotes_in: 'Quotes in',
  quoted: 'Quoted',
  negotiation: 'Negotiation',
}

export function pipelineColumn(stage: string): PipelineColumn | null {
  switch (stage) {
    case 'new':
    case 'qualifying':
      return 'enquiry'
    case 'sourcing':
      return 'sourcing'
    case 'quotes_in':
    case 'pricing':
      return 'quotes_in'
    case 'quoted':
      return 'quoted'
    case 'negotiation':
      return 'negotiation'
    default:
      return null
  }
}

export function effectiveProbability(
  stagePct: number,
  quotationPct: number | null | undefined
): number {
  return quotationPct ?? stagePct
}
