import { beforeEach, describe, expect, it, vi } from 'vitest'

/** S27-T01: the Zoho webhook checks its key in constant time and only enqueues one event; it never touches the DB. */
const sent: Array<{ name: string; id?: string; data: unknown }> = []
const cfg: { ZOHO_WEBHOOK_SECRET?: string } = { ZOHO_WEBHOOK_SECRET: 'k'.repeat(32) }
vi.mock('../../../../lib/env', () => ({ env: () => cfg }))
vi.mock('../../../../inngest/emit', () => ({
  emitEvent: async (e: { name: string; id?: string; data: unknown }) => {
    sent.push(e)
    return true
  },
}))
const { POST } = await import('./route')

const req = (key: string | null, body: unknown, header = false) =>
  new Request(`https://ops.example.test/api/zoho/webhook${key && !header ? `?k=${key}` : ''}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key && header ? { 'x-indus-zoho-key': key } : {}),
    },
    body: JSON.stringify(body),
  })

describe('POST /api/zoho/webhook', () => {
  beforeEach(() => {
    cfg.ZOHO_WEBHOOK_SECRET = 'k'.repeat(32)
    sent.length = 0
  })
  it('401 on a wrong or missing key, nothing sent', async () => {
    expect((await POST(req('wrong', { module: 'invoices', id: '1' }))).status).toBe(401)
    expect((await POST(req(null, { module: 'invoices', id: '1' }))).status).toBe(401)
    expect(sent).toHaveLength(0)
  })
  it('204 and one event for a known module, by query or header', async () => {
    expect((await POST(req('k'.repeat(32), { module: 'Invoices', id: 460000001 }))).status).toBe(
      204
    )
    expect(
      (await POST(req('k'.repeat(32), { module: 'customerpayments', id: '9' }, true))).status
    ).toBe(204)
    expect(sent.map((e) => [e.name, e.data])).toEqual([
      ['ops/zoho.object.changed', { module: 'invoices', id: '460000001' }],
      ['ops/zoho.object.changed', { module: 'customerpayments', id: '9' }],
    ])
  })
  it('204 without an event for a body it does not read', async () => {
    expect((await POST(req('k'.repeat(32), { module: 'journals', id: '1' }))).status).toBe(204)
    expect((await POST(req('k'.repeat(32), { module: 'invoices', id: '../x' }))).status).toBe(204)
    expect(sent).toHaveLength(0)
  })
  it('503 without the secret', async () => {
    delete cfg.ZOHO_WEBHOOK_SECRET
    expect((await POST(req('x', { module: 'invoices', id: '1' }))).status).toBe(503)
  })
})
