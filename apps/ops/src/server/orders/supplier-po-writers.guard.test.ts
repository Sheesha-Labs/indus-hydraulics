import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard (S24-T06): `server/orders/supplier-pos.ts` is the only writer of `supplier_po.status`; every other file
 * moves a PO through changeSupplierPoStatus, so the machine (owner-only approval, hold until advance) is asked.
 * Scans apps/ops/src (not tests) for a Prisma update, updateMany or upsert on supplierPo that sets `status`, and
 * raw SQL `UPDATE ops.supplier_po SET … "status" =`.
 */
const SRC = join(import.meta.dir, '..', '..')
const ALLOWED = new Set(['server/orders/supplier-pos.ts'])

function callText(src: string, open: number): string {
  let depth = 0
  let i = open
  for (; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')' && --depth === 0) break
  }
  return src.slice(open, i + 1)
}

function poStatusWrites(src: string): string[] {
  const hits: string[] = []
  const re = /\.\s*supplierPo\s*\.\s*(update|updateMany|upsert)\s*\(/g
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const text = callText(src, m.index + m[0].length - 1)
    const at = text.search(/\b(data|update)\s*:/)
    if (at !== -1 && /[{,]\s*status\s*[:,}]/.test(text.slice(at)))
      hits.push(`line ${src.slice(0, m.index).split('\n').length}: supplierPo.${m[1]} sets status`)
  }
  const sql = /UPDATE\s+ops\.supplier_po\b([\s\S]*?)(;|`)/gi
  for (let m = sql.exec(src); m; m = sql.exec(src))
    if (/"?status"?\s*=/.test(m[1]!))
      hits.push(
        `line ${src.slice(0, m.index).split('\n').length}: SQL UPDATE ops.supplier_po sets status`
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

describe('supplier PO status is written only by supplier-pos.ts', () => {
  it('the scanner sees direct writes and ignores other fields', () => {
    expect(
      poStatusWrites(`tx.supplierPo.update({ where: { id }, data: { status: 'sent' } })`)
    ).toHaveLength(1)
    expect(
      poStatusWrites(`t.supplierPo.updateMany({ where: { status: 'draft' }, data: { total } })`)
    ).toEqual([])
    expect(poStatusWrites('`UPDATE ops.supplier_po SET "status" = $1`')).toHaveLength(1)
  })

  const all = files(SRC).map((p) => relative(SRC, p))
  it.each(all.filter((f) => !ALLOWED.has(f)))('%s does not write a PO status', (f) => {
    expect(poStatusWrites(readFileSync(join(SRC, f), 'utf8'))).toEqual([])
  })

  it('supplier-pos.ts is still the writer', () => {
    expect(
      poStatusWrites(readFileSync(join(SRC, 'server/orders/supplier-pos.ts'), 'utf8'))
    ).toHaveLength(1)
  })
})
