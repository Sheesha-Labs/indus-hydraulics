/**
 * Coverage of an enquiry by its quotations (S23-T03, board 170): "11 of 12 quoted · 1 to follow". A line counts as
 * quoted when a sent quotation (main, revision or supplementary) priced it; to follow when it is printed "Price to
 * follow" and still waits; not quoted when it was regretted or left out. Cancelled lines do not count. Pure.
 */
export type LineCoverageStatus = 'quoted' | 'to_follow' | 'not_quoted'

export interface LineCoverage {
  total: number
  quoted: number
  toFollow: number
  notQuoted: number
  toFollowLineNos: number[]
  sentence: string
}

export function lineCoverage(
  lines: ReadonlyArray<{ lineNo: number; status: LineCoverageStatus }>
): LineCoverage {
  const quoted = lines.filter((l) => l.status === 'quoted').length
  const follow = lines.filter((l) => l.status === 'to_follow')
  const notQuoted = lines.filter((l) => l.status === 'not_quoted').length
  const parts = [
    `${quoted} of ${lines.length} quoted`,
    follow.length ? `${follow.length} to follow` : null,
    notQuoted ? `${notQuoted} not quoted` : null,
  ].filter(Boolean)
  return {
    total: lines.length,
    quoted,
    toFollow: follow.length,
    notQuoted,
    toFollowLineNos: follow.map((l) => l.lineNo).sort((a, b) => a - b),
    sentence: parts.join(' · '),
  }
}

/** Suggested way to send a priced to-follow line: the client's preference, else supplementary (P13 default). */
export function suggestedFollowUpKind(
  preference: 'supplementary' | 'revision' | 'ask_each_time'
): 'supplementary' | 'revision' | null {
  return preference === 'ask_each_time' ? null : preference
}
