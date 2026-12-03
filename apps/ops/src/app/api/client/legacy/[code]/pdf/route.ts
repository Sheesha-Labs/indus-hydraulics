import { legacyQuoteCode } from '../../../../../../lib/route-params'
import { hit } from '../../../../../../server/access/rate-limit'
import { signFileToken } from '../../../../../../server/documents/file-token'
import {
  findLegacyQuotation,
  recordLegacyOpen,
  verifyLegacyLink,
} from '../../../../../../server/documents/legacy-quote'

/**
 * /api/client/legacy/<code>/pdf?token= (S21-T07; the website's /api/quotes/<code>/pdf redirects here): the stored PDF of an old website quotation. The same verification as the
 * page; then a redirect to the files service with a five-minute token for that one file (never a public URL).
 * A bad token, an unknown code or a quotation without a stored PDF answers 404 alike.
 */
export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const notFound = () => new Response('Not found', { status: 404, headers: NO_STORE })
  if (!legacyQuoteCode.safeParse(code).success) return notFound()
  if (!(await hit(`legacy-q-pdf:${code}`, { windowSeconds: 3_600, max: 30 }))) return notFound()
  const token = new URL(request.url).searchParams.get('token')
  if (!verifyLegacyLink(token, code).ok) return notFound()
  const q = await findLegacyQuotation(code)
  if (!q?.pdfFileId) return notFound()
  await recordLegacyOpen(q, 'pdf')
  const target = new URL(`/api/files/${q.pdfFileId}`, request.url)
  target.searchParams.set('t', signFileToken(q.pdfFileId))
  target.searchParams.set('inline', '1')
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: target.toString() } })
}
