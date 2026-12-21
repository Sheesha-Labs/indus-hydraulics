import type { Catalogue } from '@indus/domain'

/**
 * Where a catalogue PDF is served from.
 *
 * The PDFs are not in the repository: they are large and change with each
 * edition. They live in public storage, and `CATALOGUE_FILES_BASE_URL` is the
 * folder they sit in (no trailing slash needed). Unset, nothing is linked:
 * the hub shows "on request" and the download route sends the visitor to
 * /contact instead of to a dead file.
 */
export function catalogueFileUrl(catalogue: Pick<Catalogue, 'fileName'>): string | null {
  const base = (process.env.CATALOGUE_FILES_BASE_URL ?? '').trim().replace(/\/+$/, '')
  if (!base) return null
  return `${base}/${encodeURIComponent(catalogue.fileName)}`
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
