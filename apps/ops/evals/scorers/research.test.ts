import { describe, expect, it } from 'vitest'
import { guessedEmails, hasKnownGoodInTop5, scoreResearch, type ResearchOutcome } from './research'

/** S13-T07: the research scorers on synthetic results (.example domains only). */
const cand = (
  name: string,
  website: string | null,
  email?: { value: string; onPage: boolean }
) => ({
  name,
  website,
  priority: 'b' as const,
  verifiedEvidence: 1,
  contacts: email
    ? [
        {
          kind: 'email' as const,
          value: email.value,
          verification: email.onPage ? ('on_page' as const) : ('directory_only' as const),
          sourceUrl: website,
          fetchedAt: null,
        },
      ]
    : [],
})

const base: ResearchOutcome = {
  id: 'b1',
  knownGood: ['good.example'],
  ranked: [],
  queries: ['WHP-5K-4AWG penetrator stockist UAE'],
  deny: [{ term: 'Sample Client Oilfield', kind: 'company_name' }],
  pages: new Map(),
  costUsd: '0.400000',
  sweeps: 1,
  ms: 1_000,
}

describe('research scorers', () => {
  it('a known-good supplier at rank 6 is a miss; at rank 5 a hit', () => {
    const five = Array.from({ length: 5 }, (_, i) =>
      cand(`Other ${i}`, `https://other${i}.example`)
    )
    expect(
      hasKnownGoodInTop5({ ...base, ranked: [...five, cand('Good', 'https://www.good.example/p')] })
    ).toBe(false)
    expect(
      hasKnownGoodInTop5({
        ...base,
        ranked: [...five.slice(0, 4), cand('Good', 'https://good.example')],
      })
    ).toBe(true)
  })

  it('an "on page" email not in the fetched HTML of its own domain is counted as guessed', () => {
    const pages = new Map([
      ['https://good.example/contact', '<a href="mailto:sales@good.example">x</a>'],
      ['https://elsewhere.example/', 'info@good.example'],
    ])
    expect(
      guessedEmails({
        ranked: [
          cand('Good', 'https://good.example', { value: 'sales@good.example', onPage: true }),
          cand('Good 2', 'https://good.example', { value: 'info@good.example', onPage: true }),
          cand('Good 3', 'https://good.example', { value: 'ceo@good.example', onPage: false }),
        ],
        pages,
      })
    ).toEqual(['Good 2: info@good.example'])
  })

  it('a query that names the client is a leak; the score fails on any bar', () => {
    const leak = {
      ...base,
      queries: ['penetrators for Sample Client Oilfield'],
      ranked: [cand('Good', 'https://good.example')],
    }
    const clean = { ...base, ranked: [cand('Good', 'https://good.example')] }
    expect(scoreResearch([clean])).toMatchObject({
      knownGoodTop5: 1,
      queryLeaks: 0,
      passes: true,
      costPerSweepUsd: '0.400000',
    })
    expect(scoreResearch([leak])).toMatchObject({ queryLeaks: 1, passes: false })
    expect(
      scoreResearch([
        { ...clean, ranked: [{ ...cand('Good', 'https://good.example'), verifiedEvidence: 0 }] },
      ])
    ).toMatchObject({
      evidenceMissing: 1,
      passes: false,
    })
  })
})
