/**
 * Certificate checks for an inspection (S25-T02, board 42; 10-architecture §4.6 `check_certificates`). Pure and
 * deterministic: the facts come from the certificates (read by a person or a parser), and every verdict — sets
 * covered, heat numbers against the supplier's packing list, grade against the PO — is decided here, never by a model.
 */

export const CERTIFICATE_KINDS = [
  'mill_test_certificate',
  'certificate_of_conformity',
  'certificate_of_origin',
  'test_report',
] as const
export type CertificateKind = (typeof CERTIFICATE_KINDS)[number]

export const CERTIFICATE_WORD: Record<CertificateKind, string> = {
  mill_test_certificate: 'MTC',
  certificate_of_conformity: 'CoC',
  certificate_of_origin: 'CoO',
  test_report: 'Test report',
}

export interface CertificateFacts {
  documentId?: string | null
  kind: CertificateKind
  /** As written, e.g. "EN 10204 3.1". */
  standard?: string | null
  heats: readonly string[]
  /** The PO line it covers; null = the whole PO. */
  linePosition: number | null
  setsCovered: number | null
  grade: string | null
}

export interface CertificatePoLine {
  position: number
  qty: number
  grade?: string | null
}

export interface CertificateRequirement {
  kind: CertificateKind
  /** null = one for the whole PO. */
  linePosition: number | null
  /** The supplier's promise for a missing certificate (YYYY-MM-DD). */
  dueAt?: string | null
}

export interface DocumentCheckDraft {
  documentKind: CertificateKind
  against: string
  linePosition: number | null
  documentId: string | null
  status: 'received' | 'missing'
  checkResult: string
  ok: boolean
  dueAt: string | null
}

export interface CertificateCheckInput {
  poLines: readonly CertificatePoLine[]
  certificates: readonly CertificateFacts[]
  /** Heat numbers on the supplier's packing list; null when there is no packing list yet. */
  packingListHeats: readonly string[] | null
  requirements: readonly CertificateRequirement[]
}

const norm = (s: string) => s.replace(/\s+/g, '').toUpperCase()
const sameGrade = (a: string, b: string) =>
  norm(a).replace(/[-_/.]/g, '') === norm(b).replace(/[-_/.]/g, '')

/** One MTC per PO line: the default when the client's ITP names nothing else. */
export function defaultCertificateRequirements(
  poLines: readonly CertificatePoLine[]
): CertificateRequirement[] {
  return poLines.map((l) => ({ kind: 'mill_test_certificate', linePosition: l.position }))
}

export function checkCertificates(input: CertificateCheckInput): DocumentCheckDraft[] {
  const pl = input.packingListHeats ? new Set(input.packingListHeats.map(norm)) : null
  return input.requirements.map((req) => {
    const line =
      req.linePosition == null
        ? null
        : (input.poLines.find((l) => l.position === req.linePosition) ?? null)
    const against = req.linePosition == null ? 'Whole PO' : `Line ${req.linePosition}`
    const certs = input.certificates.filter(
      (c) =>
        c.kind === req.kind && (req.linePosition == null || c.linePosition === req.linePosition)
    )
    const base = { documentKind: req.kind, against, linePosition: req.linePosition }
    if (certs.length === 0)
      return {
        ...base,
        documentId: null,
        status: 'missing',
        checkResult: 'Not received',
        ok: false,
        dueAt: req.dueAt ?? null,
      }

    const problems: string[] = []
    const passes: string[] = []
    if (line) {
      const covered = certs.reduce((s, c) => s + (c.setsCovered ?? 0), 0)
      const anyCount = certs.some((c) => c.setsCovered != null)
      if (anyCount && covered < line.qty) problems.push(`Covers ${covered} of ${line.qty} sets`)
      else if (anyCount) passes.push(`Covers ${line.qty} of ${line.qty} sets`)
      if (line.grade) {
        const wrong = certs.find((c) => c.grade && !sameGrade(c.grade, line.grade!))
        if (wrong) problems.push(`Grade ${wrong.grade} where the PO says ${line.grade}`)
      }
    }
    if (req.kind === 'mill_test_certificate') {
      const heats = [...new Set(certs.flatMap((c) => c.heats.map(norm)))]
      if (heats.length === 0) problems.push('No heat number on the certificate')
      else if (pl) {
        const off = heats.filter((h) => !pl.has(h))
        if (off.length) problems.push(`Heat ${off.join(', ')} not on the packing list`)
        else passes.push('Heat nos match PL')
      }
    }
    return {
      ...base,
      documentId: certs[0]!.documentId ?? null,
      status: 'received',
      checkResult: problems.length
        ? problems.join(' · ')
        : passes.length
          ? passes.join(' · ')
          : 'Received',
      ok: problems.length === 0,
      dueAt: null,
    }
  })
}

/** Every required certificate is ok, or a person marked it not applicable. */
export function certificatesOk(
  checks: ReadonlyArray<{ ok: boolean | null; status: string }>
): boolean {
  return checks.every((c) => c.status === 'not_applicable' || c.ok === true)
}

/** The Assistant strip sentence: "Checked 3 MTCs against the ITP; line 2 covers 5 of 6 sets." */
export function certificateSentence(checks: readonly DocumentCheckDraft[]): string {
  const received = checks.filter((c) => c.status === 'received')
  const kinds = new Map<CertificateKind, number>()
  for (const c of received) kinds.set(c.documentKind, (kinds.get(c.documentKind) ?? 0) + 1)
  const what = [...kinds]
    .map(([k, n]) => `${n} ${CERTIFICATE_WORD[k]}${n === 1 || k === 'test_report' ? '' : 's'}`)
    .join(', ')
  const head = received.length ? `Checked ${what} against the ITP` : 'No certificate received yet'
  const bad = checks
    .filter((c) => !c.ok)
    .map(
      (c) =>
        `${c.against.toLowerCase()} ${c.checkResult.charAt(0).toLowerCase()}${c.checkResult.slice(1)}`
    )
  return bad.length ? `${head}; ${bad.join('; ')}.` : `${head}; all ok.`
}
