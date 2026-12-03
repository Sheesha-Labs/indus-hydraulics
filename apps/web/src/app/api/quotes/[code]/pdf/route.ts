import { NextResponse } from 'next/server'
import { db } from '@indus/db'
import { legacyQuotePdfRedirect } from '../../../../../lib/operations'

type RouteContext = { params: Promise<{ code: string }> }

/**
 * An old quote PDF link (S21 cutover). Quotations live in Indus Operations now; this route only finds the quote's
 * parent RFQ code (what the website token names) and sends the request there with the token unchanged. It no longer
 * verifies the token or reads Storage: Operations does both. Unknown codes and enquiry-only quotes stay 404.
 */
export async function GET(req: Request, { params }: RouteContext) {
  const { code } = await params
  const quote = await db.quote.findUnique({
    where: { code },
    select: { rfq: { select: { code: true } } },
  })
  if (!quote?.rfq) return new NextResponse('Not found', { status: 404 })
  const token = new URL(req.url).searchParams.get('token')
  return NextResponse.redirect(legacyQuotePdfRedirect(quote.rfq.code, token), 308)
}
