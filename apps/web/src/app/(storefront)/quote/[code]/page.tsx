import { permanentRedirect } from 'next/navigation'
import { legacyQuoteRedirect } from '../../../../lib/operations'

/**
 * /quote/<code> moved to Indus Operations at the S21 cutover. The proxy redirects before this renders; this page
 * is the fallback if it ever does, with the same target and the token unchanged.
 */
export default async function LegacyQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>
  searchParams: Promise<{ token?: string }>
}) {
  const { code } = await params
  const { token } = await searchParams
  const target = legacyQuoteRedirect(`/quote/${code}`, new URLSearchParams(token ? { token } : {}))
  permanentRedirect(target ?? '/contact')
}
