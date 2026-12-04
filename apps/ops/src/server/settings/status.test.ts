import { describe, expect, it } from 'vitest'
import { peopleText, statusLines, type StatusFacts } from './status'

const F: StatusFacts = {
  documents: 9,
  soonestDoc: { title: 'ISO', days: 16 },
  people: [
    { name: 'Krishan Bhatia', role: 'owner' },
    { name: 'Ayush Bhatia', role: 'helper' },
  ],
  devices: 3,
  mailboxesLive: 2,
  mailboxesTotal: 2,
  templates: 18,
  paused: false,
  spentUsd: 62,
  limitUsd: 150,
  marginPct: 18,
  floorPct: 12,
  fxSource: 'CBUAE daily',
  nextQuotation: 'INDUS/Q26942',
  intakeRoute: 'ops',
  zoho: { status: 'connected', minutesAgo: 5, errors: 1 },
  lastExportAt: '2026-10-01T08:00:00Z',
  retentionYears: 5,
}

describe('settings status lines', () => {
  it('reads as board 212 draws them', () => {
    expect(statusLines(F).map((l) => [l.title, l.text, l.mark])).toEqual([
      ['Company', 'Profile, bank, 9 documents · ISO expires in 16 days', 'warn'],
      ['People', 'Krishan (Owner), Ayush (Helper) · 3 devices', 'ok'],
      ['Mail', '2 mailboxes live · 18 templates', 'ok'],
      ['Assistant', 'Running · USD 62 of 150 this month', 'ok'],
      ['Selling', 'Margin 18%, floor 12% · FX CBUAE daily', 'ok'],
      ['Documents', 'Next quotation INDUS/Q26942', 'ok'],
      ['Intake', 'Website form live · call-back live', 'ok'],
      ['Integrations', 'Zoho: synced 5 min ago · 1 error', 'warn'],
      ['Data', 'Last export 1 Oct · retention 5 years', 'ok'],
    ])
  })
  it('caps the people line', () => {
    expect(
      peopleText(Array.from({ length: 5 }, (_, i) => ({ name: `P${i} X`, role: 'helper' })))
    ).toBe('P0 (Helper), P1 (Helper), P2 (Helper) and 2 more')
  })
})
