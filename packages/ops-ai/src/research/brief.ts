import { buildItemSignature, scanQuery, type Finding, type IdentityTerm } from '@indus/ops-core'

/**
 * The research brief for one trade group (S13-T01, board 123 "Brief"): the parts, their specification, quantity,
 * the equivalents decision and the "do not offer" list, and where Indus wants them delivered (Dubai, UAE — never
 * the client's site). Built only from supplier-safe line data and checked against the client deny list before the
 * first model call: a hit means the run never starts.
 */
export interface BriefLine {
  lineNo: number
  partNumber?: string | null
  description: string
  qty: string
  uom: string
  /** A maker the client named ("Telemecanique"), when it is part of the spec. */
  make?: string | null
}

export type EquivalentsPolicy = 'unknown' | 'exact_only' | 'equivalents_allowed'

export interface BriefInput {
  groupName: string
  lines: readonly BriefLine[]
  policy: EquivalentsPolicy
  doNotOffer: readonly string[]
  /** The client deny list (identity terms of the enquiry's client); the brief must not hit any. */
  deny: readonly IdentityTerm[]
}

export interface Brief {
  text: string
  /** Item signature of the group's lines: the research cache key (with the region). */
  signature: string
}

export class BriefNotSafeError extends Error {
  constructor(readonly findings: readonly Finding[]) {
    super(
      `The research brief names the client (${findings.length} finding${findings.length === 1 ? '' : 's'})`
    )
    this.name = 'BriefNotSafeError'
  }
}

const POLICY_TEXT: Readonly<Record<EquivalentsPolicy, string>> = {
  unknown:
    'Equivalents: not decided. Look for the exact part first; note close equivalents separately.',
  exact_only: 'Equivalents: exact part only. Do not suggest alternatives.',
  equivalents_allowed: 'Equivalents: allowed, as alternatives to the named part.',
}

export const DELIVER_TO = 'Dubai, UAE'

export function buildBrief(i: BriefInput): Brief {
  const lines = i.lines.map((l) => {
    const part = [l.make, l.partNumber].filter(Boolean).join(' ')
    return `- ${part ? `${part} · ` : ''}${l.description.trim()} · ${l.qty} ${l.uom}`
  })
  const text = [
    `Trade group: ${i.groupName}`,
    'Parts:',
    ...lines,
    POLICY_TEXT[i.policy],
    ...(i.doNotOffer.length ? [`Do not offer: ${i.doNotOffer.join(', ')}`] : []),
    `Deliver to: ${DELIVER_TO}`,
  ].join('\n')

  const findings = scanQuery(text, i.deny)
  if (findings.length) throw new BriefNotSafeError(findings)

  return { text, signature: groupSignature(i.lines) }
}

/** The group's signature: its lines' item signatures, sorted and joined, so line order does not matter. */
export function groupSignature(lines: readonly BriefLine[]): string {
  const parts = lines
    .map(
      (l) =>
        buildItemSignature([l.make, l.partNumber, l.description].filter(Boolean).join(' '))
          .signatureHash
    )
    .sort()
  return [...new Set(parts)].join('+')
}
