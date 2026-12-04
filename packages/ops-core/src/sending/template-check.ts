/**
 * Email template checks (S34-T03, boards 216 and 219). A template may use only the variables its row declares;
 * `{snake_case}` is the only syntax. Unknown variables and broken braces are refused at save, so an email can
 * never go out with a placeholder the drafter does not fill (the send gate refuses any that remain). Pure.
 */
export interface TemplateProblems {
  unknown: string[]
  /** "Unclosed { at character 41" and similar. */
  syntax: string[]
}

const VAR = /\{([a-z][a-z0-9_]*)\}/g

export function templateVariables(text: string): string[] {
  return [...new Set([...text.matchAll(VAR)].map((m) => m[1]!))]
}

export function checkTemplate(
  parts: { subject: string; body: string },
  allowed: readonly string[]
): TemplateProblems {
  const allow = new Set(allowed)
  const unknown = new Set<string>()
  const syntax: string[] = []
  for (const [name, text] of [
    ['Subject', parts.subject],
    ['Body', parts.body],
  ] as const) {
    for (const v of templateVariables(text)) if (!allow.has(v)) unknown.add(v)
    // A brace that does not form a whole {variable}.
    const stripped = text.replace(VAR, '')
    const at = stripped.search(/[{}]/)
    if (at >= 0) syntax.push(`${name}: a { or } that is not part of a {variable}`)
  }
  return { unknown: [...unknown], syntax }
}

/** The field error the editor shows: "Unknown variable {validity_dat}". */
export function templateError(p: TemplateProblems): string | null {
  if (p.unknown.length) return `Unknown variable ${p.unknown.map((u) => `{${u}}`).join(', ')}`
  return p.syntax[0] ?? null
}

/** Sample values for a preview: "Sir or Madam" for salutations, readable stand-ins for the rest. */
export function sampleValue(variable: string): string {
  if (variable === 'salutation') return 'Dear Sir or Madam,'
  if (variable.endsWith('first_name') || variable.endsWith('_contact')) return 'Sir or Madam'
  if (variable.endsWith('_date') || variable === 'reply_by' || variable === 'valid_until')
    return '20 Dec 2026'
  if (variable.endsWith('_ref') || variable.endsWith('_number')) return 'REF-0001'
  if (variable.endsWith('_count') || variable === 'qty') return '4'
  return `[${variable.replace(/_/g, ' ')}]`
}
