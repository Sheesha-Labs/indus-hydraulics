import 'server-only'

/**
 * When a call-back is due (S19-T03 placeholder; S19-T04 replaces it with the working-hours promise from
 * ops-core calendar/promise.ts). Here: the promise in plain minutes from receipt.
 */
export async function callbackDueAt(
  receivedAt: Date,
  promiseMinutes: number
): Promise<{ dueAt: Date; afterHours: boolean }> {
  return { dueAt: new Date(receivedAt.getTime() + promiseMinutes * 60_000), afterHours: false }
}
