import { NextResponse, type NextRequest } from 'next/server'
import { AccessError, requireOpsUser } from '../../../../../lib/access'
import { finishZohoConnect, zohoCallbackRedirect } from '../../../../../server/zoho/oauth'

/**
 * Zoho's redirect after consent (S20-T01, 08-map-integrations §4.1). A signed-in route that verifies the signed
 * single-use state, reads the data centre Zoho names (`location`, `accounts-server`), exchanges the code there and
 * stores the sealed tokens. The only Zoho call made from a route handler. Redirects with an outcome code only:
 * never a token, an organisation id or a name.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const base = request.nextUrl.origin
  let userId: string | null = null
  try {
    userId = (await requireOpsUser(['owner'])).id
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    return NextResponse.redirect(new URL('/sign-in?next=%2Fsettings%2Fintegrations', base), 303)
  }
  const q = request.nextUrl.searchParams
  const outcome = await finishZohoConnect(
    {
      code: q.get('code'),
      state: q.get('state'),
      error: q.get('error'),
      location: q.get('location'),
      accountsServer: q.get('accounts-server'),
    },
    userId
  )
  const response = NextResponse.redirect(new URL(zohoCallbackRedirect(outcome), base), 303)
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}
