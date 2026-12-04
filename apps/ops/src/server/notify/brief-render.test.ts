import { buildBriefModel } from '@indus/ops-core'
import { describe, expect, it } from 'vitest'
import { renderBrief } from './brief-render'

/** The brief's email (S30-T04): headings and footer from the template, counts-only subject, absolute links. */
const template = {
  subjectTemplate: '{weekday} brief · {needs_phrase}',
  bodyTemplate:
    'needs_you: Needs you\ncame_in: Came in\ndone_for_you: Done for you\nlate: Late or at risk\nempty: Nothing here.\nopen_all: Open Today\nfooter: Sent {brief_time} working days · Change in Settings → Notifications',
}
const link = (p: string) => `https://ops.example.test${p}`

describe('brief email', () => {
  const model = buildBriefModel({
    needsTotal: 2,
    cards: [
      { id: 'c1', ref: 'ENQ-2026-0001', family: 'Quotations' },
      { id: 'c2', ref: 'ENQ-2026-0002', family: 'Supplier RFQs' },
    ],
    cameIn: [{ key: 'enquiry.created', title: '3 enquiries created' }],
    done: [],
    late: [],
  })
  const out = renderBrief({ model, template, weekday: 'Thursday', briefTime: '07:30', link })

  it('fills the subject with counts only and the copy from the template', () => {
    expect(out.subject).toBe('Thursday brief · 2 things need you')
    expect(out.html).toContain('Needs you · 2')
    expect(out.html).toContain('Sent 07:30 working days · Change in Settings → Notifications')
    expect(out.text).toContain(
      '- Quotations · ENQ-2026-0001: https://ops.example.test/review?card=c1'
    )
    expect(out.text).toContain('Done for you\nNothing here.')
  })

  it('links only to the console, without tokens or tracking', () => {
    const hrefs = [...out.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!)
    expect(hrefs.length).toBeGreaterThan(0)
    for (const h of hrefs) {
      expect(h.startsWith('https://ops.example.test/')).toBe(true)
      expect(h).not.toMatch(/token|utm_|sid=/i)
    }
  })

  it('works as plain HTML: one table, no images, no colours of its own', () => {
    expect(out.html).not.toMatch(/<img|color:|background/i)
    expect(out.html.match(/<table/g)).toHaveLength(1)
  })
})
