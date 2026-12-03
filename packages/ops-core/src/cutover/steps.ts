// The cutover checklist's rules (S21-T01, board 237, ADR-26). Pure: the server applies them inside its transaction.

export const CUTOVER_STEPS = [
  'coverage',
  'numbering',
  'legacy_import',
  'intake_switch',
  'admin_menu',
  'quote_crons',
  'admin_screens',
] as const
export type CutoverStepKey = (typeof CUTOVER_STEPS)[number]

export type CutoverStepStatus = 'todo' | 'in_progress' | 'done' | 'skipped' | 'rolled_back'

export function isCutoverStep(key: string): key is CutoverStepKey {
  return (CUTOVER_STEPS as readonly string[]).includes(key)
}

/**
 * Forward only: To do → In progress → Done. A rolled-back step (intake) starts again from In progress. Done is
 * final; the only way back from it is the intake rollback, which is its own action.
 */
export function cutoverTransitionError(
  from: CutoverStepStatus,
  to: 'in_progress' | 'done'
): string | null {
  if (from === to)
    return to === 'done' ? 'This step is already done.' : 'This step is already in progress.'
  if (from === 'done') return 'This step is done; it cannot go back.'
  if (from === 'skipped') return 'This step was skipped.'
  return null
}

export type CutoverEvidence = { note?: string; links?: Array<{ label: string; href: string }> }

/** Marking a step done needs something to show for it: a note of 5 characters or more, or a link. */
export function evidenceError(e: CutoverEvidence | null | undefined): string | null {
  const note = e?.note?.trim() ?? ''
  const links = e?.links ?? []
  if (note.length >= 5 || links.length > 0) return null
  return 'Say what shows this step is done: a short note or a link.'
}

export type SignoffState = 'not_required' | 'awaiting' | 'signed'

export function signoffState(row: {
  ownerOnly: boolean
  status: CutoverStepStatus
  signedOffAt: Date | string | null
}): SignoffState {
  if (!row.ownerOnly) return 'not_required'
  if (row.signedOffAt) return 'signed'
  return row.status === 'done' ? 'awaiting' : 'not_required'
}

/** The sign-off rules: the Owner signs an ownerOnly step once it is done, once. */
export function signoffError(
  row: { ownerOnly: boolean; status: CutoverStepStatus; signedOffAt: Date | string | null },
  role: string
): string | null {
  if (role !== 'owner') return 'Only the Owner signs off this step.'
  if (!row.ownerOnly) return 'This step needs no sign-off.'
  if (row.status !== 'done') return 'Mark the step done before signing it off.'
  if (row.signedOffAt) return 'This step is already signed off.'
  return null
}

export type CutoverState =
  | { kind: 'in_progress'; done: number; total: number }
  | { kind: 'switched' }
  | { kind: 'rolled_back' }

/**
 * The header chip: Rolled back while intake is rolled back; Switched once intake is switched to Operations and
 * every step is done (and signed where it must be); otherwise In progress · n of 7 (a step awaiting its sign-off
 * is not yet counted).
 */
export function cutoverState(
  rows: Array<{
    key: string
    ownerOnly: boolean
    status: CutoverStepStatus
    signedOffAt: Date | string | null
  }>,
  route: string | null
): CutoverState {
  if (rows.find((r) => r.key === 'intake_switch')?.status === 'rolled_back')
    return { kind: 'rolled_back' }
  const done = rows.filter((r) => r.status === 'done' && signoffState(r) !== 'awaiting').length
  if (route === 'ops' && done === rows.length && rows.length === CUTOVER_STEPS.length)
    return { kind: 'switched' }
  return { kind: 'in_progress', done, total: CUTOVER_STEPS.length }
}
