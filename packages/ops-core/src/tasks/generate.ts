/**
 * Generated tasks (S30-T05): one task per source, found again by its key, so a job that runs twice never makes a
 * second one. Each kind obeys its `tasks.auto` setting.
 */
export type GeneratedKind =
  'chase' | 'callback' | 'payment_follow_up' | 'register_portal' | 'bid_bond'

export type TasksAuto = { supplierChase: boolean; callback: boolean; paymentFollowUp: boolean }

export const sourceKeys = {
  /** A supplier chased by phone after the last email chaser. */
  chase: (recipientId: string, n: number | 'call') => `chase:${recipientId}:${n}`,
  callback: (callbackId: string) => `callback:${callbackId}`,
  /** The call to the client after the last payment reminder step. */
  paymentFollowUp: (invoiceId: string, step: string) => `payfollow:${invoiceId}:${step}`,
  registerPortal: (recipientId: string) => `portal:${recipientId}`,
  bidBond: (tenderId: string) => `bidbond:${tenderId}`,
} as const

/** Whether the setting lets this kind be created automatically (S32's kinds are always allowed). */
export function autoAllowed(kind: GeneratedKind, auto: TasksAuto): boolean {
  if (kind === 'chase') return auto.supplierChase
  if (kind === 'callback') return auto.callback
  if (kind === 'payment_follow_up') return auto.paymentFollowUp
  return true
}

/** The kind a source key belongs to, read back from the key. */
export function kindOfSourceKey(key: string): GeneratedKind | null {
  const head = key.split(':')[0]
  return head === 'chase'
    ? 'chase'
    : head === 'callback'
      ? 'callback'
      : head === 'payfollow'
        ? 'payment_follow_up'
        : head === 'portal'
          ? 'register_portal'
          : head === 'bidbond'
            ? 'bid_bond'
            : null
}
