import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard (S27-T04, CLAUDE.md §13.3 no-payment-without-person): only server/money/payments.ts may write a supplier
 * payment's status, approvedById, releasedById or bankReference; the Assistant and the jobs never import the
 * approve or mark-paid functions. Scans apps/ops/src (not tests).
 */
const SRC = join(import.meta.dir, '..', '..')
const WRITER = 'server/money/payments.ts'
const FIELDS = ['status', 'approvedById', 'releasedById', 'bankReference']

function callText(src: string, open: number): string {
  let depth = 0
  let i = open
  for (; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')' && --depth === 0) break
  }
  return src.slice(open, i + 1)
}

function paymentWrites(src: string): string[] {
  const hits: string[] = []
  const re = /\.\s*supplierPayment\s*\.\s*(update|updateMany|upsert|create|createMany)\s*\(/g
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const text = callText(src, m.index + m[0].length - 1)
    const at = text.search(/\b(data|update|create)\s*:/)
    const body = at === -1 ? '' : text.slice(at)
    for (const f of FIELDS)
      if (
        new RegExp(`[{,]\\s*${f}\\s*[:,}]`).test(body) &&
        !(m[1]!.startsWith('create') && f === 'status')
      )
        hits.push(
          `line ${src.slice(0, m.index).split('\n').length}: supplierPayment.${m[1]} sets ${f}`
        )
  }
  if (
    /UPDATE\s+ops\.supplier_payment\b[\s\S]*?"?(status|approvedById|releasedById|bankReference)"?\s*=/i.test(
      src
    )
  )
    hits.push('SQL UPDATE ops.supplier_payment')
  return hits
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === 'node_modules' ? [] : files(p)
    return /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : []
  })
}

describe('no supplier payment without a person', () => {
  const all = files(SRC).map((p) => relative(SRC, p))
  it('the scanner sees a direct write', () => {
    expect(
      paymentWrites(`tx.supplierPayment.update({ where: { id }, data: { status: 'paid' } })`)
    ).toHaveLength(1)
    expect(
      paymentWrites(`tx.supplierPayment.update({ where: { status: 'x' }, data: { checks } })`)
    ).toEqual([])
  })
  it.each(all.filter((f) => f !== WRITER))(
    '%s writes no payment status, approver, releaser or reference',
    (f) => {
      expect(paymentWrites(readFileSync(join(SRC, f), 'utf8'))).toEqual([])
    }
  )
  it.each(all.filter((f) => f.startsWith('server/assistant/') || f.startsWith('inngest/')))(
    '%s never imports approve or mark paid',
    (f) => {
      expect(readFileSync(join(SRC, f), 'utf8')).not.toMatch(
        /\b(approveSupplierPayment|markSupplierPaymentPaid|confirmZohoMatch)\b/
      )
    }
  )
})
