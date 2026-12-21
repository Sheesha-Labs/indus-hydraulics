import type { Catalogue } from '@indus/domain'

/**
 * Where a catalogue PDF is stored, and the address visitors see.
 *
 * The PDFs are not in the repository: they are large and change with each
 * edition. They live in public storage, and `CATALOGUE_FILES_BASE_URL` is the
 * folder they sit in (no trailing slash needed). Unset, nothing is linked:
 * the hub shows "on request" and the download route sends the visitor to
 * /contact instead of to a dead file.
 *
 * Visitors never see the storage host. `next.config.ts` rewrites
 * `/catalogues/files/<file>` to that folder, so the new tab sits on our own
 * domain (`catalogueFilePath`); `catalogueFileUrl` is the storage address the
 * rewrite points at, and doubles as the "is it configured" test.
 */
export function catalogueFileUrl(catalogue: Pick<Catalogue, 'fileName'>): string | null {
  const base = (process.env.CATALOGUE_FILES_BASE_URL ?? '').trim().replace(/\/+$/, '')
  if (!base) return null
  return `${base}/${encodeURIComponent(catalogue.fileName)}`
}

/** The on-domain path of the PDF, served by the rewrite in `next.config.ts`. */
export const CATALOGUE_FILES_PREFIX = '/catalogues/files'

export function catalogueFilePath(catalogue: Pick<Catalogue, 'fileName'>): string {
  return `${CATALOGUE_FILES_PREFIX}/${encodeURIComponent(catalogue.fileName)}`
}

/**
 * The rewrite that serves the PDFs from our own domain, or none when no
 * storage folder is configured. The destination is the folder itself, so the
 * file name passes through untouched.
 */
export function catalogueFileRewrites(base: string | undefined) {
  const folder = (base ?? '').trim().replace(/\/+$/, '')
  return folder
    ? [{ source: `${CATALOGUE_FILES_PREFIX}/:file`, destination: `${folder}/:file` }]
    : []
}

/** The tracked link a button points at. Campaign tags are added by the sender. */
export function catalogueDownloadPath(slug: string): string {
  return `/catalogues/${slug}/download`
}

const TRACKED_PARAMS = ['ref', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const

/** Query values worth keeping, trimmed and length-capped so a crafted link cannot bloat the table. */
export function trackedParams(search: URLSearchParams): {
  ref: string | null
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmContent: string | null
} {
  const pick = (key: (typeof TRACKED_PARAMS)[number]) => {
    const value = (search.get(key) ?? '').trim().slice(0, 120)
    return value === '' ? null : value
  }
  return {
    ref: pick('ref'),
    utmSource: pick('utm_source'),
    utmMedium: pick('utm_medium'),
    utmCampaign: pick('utm_campaign'),
    utmContent: pick('utm_content'),
  }
}
