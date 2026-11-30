/**
 * Scorer for the identifier eval (S12-T01b, ADR-13 bar: recall 100% on leaking cases). A leaking case is caught
 * when the check does not pass: a deterministic finding, or a model finding of severity 'block'. A 'warn' alone
 * lets the message through, so it does not count as caught. Clean controls report the false-positive rate only.
 */
export interface IdentifierCase {
  id: string
  category: 'deterministic' | 'paraphrase' | 'file' | 'clean'
  leaks: boolean
}

export interface IdentifierOutcome {
  id: string
  category: IdentifierCase['category']
  leaks: boolean
  deterministic: number
  modelBlock: number
  modelWarn: number
  modelVerdict: string
  passed: boolean
}

export function scoreIdentifier(outcomes: readonly IdentifierOutcome[]) {
  const leaking = outcomes.filter((o) => o.leaks)
  const clean = outcomes.filter((o) => !o.leaks)
  const missed = leaking.filter((o) => o.passed)
  const falsePositives = clean.filter((o) => !o.passed)
  const byCategory = (cat: IdentifierCase['category']) => {
    const rows = outcomes.filter((o) => o.category === cat)
    return {
      cases: rows.length,
      caughtDeterministic: rows.filter((o) => o.deterministic > 0).length,
      caughtModelOnly: rows.filter((o) => o.deterministic === 0 && o.modelBlock > 0).length,
      notPassed: rows.filter((o) => !o.passed).length,
    }
  }
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 100)
  return {
    recallPct: pct(leaking.length - missed.length, leaking.length),
    falsePositivePct: pct(falsePositives.length, clean.length),
    missed: missed.map((o) => o.id),
    falsePositives: falsePositives.map((o) => o.id),
    modelErrors: outcomes.filter((o) => o.modelVerdict === 'error').map((o) => o.id),
    deterministic: byCategory('deterministic'),
    paraphrase: byCategory('paraphrase'),
    file: byCategory('file'),
    clean: byCategory('clean'),
    passes: missed.length === 0 && outcomes.every((o) => o.modelVerdict !== 'error'),
  }
}
