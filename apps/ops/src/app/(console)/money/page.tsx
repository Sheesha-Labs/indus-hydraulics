import MoneyOverview from '../../../components/money/MoneyOverview'
import { getMoneyOverview } from '../../../data/money/overview'
import { requireOpsUser } from '../../../lib/access'
import { signInFor } from '../../../lib/page-access'

/** Board 202 · Money (S27-T02, T8 dashboard): cash in and out, invoices due and payments waiting. */
export default async function MoneyPage() {
  await requireOpsUser().catch(signInFor(`/money`))
  return <MoneyOverview v={await getMoneyOverview()} />
}
