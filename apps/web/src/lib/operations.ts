/**
 * Indus Operations (S21 cutover): the console that owns enquiries, RFQs, quotations, orders and the INDUS/Q
 * sequence. A constant, not an env var: the storefront's only Operations-bound URLs are the moved admin pages and
 * the old /quote redirects.
 */
export const OPERATIONS_ORIGIN = 'https://operations.indushydraulics.com'

/**
 * S21 cutover: /quote/<RFQ code>?token=… → Indus Operations' /q/legacy/<code>?token=… (308, no page render).
 * Only the token travels; nothing else in the query does. Null for any other path.
 */
export function legacyQuoteRedirect(pathname: string, params: URLSearchParams): string | null {
  const m = /^\/quote\/([A-Za-z0-9-]{4,64})\/?$/.exec(pathname)
  if (!m || m[1] === 'submit') return null
  const target = new URL(`/q/legacy/${m[1]}`, OPERATIONS_ORIGIN)
  const token = params.get('token')
  if (token) target.searchParams.set('token', token)
  return target.toString()
}

/**
 * S21 cutover: /api/quotes/<quote code>/pdf?token=… → Indus Operations' legacy PDF route. The website token names
 * the RFQ (its code is what Operations finds the imported quotation by), so the caller passes the RFQ code.
 */
export function legacyQuotePdfRedirect(rfqCode: string, token: string | null): string {
  const target = new URL(`/api/client/legacy/${encodeURIComponent(rfqCode)}/pdf`, OPERATIONS_ORIGIN)
  if (token) target.searchParams.set('token', token)
  return target.toString()
}
