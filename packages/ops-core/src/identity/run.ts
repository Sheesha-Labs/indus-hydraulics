import { htmlToScannable, scanFileName, scanSurface } from './match'
import { scanImageExif, scanOfficeMeta, scanPdfMeta } from './scan-meta'
import {
  checkSurfacesSchema,
  type CheckDirection,
  type CheckSurfaces,
  type Finding,
  type IdentityTerm,
  type Surface,
} from './types'

/**
 * The deterministic identifier check over everything that leaves in one message (S12-T01a, ADR-13): subject, text
 * and HTML bodies, the recipients, a research query, and each attachment's text, file name and metadata. Any
 * finding fails it; a deterministic finding can never be overridden — the text must change.
 */
export const DETERMINISTIC_CHECK_VERSION = 'identity-det@1'

const ADDRESS_KINDS: ReadonlySet<string> = new Set([
  'email',
  'domain',
  'supplier_email',
  'supplier_domain',
])

export interface DeterministicResult {
  direction: CheckDirection
  findings: Finding[]
  passed: boolean
  checkVersion: string
  /** What was looked at, for the panel ("Scanned: subject, body, 2 attachments, file names, PDF metadata"). */
  scanned: { surface: Surface; count: number }[]
}

export function runDeterministicCheck(input: {
  direction: CheckDirection
  deny: readonly IdentityTerm[]
  surfaces: CheckSurfaces
}): DeterministicResult {
  const s = checkSurfacesSchema.parse(input.surfaces)
  const deny = input.deny
  const findings: Finding[] = []
  const counts = new Map<Surface, number>()
  const seen = (surface: Surface, n = 1) => counts.set(surface, (counts.get(surface) ?? 0) + n)

  if (s.subject !== undefined) {
    seen('subject')
    findings.push(...scanSurface(s.subject, deny, 'subject'))
  }
  if (s.bodyText !== undefined) {
    seen('body_text')
    findings.push(...scanSurface(s.bodyText, deny, 'body_text'))
  }
  if (s.bodyHtml !== undefined) {
    seen('body_html')
    findings.push(...scanSurface(htmlToScannable(s.bodyHtml), deny, 'body_html'))
  }
  // Recipients are addresses: only an address or a domain can match there (a name's first word in a supplier's
  // own domain is not a leak).
  const addressTerms = deny.filter((t) => ADDRESS_KINDS.has(t.kind))
  if (s.to?.length) {
    seen('to', s.to.length)
    findings.push(...scanSurface(s.to.join('\n'), addressTerms, 'to'))
  }
  if (s.cc?.length) {
    seen('cc', s.cc.length)
    findings.push(...scanSurface(s.cc.join('\n'), addressTerms, 'cc'))
  }
  if (s.query !== undefined) {
    seen('query')
    findings.push(...scanSurface(s.query, deny, 'query'))
  }
  for (const a of s.attachments ?? []) {
    seen('file_name')
    findings.push(...scanFileName(a.fileName, deny))
    if (a.text !== undefined) {
      seen('attachment_text')
      findings.push(...scanSurface(a.text, deny, 'attachment_text'))
    }
    if (a.pdfMeta) {
      seen('pdf_meta')
      findings.push(...scanPdfMeta(a.pdfMeta, deny))
    }
    if (a.officeMeta) {
      seen('office_meta')
      findings.push(...scanOfficeMeta(a.officeMeta, deny))
    }
    if (a.exif) {
      seen('image_exif')
      findings.push(...scanImageExif(a.exif, deny))
    }
  }
  return {
    direction: input.direction,
    findings,
    passed: findings.length === 0,
    checkVersion: DETERMINISTIC_CHECK_VERSION,
    scanned: [...counts].map(([surface, count]) => ({ surface, count })),
  }
}
