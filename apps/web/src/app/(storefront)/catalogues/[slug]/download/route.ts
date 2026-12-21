import { createHash } from 'node:crypto'
import { after, NextResponse } from 'next/server'
import { db } from '@indus/db'
import { getCatalogue } from '@indus/domain'
import { catalogueFilePath, catalogueFileUrl, trackedParams } from '../../../../../lib/catalogues'

/**
 * `/catalogues/{slug}/download` — the link every catalogue button and every
 * outreach email points at.
 *
 * It does two things: send the visitor to the PDF, and note that they asked.
 * The PDF is served from our own domain (`/catalogues/files/<file>`, a rewrite
 * to storage), so the new tab never shows the storage host. A new edition is a
 * file swap in storage, never a deploy, and a link already sent keeps working.
 *
 * The click is recorded AFTER the redirect has gone out (`after`), best effort:
 * a failed insert is logged and ignored, never allowed to break a download.
 * Only a hash of the IP is stored. Mail scanners and link prefetchers also
 * follow links, so the user agent is kept for filtering them out of the count.
 *
 * Unknown slug: 404. File not configured: /contact, not a dead file.
 * `no-store` on every response — a cached redirect would hide the click.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'cache-control': 'no-store' } as const

type Params = { params: Promise<{ slug: string }> }

export async function GET(request: Request, { params }: Params) {
  const { slug } = await params
  const catalogue = getCatalogue(slug)
  if (!catalogue) return new NextResponse('Not found', { status: 404, headers: NO_STORE })

  const url = new URL(request.url)
  const fileUrl = catalogueFileUrl(catalogue)

  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const ip = forwarded || request.headers.get('x-real-ip') || ''
  const tracking = trackedParams(url.searchParams)
  after(async () => {
    try {
      await db.catalogueDownload.create({
        data: {
          slug: catalogue.slug,
          ...tracking,
          referrer: request.headers.get('referer')?.slice(0, 500) ?? null,
          ipHash: ip ? createHash('sha256').update(`catalogue:${ip}`).digest('hex') : null,
          userAgent: request.headers.get('user-agent')?.slice(0, 500) ?? null,
        },
      })
    } catch (error) {
      console.error('[catalogues] could not record a download', error)
    }
  })

  if (!fileUrl) {
    return NextResponse.redirect(new URL('/contact', url.origin), {
      status: 307,
      headers: NO_STORE,
    })
  }
  // On our own domain: next.config.ts rewrites this path to the storage folder.
  return NextResponse.redirect(new URL(catalogueFilePath(catalogue), url.origin), {
    status: 307,
    headers: NO_STORE,
  })
}
