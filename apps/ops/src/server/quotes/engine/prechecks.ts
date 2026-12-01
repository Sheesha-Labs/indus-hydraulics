import type { ParsedDocument } from '../../intake/parse/types'

/**
 * Before any model call (S15-T01a, 08 §3): a password-protected file is not read (ask_open_copy asks for an open
 * copy), a reply that only points at a portal is a task for a person (the Assistant never logs in), an archive is
 * expanded by S08 before it gets here, and the pages are counted for the escalation rule.
 */
export interface CaptureSource {
  /** mail_message.id for the body, stored_file.id for a file: what a span points into. */
  sourceId: string
  kind: 'body' | 'file'
  filename: string
  doc: ParsedDocument
  bytes: Uint8Array | null
  sha256: string | null
}

export type Precheck =
  | { kind: 'password_protected'; files: string[] }
  | { kind: 'portal_link'; url: string }
  | { kind: 'unreadable'; files: string[] }

export interface PrecheckResult {
  blocked: Precheck[]
  /** Sources the model reads, in order: files first, then the body. */
  readable: CaptureSource[]
  pages: number
}

const READABLE = new Set(['pdf', 'sheet', 'docx', 'image', 'email'])
const PORTAL_WORDS =
  /\b(portal|supplier portal|log ?in|sign ?in|download (it|your|the)|available (on|at|in) (our|the)|click (here|the link)|access (it|your|the))\b/i
const URL_RE = /https?:\/\/[^\s<>"')\]]+/i

/** The first link in the fresh part of a body that reads like "your quote is on our portal". Never followed. */
export function portalLink(text: string | null | undefined): string | null {
  if (!text || !PORTAL_WORDS.test(text)) return null
  return URL_RE.exec(text)?.[0] ?? null
}

export function precheck(
  sources: readonly CaptureSource[],
  freshBody: string | null
): PrecheckResult {
  const blocked: Precheck[] = []
  const locked = sources.filter((s) => s.doc.kind === 'password_protected').map((s) => s.filename)
  if (locked.length) blocked.push({ kind: 'password_protected', files: locked })
  const unreadable = sources
    .filter(
      (s) => s.kind === 'file' && (s.doc.kind === 'unreadable' || s.doc.kind === 'unsupported')
    )
    .map((s) => s.filename)
  if (unreadable.length) blocked.push({ kind: 'unreadable', files: unreadable })
  const files = sources.filter((s) => s.kind === 'file' && READABLE.has(s.doc.kind))
  const body = sources.filter((s) => s.kind === 'body' && s.doc.kind === 'email')
  const link = portalLink(freshBody)
  if (link && !files.length) blocked.push({ kind: 'portal_link', url: link })
  const pages = files.reduce((n, s) => n + (s.doc.kind === 'pdf' ? s.doc.pageCount : 1), 0)
  return { blocked, readable: [...files, ...body], pages }
}
