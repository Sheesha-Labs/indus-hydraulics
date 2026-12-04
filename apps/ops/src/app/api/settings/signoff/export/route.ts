import { exportSignoffList } from '../../../../../data/signoff'
import { AccessError, requireOpsUser } from '../../../../../lib/access'

export const dynamic = 'force-dynamic'

/** S37-T06 · the sign-off list as CSV for the review meeting. Owner only, checked here as well as by the proxy. */
export async function GET() {
  try {
    await requireOpsUser(['owner'])
  } catch (e) {
    if (e instanceof AccessError)
      return new Response('Only the Owner can export the sign-off list', { status: 403 })
    throw e
  }
  const csv = await exportSignoffList()
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="signoff-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
    },
  })
}
