import { after } from 'next/server'
import { docLinkToken } from '../../../../../lib/route-params'
import { resolveToken, type Resolved } from '../../../../../server/documents/links'
import { recordDownload, requestFacts } from '../../../../../server/documents/opens'
import { fileForServing, SIGNED_URL_SECONDS } from '../../../../../server/storage/files'
import { getStorage, usesLocalStorage } from '../../../../../server/storage/storage'

/**
 * `/api/client/pdf/<token>` (S18-T02/T04, ADR-14, ADR-21): the ISSUED PDF of a client link, the same bytes that
 * were attached to the email, never re-rendered. No session: the token is the credential and the link row decides
 * (active, or replaced: a superseded revision stays downloadable). A 302 to a 60-second signed Storage URL with
 * `Referrer-Policy: no-referrer` (the proxy's client headers); the download is recorded after the response. A link
 * whose PDF is still being made goes back to its page (the generating state); every other state goes to its page
 * too, which explains itself. Route handlers live under api/ (route-tree rule), so this is not /q/<token>/pdf.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }

async function resolveAny(token: string): Promise<{ r: Resolved; prefix: '/q' | '/d' }> {
  const q = await resolveToken(token, '/q')
  if (q.state !== 'invalid') return { r: q, prefix: '/q' }
  return { r: await resolveToken(token, '/d'), prefix: '/d' }
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const parsed = docLinkToken.safeParse(token)
  if (!parsed.success) return new Response('Not found', { status: 404, headers: NO_STORE })
  const { r, prefix } = await resolveAny(parsed.data)
  if (r.state === 'invalid') return new Response('Not found', { status: 404, headers: NO_STORE })
  const back = new URL(`${prefix}/${parsed.data}`, request.url)
  const fileId = r.version?.fileId
  if ((r.state !== 'active' && r.state !== 'replaced') || !fileId)
    return new Response(null, { status: 302, headers: { ...NO_STORE, Location: back.pathname } })
  const file = await fileForServing(fileId)
  if (!file)
    return new Response(null, { status: 302, headers: { ...NO_STORE, Location: back.pathname } })
  const facts = requestFacts(request.headers)
  after(() => recordDownload(r.link.id, facts))
  if (usesLocalStorage()) {
    // Local development only: the stand-in's signed URLs need a console session, a client has none.
    const stream = await getStorage().openRead(file.bucket, file.path)
    if (!stream) return new Response('Not found', { status: 404, headers: NO_STORE })
    return new Response(stream, {
      headers: {
        ...NO_STORE,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${file.filename.replace(/"/g, '')}"`,
      },
    })
  }
  const url = await getStorage().createSignedUrl(file.bucket, file.path, SIGNED_URL_SECONDS, {
    download: file.filename,
  })
  if (!url) return new Response('Not found', { status: 404, headers: NO_STORE })
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: url } })
}
