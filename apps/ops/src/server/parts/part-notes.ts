import 'server-only'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'

/**
 * Board 163 · a part's notes and its own fields (S29-T02). A note is one line "YYYY-MM-DD · Name: text" appended to
 * part.notes; an edit of the description or brand carries the updatedAt it was read at and is refused when the part
 * changed meanwhile. Every write is tracked on the part.
 */
type By = { id: string; name: string }

export async function addPartNote(by: By, i: { partId: string; text: string }): Promise<void> {
  const text = i.text.trim().replace(/\s+/g, ' ')
  if (text.length < 2) throw new SafeError('Write the note first.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const p = await tx.part.findUnique({ where: { id: i.partId }, select: { notes: true } })
    if (!p) throw new SafeError('That part was not found.')
    const line = `${new Date().toISOString().slice(0, 10)} · ${by.name}: ${text}`
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'part',
        subjectId: i.partId,
        changes: [{ field: 'notes', before: null, after: line, kind: 'other' }],
      },
      (t) =>
        t.part.update({
          where: { id: i.partId },
          data: { notes: [line, ...(p.notes ?? '').split('\n').filter(Boolean)].join('\n') },
        })
    )
  }, TX_OPTIONS)
}

export async function updatePart(
  by: By,
  i: { partId: string; description: string | null; brand: string; updatedAt: string }
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const p = await tx.part.findUnique({
      where: { id: i.partId },
      select: { description: true, brand: true, updatedAt: true },
    })
    if (!p) throw new SafeError('That part was not found.')
    if (p.updatedAt.toISOString() !== i.updatedAt)
      throw new SafeError('Someone changed this part a moment ago. Open it again.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'part',
        subjectId: i.partId,
        changes: [
          { field: 'description', before: p.description, after: i.description, kind: 'other' },
          { field: 'brand', before: p.brand, after: i.brand.trim(), kind: 'other' },
        ],
      },
      (t) =>
        t.part.update({
          where: { id: i.partId },
          data: { description: i.description?.trim() || null, brand: i.brand.trim() },
        })
    )
  }, TX_OPTIONS)
}
