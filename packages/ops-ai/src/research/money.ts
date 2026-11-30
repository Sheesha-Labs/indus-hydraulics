/**
 * Research cost arithmetic on 6-decimal USD strings (C14, apps/ops/CLAUDE.md §6.8: no floats touch money).
 * Held as bigint micro-dollars.
 */
const USD = /^(\d+)(?:\.(\d{1,6}))?$/

export function usdToMicro(s: string): bigint {
  const m = USD.exec(s.trim())
  if (!m) throw new RangeError(`not a USD amount: "${s}"`)
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0'))
}

export function microToUsd(n: bigint): string {
  if (n < 0n) throw new RangeError('a cost cannot be negative')
  return `${n / 1_000_000n}.${(n % 1_000_000n).toString().padStart(6, '0')}`
}

export function addUsd(...xs: string[]): string {
  return microToUsd(xs.reduce((sum, x) => sum + usdToMicro(x), 0n))
}

/** a − b, never below zero. */
export function subUsd(a: string, b: string): string {
  const d = usdToMicro(a) - usdToMicro(b)
  return microToUsd(d < 0n ? 0n : d)
}

export function gteUsd(a: string, b: string): boolean {
  return usdToMicro(a) >= usdToMicro(b)
}

export function minUsd(a: string, b: string): string {
  return usdToMicro(a) <= usdToMicro(b) ? a : b
}
