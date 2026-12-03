/**
 * The intake route change on the record (S19-T06): the pure plan the script runs. Every flip of
 * public.store_settings."intakeRoute" (admin · both · ops) writes one activity row "Intake route changed
 * <from> → <to> · <reason>", so the dark run's start, any rollback and the cutover are all on the record.
 * No database, no environment: scripts/record-intake-route-change.ts feeds it.
 */
export const INTAKE_ROUTES = ['admin', 'both', 'ops'] as const
export type IntakeRouteValue = (typeof INTAKE_ROUTES)[number]

export type RouteChangePlan =
  | { ok: false; reason: string }
  | { ok: true; from: IntakeRouteValue; to: IntakeRouteValue; note: string; flip: boolean }

export function planRouteChange(i: {
  from: string | null
  to: string | undefined
  reason: string | undefined
  recordOnly: boolean
}): RouteChangePlan {
  const reason = i.reason?.trim() ?? ''
  if (reason.length < 5)
    return { ok: false, reason: 'Give the reason with --reason "…" (5 characters or more).' }
  if (!INTAKE_ROUTES.includes(i.to as IntakeRouteValue))
    return { ok: false, reason: '--to must be admin, both or ops.' }
  if (!INTAKE_ROUTES.includes(i.from as IntakeRouteValue))
    return {
      ok: false,
      reason: 'The current route could not be read (public.store_settings."intakeRoute").',
    }
  const from = i.from as IntakeRouteValue
  const to = i.to as IntakeRouteValue
  if (from === to && !i.recordOnly) return { ok: false, reason: `The route is already ${to}.` }
  // 'ops' is the S21 cutover: the website stops copying the visitor and Ops acknowledges.
  if (to === 'ops' && from === 'admin')
    return { ok: false, reason: 'Go through both (the dark run) before ops.' }
  return {
    ok: true,
    from,
    to,
    flip: !i.recordOnly,
    note: `Intake route changed ${i.recordOnly ? `(recorded) ` : ''}${from} → ${to} · ${reason.slice(0, 300)}`,
  }
}
