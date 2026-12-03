import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard (S26-T05, extending S24's supplier PO guard): `order.stage` is written only by server/orders/stage.ts
 * (changeOrderStage) and `document.status` only by server/documents/status.ts (changeDocumentStatus), so the order
 * and document machines are always asked. Scans apps/ops/src (not tests) for a Prisma update, updateMany or upsert
 * that sets the field, and raw SQL UPDATEs of it.
 */
const SRC = join(import.meta.dir, '..', '..')
const WRITERS = [
  { model: 'order', table: 'order', field: 'stage', allowed: 'server/orders/stage.ts' },
  { model: 'document', table: 'document', field: 'status', allowed: 'server/documents/status.ts' },
] as const

function callText(src: string, open: number): string {
  let depth = 0
  let i = open
  for (; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')' && --depth === 0) break
  }
  return src.slice(open, i + 1)
}

function writes(src: string, w: (typeof WRITERS)[number]): string[] {
  const hits: string[] = []
  const re = new RegExp(`\\.\\s*${w.model}\\s*\\.\\s*(update|updateMany|upsert)\\s*\\(`, 'g')
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const text = callText(src, m.index + m[0].length - 1)
    const at = text.search(/\b(data|update)\s*:/)
    if (at !== -1 && new RegExp(`[{,]\\s*${w.field}\\s*[:,}]`).test(text.slice(at)))
      hits.push(
        `line ${src.slice(0, m.index).split('\n').length}: ${w.model}.${m[1]} sets ${w.field}`
      )
  }
  const sql = new RegExp(`UPDATE\\s+ops\\."?${w.table}"?\\s([\\s\\S]*?)(;|\`)`, 'gi')
  for (let m = sql.exec(src); m; m = sql.exec(src))
    if (new RegExp(`"?${w.field}"?\\s*=`).test(m[1]!))
      hits.push(
        `line ${src.slice(0, m.index).split('\n').length}: SQL UPDATE ops.${w.table} sets ${w.field}`
      )
  return hits
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === 'node_modules' ? [] : files(p)
    return /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : []
  })
}

describe('order stage and document status have one writer each', () => {
  it('the scanner sees direct writes and ignores other fields', () => {
    expect(
      writes(`tx.order.update({ where: { id }, data: { stage: 'freight' } })`, WRITERS[0])
    ).toHaveLength(1)
    expect(
      writes(`tx.order.update({ where: { stage: 'x' }, data: { latestReadyDate } })`, WRITERS[0])
    ).toEqual([])
    expect(
      writes(`t.document.updateMany({ where: { id }, data: { status: 'void' } })`, WRITERS[1])
    ).toHaveLength(1)
    expect(writes('`UPDATE ops."order" SET "stage" = $1`', WRITERS[0])).toHaveLength(1)
  })

  const all = files(SRC).map((p) => relative(SRC, p))
  for (const w of WRITERS) {
    it.each(all.filter((f) => f !== w.allowed))(`%s does not write ${w.model}.${w.field}`, (f) => {
      expect(writes(readFileSync(join(SRC, f), 'utf8'), w)).toEqual([])
    })
    it(`${w.allowed} is still the writer`, () => {
      expect(writes(readFileSync(join(SRC, w.allowed), 'utf8'), w).length).toBeGreaterThan(0)
    })
  }
})
