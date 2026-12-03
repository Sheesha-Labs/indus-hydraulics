// The final legacy delta (S21-T02, ADR-26 step 3): just before the old admin's allocators are frozen, its records
// are read once more through the S20 engine. The window starts one day before the last legacy read finished, so a
// record written while that read ran is never missed; earlier decisions carry over through the parent job. The read
// itself covers every old-admin row (the tables are small and a quotation's status changes without an updatedAt):
// what was decided before comes back decided, so the review shows only what is new.

export const LEGACY_DELTA_OVERLAP_MS = 24 * 60 * 60 * 1000

/** The delta window's start, or null when no earlier import read the old admin (then the delta is a full read). */
export function legacyDeltaSince(lastLegacyFinishedAt: Date | null): Date | null {
  return lastLegacyFinishedAt
    ? new Date(lastLegacyFinishedAt.getTime() - LEGACY_DELTA_OVERLAP_MS)
    : null
}
