import { describe, expect, it } from 'vitest'
import { buildAnswerFollowUp } from './answer-share.fixture'
import { buildAnswerBlock, recipientsForLine, type ShareRecipient } from './answer-share'

const R: ShareRecipient[] = [
  { recipientId: 'kes', status: 'quoted', removed: false, lineIds: ['l1', 'l2'] },
  { recipientId: 'rot', status: 'replied_question', removed: false, lineIds: ['l1'] },
  { recipientId: 'off', status: 'withdrawn', removed: false, lineIds: ['l1'] },
  { recipientId: 'reg', status: 'regretted', removed: false, lineIds: ['l1'] },
  { recipientId: 'gone', status: 'sent', removed: true, lineIds: ['l1'] },
  { recipientId: 'other', status: 'sent', removed: false, lineIds: ['l9'] },
]

describe('answer share · board 64', () => {
  it('everyone active on the line, or only those who asked', () => {
    expect(recipientsForLine(R, 'l1', true, ['rot'])).toEqual(['kes', 'rot'])
    expect(recipientsForLine(R, 'l1', false, ['rot'])).toEqual(['rot'])
    expect(recipientsForLine(R, 'l9', true, [])).toEqual(['other'])
  })

  it('one canonical block, by the supplier’s line position, quotes stripped', () => {
    expect(
      buildAnswerBlock([
        { position: 2, description: 'Pressure transmitter', answerText: 'HART 7.' },
        {
          position: 1,
          description: 'Gate valve 6 in CL300',
          answerText: '“NACE MR0175 required, sour service. B7M bolting.”',
        },
      ])
    ).toBe(
      'Line 1 (Gate valve 6 in CL300): NACE MR0175 required, sour service. B7M bolting.\nLine 2 (Pressure transmitter): HART 7.'
    )
  })

  it('every supplier’s message carries the identical block bytes', () => {
    const block = buildAnswerBlock([
      { position: 1, description: 'Gate valve', answerText: 'B7M bolting.' },
    ])
    const a = buildAnswerFollowUp('Dear Ms Ferri,', block)
    const b = buildAnswerFollowUp('Dear Mr Kessler,', block)
    const cut = (s: string) => s.slice(s.indexOf('Line 1'), s.indexOf('Line 1') + block.length)
    expect(cut(a.bodyText)).toBe(block)
    expect(cut(b.bodyText)).toBe(block)
    expect(cut(a.bodyText)).toBe(cut(b.bodyText))
  })
})
