import { beforeEach, describe, expect, it, vi } from 'vitest'
import { signSuggestion } from '@indus/intake'

const h = vi.hoisted(() => ({ drafts: new Map<string, string>(), calls: 0 }))
vi.mock('server-only', () => ({}))
vi.mock('@indus/db', () => ({ db: { category: { findUnique: async () => ({ id: 'cat-1' }) } } }))
vi.mock('../../../../lib/products/create-draft', () => ({
  createDraftProduct: async (i: { sku: string }) => {
    h.calls += 1
    const id = h.drafts.get(i.sku)
    if (id) return { id, created: false }
    h.drafts.set(i.sku, `p-${h.drafts.size + 1}`)
    return { id: h.drafts.get(i.sku)!, created: true }
  },
}))

const { POST } = await import('./route')
const SECRET = 'ops-website-signing-secret-tests'
const suggestion = {
  suggestionId: '01890000-0000-7000-8000-0000000000aa',
  partNo: 'ABC-123',
  title: 'Hydraulic fitting 1/2"',
  description: 'Asked for repeatedly.',
  specs: { Size: '1/2"' },
  evidence: { asks: 4, clients: 3, months: 6 },
}
function call(
  body: string,
  ts = Math.floor(Date.now() / 1000),
  sig = signSuggestion(body, ts, SECRET)
) {
  return POST(
    new Request('http://localhost/api/ops/catalogue-suggestion', {
      method: 'POST',
      body,
      headers: { 'x-ops-timestamp': String(ts), 'x-ops-signature': sig },
    })
  )
}

describe('POST /api/ops/catalogue-suggestion', () => {
  beforeEach(() => {
    h.drafts.clear()
    h.calls = 0
  })

  it('is a 404 while the signing secret is not set (dark)', async () => {
    delete process.env.OPS_WEBSITE_SIGNING_SECRET
    expect((await call(JSON.stringify(suggestion))).status).toBe(404)
    expect(h.calls).toBe(0)
  })

  it('creates one draft, and a replay returns the same one', async () => {
    process.env.OPS_WEBSITE_SIGNING_SECRET = SECRET
    const body = JSON.stringify(suggestion)
    const first = await call(body)
    expect(first.status).toBe(202)
    const a = (await first.json()) as { productId: string; created: boolean }
    const b = (await (await call(body)).json()) as { productId: string; created: boolean }
    expect(a).toEqual({ productId: 'p-1', created: true })
    expect(b).toEqual({ productId: 'p-1', created: false })
  })

  it('refuses a bad signature, a stale time and a body with a supplier', async () => {
    process.env.OPS_WEBSITE_SIGNING_SECRET = SECRET
    const body = JSON.stringify(suggestion)
    expect((await call(body, undefined, 'a'.repeat(64))).status).toBe(401)
    expect((await call(body, Math.floor(Date.now() / 1000) - 600)).status).toBe(401)
    expect((await call(JSON.stringify({ ...suggestion, supplier: 'x' }))).status).toBe(400)
    expect(h.calls).toBe(0)
  })
})
