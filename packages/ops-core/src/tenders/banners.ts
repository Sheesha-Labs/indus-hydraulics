/**
 * The one banner a tender section shows (S32-T06, board 177; C23: most severe first, "+n more"). Pure: the
 * caller passes what holds now.
 */
export interface TenderBannerFacts {
  /** Items still missing when the closing day alert window is open (labels). */
  closingMissing: readonly string[]
  hoursToClose: number | null
  clarification: { replyBy: string | null } | null
  /** The last addendum applied within 48 h, as its sentence. */
  addendum: string | null
  portalRegistrationRequired: boolean
  bidBondOutstanding: boolean
}

export interface TenderBanner {
  tone: 'bad' | 'warn' | 'info'
  title: string
  text: string
  more: number
}

export function tenderBanner(f: TenderBannerFacts): TenderBanner | null {
  const all: Array<Omit<TenderBanner, 'more'>> = []
  if (f.closingMissing.length)
    all.push({
      tone: 'bad',
      title: `${f.closingMissing[0]} still missing.`,
      text: `Closes in ${Math.max(0, Math.floor(f.hoursToClose ?? 0))} h${f.closingMissing.length > 1 ? `; ${f.closingMissing.length - 1} more item${f.closingMissing.length === 2 ? '' : 's'} missing` : ''}. Upload it on the Bid pack before closing.`,
    })
  if (f.clarification)
    all.push({
      tone: 'warn',
      title: 'The buyer asked for a clarification.',
      text: f.clarification.replyBy
        ? `Reply by ${f.clarification.replyBy}.`
        : 'Reply on the TQs tab.',
    })
  if (f.addendum) all.push({ tone: 'info', title: 'Addendum applied.', text: f.addendum })
  if (f.portalRegistrationRequired)
    all.push({
      tone: 'warn',
      title: 'Portal registration required.',
      text: 'Indus must be registered as a vendor on the buyer’s portal before submission; the task is with the Owner.',
    })
  if (f.bidBondOutstanding)
    all.push({
      tone: 'warn',
      title: 'Bid bond outstanding.',
      text: 'The Assistant doesn’t arrange it; the task tracks the bank’s reference.',
    })
  const first = all[0]
  return first ? { ...first, more: all.length - 1 } : null
}
