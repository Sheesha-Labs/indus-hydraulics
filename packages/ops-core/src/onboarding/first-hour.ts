/**
 * The first hour (S35-T01, board 224): the checklist is computed from real state, never ticked by hand. Shown to
 * the Owner on Today while anything is not done and the Owner has not closed it. Pure.
 */
export type FirstHourKey = 'mailboxes' | 'history_import' | 'first_enquiry' | 'first_rfq'
export type FirstHourStatus = 'todo' | 'in_progress' | 'done'

export interface FirstHourInput {
  /** The work mailboxes (sales@ and purchase@) and whether each is live. */
  mailboxes: ReadonlyArray<{ role: string; live: boolean }>
  importJob: { status: string; done: number; total: number; startedAt: string | null } | null
  walkthroughEnquiry: boolean
  firstRfqApproved: boolean
  dismissed: boolean
  /** Real (not walk-through) enquiries already exist: an established console never shows the first-day guide
   *  unless a walk-through is running. */
  realEnquiries: boolean
  now: Date
}

export interface FirstHourState {
  show: boolean
  items: Array<{ key: FirstHourKey; status: FirstHourStatus }>
  importPct: number | null
  etaMinutes: number | null
}

export function firstHourState(i: FirstHourInput): FirstHourState {
  const work = i.mailboxes.filter((m) => m.role === 'client' || m.role === 'supplier')
  const roles = new Set(work.filter((m) => m.live).map((m) => m.role))
  const mailboxes: FirstHourStatus =
    roles.has('client') && roles.has('supplier') ? 'done' : work.length ? 'in_progress' : 'todo'
  const j = i.importJob
  const importStatus: FirstHourStatus = !j
    ? 'todo'
    : j.status === 'finished'
      ? 'done'
      : j.status === 'running' || j.status === 'paused' || j.status === 'reviewing'
        ? 'in_progress'
        : 'todo'
  const pct = j && j.total > 0 ? Math.min(100, Math.round((j.done / j.total) * 100)) : null
  let eta: number | null = null
  if (j && j.startedAt && j.done > 0 && j.total > j.done && importStatus === 'in_progress') {
    const elapsed = (i.now.getTime() - new Date(j.startedAt).getTime()) / 60_000
    eta = Math.max(1, Math.round((elapsed / j.done) * (j.total - j.done)))
  }
  const items: FirstHourState['items'] = [
    { key: 'mailboxes', status: mailboxes },
    { key: 'history_import', status: importStatus },
    { key: 'first_enquiry', status: i.walkthroughEnquiry || i.realEnquiries ? 'done' : 'todo' },
    { key: 'first_rfq', status: i.firstRfqApproved ? 'done' : 'todo' },
  ]
  const fresh = !i.realEnquiries || i.walkthroughEnquiry
  return {
    show: fresh && !i.dismissed && items.some((x) => x.status !== 'done'),
    items,
    importPct: pct,
    etaMinutes: eta,
  }
}

/** "1 hour 40 minutes", "12 minutes". */
export function etaText(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (!h) return `${m} minute${m === 1 ? '' : 's'}`
  return `${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} minute${m === 1 ? '' : 's'}` : ''}`
}
