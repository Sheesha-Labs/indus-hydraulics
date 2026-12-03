import { z } from 'zod'

/**
 * What the history import skips (S20-T02a, board 116 "Skip"). Sender rules skip newsletters, banks and the like:
 * those threads are counted ("Skipped: newsletters and banks"). The never-import list is stronger: matched on
 * message headers before any full fetch, those threads are never read in full, never stored, never counted by
 * address and never shown in review (family and personal threads). Pure.
 */
const domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Use a domain such as example.com.')

export const senderRuleSchema = z.strictObject({
  kind: z.enum(['domain', 'address', 'label', 'listId']),
  value: z.string().trim().min(1).max(200),
})
export type SenderRule = z.infer<typeof senderRuleSchema>

export const importExclusionsSchema = z.strictObject({
  senderRules: z.array(senderRuleSchema).max(500).default([]),
  /** Addresses whose threads are never imported (owner only). */
  neverImport: z
    .array(z.email().transform((v) => v.toLowerCase()))
    .max(500)
    .default([]),
  neverImportDomains: z.array(domain).max(200).default([]),
})
export type ImportExclusions = z.infer<typeof importExclusionsSchema>

export interface MessageHeaders {
  from: string | null
  to?: readonly string[]
  cc?: readonly string[]
  labelIds?: readonly string[]
  /** The List-Id header without angle brackets. */
  listId?: string | null
}

export type ExclusionVerdict =
  | { excluded: false }
  | { excluded: true; why: 'never_import' }
  | { excluded: true; why: 'sender'; rule: SenderRule['kind'] }

/** The bare lower-case address in "Name <a@b.example>". */
export function bareAddress(v: string | null | undefined): string | null {
  if (!v) return null
  const m = /<([^>]+)>/.exec(v)
  const a = (m ? m[1]! : v).trim().toLowerCase()
  return a.includes('@') ? a : null
}

const domainOf = (address: string) => address.split('@')[1] ?? ''

export function isExcluded(h: MessageHeaders, x: ImportExclusions): ExclusionVerdict {
  const people = [h.from, ...(h.to ?? []), ...(h.cc ?? [])]
    .map(bareAddress)
    .filter((a): a is string => !!a)
  const never = new Set(x.neverImport)
  const neverDomains = new Set(x.neverImportDomains)
  if (people.some((p) => never.has(p) || neverDomains.has(domainOf(p))))
    return { excluded: true, why: 'never_import' }
  const from = bareAddress(h.from)
  for (const r of x.senderRules) {
    const v = r.value.trim().toLowerCase()
    if (r.kind === 'address' && from === v) return { excluded: true, why: 'sender', rule: r.kind }
    if (r.kind === 'domain' && from && (domainOf(from) === v || domainOf(from).endsWith(`.${v}`)))
      return { excluded: true, why: 'sender', rule: r.kind }
    if (r.kind === 'label' && h.labelIds?.some((l) => l.toLowerCase() === v))
      return { excluded: true, why: 'sender', rule: r.kind }
    if (r.kind === 'listId' && h.listId && h.listId.replace(/[<>]/g, '').toLowerCase().includes(v))
      return { excluded: true, why: 'sender', rule: r.kind }
  }
  return { excluded: false }
}

/** "Senders and labels" summary for board 116: "Newsletters, banks · 14 rules". */
export function exclusionSummary(x: ImportExclusions): { rules: number; neverImport: number } {
  return {
    rules: x.senderRules.length,
    neverImport: x.neverImport.length + x.neverImportDomains.length,
  }
}
