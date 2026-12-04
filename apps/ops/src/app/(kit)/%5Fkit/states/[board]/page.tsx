import { notFound } from 'next/navigation'
import StatesSheet220 from '../../../../../kit/surfaces/StatesSheet220'
import StatesSheet221 from '../../../../../kit/surfaces/StatesSheet221'
import StatesSheet222 from '../../../../../kit/surfaces/StatesSheet222'
import StatesSheet223 from '../../../../../kit/surfaces/StatesSheet223'

/**
 * /_kit/states/<board>: the S36 state sheets (boards 220–223) drawn with the console's own state rules, for the
 * P24 parity spec. No session, no database; gated like the rest of /_kit (never in production).
 */
const SHEETS: Record<string, () => React.ReactNode> = {
  '220': () => <StatesSheet220 />,
  '221': () => <StatesSheet221 />,
  '222': () => <StatesSheet222 />,
  '223': () => <StatesSheet223 />,
}

export default async function StatesSheetPage({ params }: { params: Promise<{ board: string }> }) {
  const sheet = SHEETS[(await params).board]
  if (!sheet) notFound()
  return sheet()
}
