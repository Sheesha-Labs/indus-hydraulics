import { AccessError, requireOpsUser } from '../../../../../lib/access'
import { quotationDocument, quotationPdf } from '../../../../../server/quotation/document'

/**
 * `/api/quotations/<id>/preview` (S17-T03, board 156 "Preview PDF"): the quotation as it would be issued, with the
 * Draft stamp and the next free number, rendered on demand and never stored. Signed-in people only (the proxy also
 * requires the session); the A4 carries client-facing content only, so a Helper may open it too.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireOpsUser()
  } catch (error) {
    if (error instanceof AccessError)
      return Response.json({ error: 'Sign in required' }, { status: 401, headers: NO_STORE })
    throw error
  }
  const { id } = await params
  if (!UUID.test(id)) return new Response('Not found', { status: 404, headers: NO_STORE })
  const doc = await quotationDocument(id).catch(() => null)
  if (!doc) return new Response('Not found', { status: 404, headers: NO_STORE })
  const bytes = await quotationPdf(doc, true)
  const name = (doc.numberShown ?? 'INDUS-Q-draft').split(' ')[0]!.replace(/\//g, '-')
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...NO_STORE,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${name}-draft.pdf"`,
    },
  })
}
