import { NextResponse } from 'next/server'
import { auth } from '../../../../../../lib/admin-auth'
import { hasRole, ROLES } from '../../../../../../lib/rbac'

/**
 * Retired at the S21 cutover: quotations and RFQs live in Indus Operations. Staff still sign in to reach it, so a
 * stale bookmark learns where the document went; everyone else gets the same 403 as before.
 */
export async function GET() {
  const session = await auth()
  if (!hasRole(session, ROLES.RFQ_REVIEW)) return new NextResponse('Forbidden', { status: 403 })
  return NextResponse.json({ error: 'moved_to_operations' }, { status: 410 })
}
