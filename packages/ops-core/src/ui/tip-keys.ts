/**
 * Guided tips (S35-T03, board 226): five ideas that are new on the first day, each explained once beside its
 * control. Production copy is the `help_article` row `tip.<key>` (kind tip, awaiting sign-off); the text here
 * is the fallback. `**word**` marks a control's name (drawn bold); `{undo_minutes}` is the undo window. Pure.
 */
export const TIP_KEYS = [
  'proposal_card',
  'why_link',
  'undo_toast',
  'autopilot_level',
  'confidence_chip',
] as const

export type TipKey = (typeof TIP_KEYS)[number]

export const TIP_FALLBACK: Readonly<Record<TipKey, string>> = {
  proposal_card: 'This is a proposal. **Approve** sends it; **Edit** lets you change it first.',
  why_link: '**Why?** shows where the Assistant got this: the emails, quotes and pages it used.',
  undo_toast:
    '**Undo** works for {undo_minutes} minutes. After that, the Assistant can send a correction instead.',
  autopilot_level:
    'This is how much the Assistant may do on its own. Change it any time in **Autopilot**.',
  confidence_chip:
    '**Sure** means every value was found in the supplier’s document. **Unsure** asks you to check.',
}

export const tipSlug = (key: TipKey): string => `tip.${key}`

export const isTipKey = (v: string): v is TipKey => (TIP_KEYS as readonly string[]).includes(v)

/** One tip's text: the Owner's row when present, its variables filled. */
export function tipText(
  key: TipKey,
  row: { body: string } | null | undefined,
  vars: Readonly<Record<string, string | number>>
): string {
  return (row?.body ?? TIP_FALLBACK[key]).replace(/\{(\w+)\}/g, (m, k: string) =>
    vars[k] !== undefined ? String(vars[k]) : m
  )
}

/** Split `**bold**` markers into runs for rendering (no HTML in copy). */
export function tipRuns(text: string): Array<{ text: string; bold: boolean }> {
  const out: Array<{ text: string; bold: boolean }> = []
  text.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
    if (!part) return
    const bold = part.startsWith('**') && part.endsWith('**')
    out.push({ text: bold ? part.slice(2, -2) : part, bold })
  })
  return out
}
