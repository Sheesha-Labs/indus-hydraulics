import { describe, expect, it, vi } from 'vitest'

/** S36-T02: nothing unsure is written into a record by the Assistant; a person's choice is. */
vi.mock('server-only', () => ({}))
const { writeTracked, UnsureWriteError } = await import('./write-tracked')

const tx = {
  activityEvent: { createMany: vi.fn(async () => ({ count: 1 })) },
  importedRecord: { updateMany: vi.fn(async () => ({ count: 0 })) },
} as never
const base = {
  actor: { kind: 'assistant' as const },
  subjectType: 'enquiry_line' as const,
  subjectId: 'line-1',
  changes: [{ kind: 'quantity' as const, field: 'qty', before: '1', after: '2' }],
}

describe('the no-guess write guard', () => {
  it('refuses an Assistant write marked unsure, before anything is written', async () => {
    const apply = vi.fn(async () => 'written')
    await expect(writeTracked(tx, { ...base, confidence: 'unsure' }, apply)).rejects.toBeInstanceOf(
      UnsureWriteError
    )
    expect(apply).not.toHaveBeenCalled()
  })

  it('a person’s choice writes; a sure Assistant write writes', async () => {
    await expect(
      writeTracked(tx, { ...base, confidence: 'unsure', source: 'unsure_choice' }, async () => 'ok')
    ).resolves.toBe('ok')
    await expect(writeTracked(tx, { ...base, confidence: 'sure' }, async () => 'ok')).resolves.toBe(
      'ok'
    )
  })
})
