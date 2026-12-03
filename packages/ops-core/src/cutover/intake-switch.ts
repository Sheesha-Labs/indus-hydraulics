// Switching website intake to Operations (S21-T04, ADR-23, C25). Pure: the server reads the facts, this decides.

export type IntakeSwitchFacts = {
  /** The website's route now. */
  route: 'admin' | 'both' | 'ops'
  /** Outbox rows not consumed and older than two minutes. */
  staleUnconsumed: number
  /** Whether Settings › Intake has been green for the last 24 hours (no "not reaching" alert in that time). */
  healthyFor24h: boolean
  /** Visitor templates and intake settings still awaiting the Owner's sign-off, by label. */
  awaitingSignoff: string[]
  /** The Resend sender for visitor mail is configured (key present, sender set). */
  senderReady: boolean
}

/** What stops the switch to 'ops', in words; empty when it may go ahead. */
export function intakeSwitchBlockers(f: IntakeSwitchFacts): string[] {
  const out: string[] = []
  if (f.route === 'ops') out.push('Website intake already goes to Operations.')
  if (f.route === 'admin') out.push('Run the dark run (route both) before switching to Operations.')
  if (f.staleUnconsumed > 0)
    out.push(
      `${f.staleUnconsumed} website submission${f.staleUnconsumed === 1 ? ' is' : 's are'} waiting more than two minutes; let the sweep clear ${f.staleUnconsumed === 1 ? 'it' : 'them'} first.`
    )
  if (!f.healthyFor24h) out.push('Intake has not been green for the last 24 hours.')
  if (f.awaitingSignoff.length)
    out.push(
      `Waiting for the Owner’s sign-off: ${f.awaitingSignoff.slice(0, 4).join(', ')}${f.awaitingSignoff.length > 4 ? '…' : ''}.`
    )
  if (!f.senderReady) out.push('The visitor email sender (Resend) is not set up.')
  return out
}

/** The test submission's verdict (board 237 step 4, board 235). */
export type IntakeTestFacts = {
  enquiriesOrLeads: number
  acknowledgements: number
  acknowledgementHasProviderId: boolean
  alertLinked: boolean | null
  alertDuplicated: boolean
  sweepEmpty: boolean
}

export type IntakeTestCheck = { key: string; label: string; ok: boolean }

export function intakeTestChecks(f: IntakeTestFacts): IntakeTestCheck[] {
  return [
    {
      key: 'record',
      label: 'Exactly one enquiry or lead with source Website',
      ok: f.enquiriesOrLeads === 1,
    },
    {
      key: 'ack',
      label: 'Exactly one visitor acknowledgement, sent through Resend',
      ok: f.acknowledgements === 1 && f.acknowledgementHasProviderId,
    },
    {
      key: 'alert',
      label: 'The sales@ alert email linked to the same enquiry, not a second one',
      ok: f.alertLinked !== false && !f.alertDuplicated,
    },
    { key: 'sweep', label: 'Nothing left for the sweep to replay', ok: f.sweepEmpty },
  ]
}

/** Board 238 "No website submissions for 26 hours": hours on desk days (Monday to Friday, Dubai) since the last one. */
export const QUIET_INTAKE_DESK_HOURS = 26
const DUBAI_OFFSET_MS = 4 * 3_600_000

export function deskHoursBetween(from: Date, to: Date): number {
  if (to.getTime() <= from.getTime()) return 0
  let hours = 0
  // Whole hours, stepping in Dubai time (UTC+4, no daylight saving); at most two weeks are counted.
  const end = Math.min(to.getTime(), from.getTime() + 14 * 24 * 3_600_000)
  for (let t = from.getTime(); t + 3_600_000 <= end; t += 3_600_000) {
    const day = new Date(t + DUBAI_OFFSET_MS).getUTCDay()
    if (day !== 0 && day !== 6) hours += 1
  }
  return hours
}
