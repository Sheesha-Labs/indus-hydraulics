import type { SystemPart } from '@indus/ops-ai'

/**
 * The AI circuit breaker's probe (S36-T01): the smallest call that proves the provider answers. Byte-stable.
 */
export const PROMPT_VERSION = 'health_probe@1'

export const SYSTEM_PARTS: readonly SystemPart[] = [
  { id: 'health-probe', text: 'Reply with {"ok": true}. Nothing else.' },
]
