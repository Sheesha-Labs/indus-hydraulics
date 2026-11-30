import { z } from 'zod'

/**
 * The exact outgoing content as one hash (S12-T01a). The identifier check stores the hash it checked; the send
 * worker recomputes it from the queued row and its stored attachments and sends only when a passing check exists for
 * that very hash. So an edit after the check — one character of the body, a swapped attachment, an added Cc —
 * needs a new check.
 *
 * Canonical JSON: fixed key order, addresses trimmed, lower-cased and sorted, attachments sorted by file name then
 * hash. Pure: the caller passes the hasher (sha256 hex on the server).
 */
export const outboundContentSchema = z.strictObject({
  subject: z.string(),
  bodyText: z.string().nullable(),
  bodyHtml: z.string().nullable(),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  attachments: z.array(
    z.strictObject({ fileName: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })
  ),
})
export type OutboundContent = z.infer<typeof outboundContentSchema>

const addresses = (list: readonly string[]) =>
  [...new Set(list.map((a) => a.trim().toLowerCase()).filter(Boolean))].sort()

export function canonicalOutboundContent(input: OutboundContent): string {
  const c = outboundContentSchema.parse(input)
  const attachments = [...c.attachments].sort((a, b) =>
    a.fileName === b.fileName
      ? a.sha256.localeCompare(b.sha256)
      : a.fileName.localeCompare(b.fileName)
  )
  return JSON.stringify([
    ['subject', c.subject],
    ['bodyText', c.bodyText ?? ''],
    ['bodyHtml', c.bodyHtml ?? ''],
    ['to', addresses(c.to)],
    ['cc', addresses(c.cc)],
    ['attachments', attachments.map((a) => [a.fileName, a.sha256])],
  ])
}

export function outboundContentHash(
  input: OutboundContent,
  hash: (text: string) => string
): string {
  return hash(canonicalOutboundContent(input))
}
