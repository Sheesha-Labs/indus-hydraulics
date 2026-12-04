/**
 * S37-T02 · the load journeys are read-only. Every click goes through `safeClick`, which refuses a control whose
 * accessible name is a mutating verb, before the click and whatever the selector.
 */
export const MUTATING =
  /^(approve|send|save|delete|pay|merge|confirm|submit|archive|withdraw|undo|reject|resend|retry|upload|import|connect|disconnect|pause|resume|mark|accept|regenerate|re-encrypt|run|export)\b/i

export class MutatingControlError extends Error {}

/** Throws when a control's name starts with a verb that would change data. */
export function assertReadOnlyName(name: string): void {
  const n = name.trim()
  if (!n)
    throw new MutatingControlError('A control without a name is not clicked by the load journeys')
  if (MUTATING.test(n))
    throw new MutatingControlError(`Refusing to click "${n}": the load test is read-only`)
}
