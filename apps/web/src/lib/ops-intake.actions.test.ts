import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebsiteSubmissionV1 } from '@indus/intake'

/*
  S19-T02 action matrix: each of the six storefront write paths (contact, markets, manufacturing,
  quality-control, industries, call-back) under each intake route (admin, both, ops).

  The database is a fake whose $transaction stages writes and commits them only when the callback
  resolves, so "written in the same transaction" and "a failure after the outbox insert rolls back both"
  are observable. Inngest, after() and the enquiry email are spies; ops-intake itself is real.
*/

type Write = { model: string; data: Record<string, unknown> }

let route: string = 'admin'
let committed: Write[] = []
let failOutbox = false
const order: string[] = []
let seq = 0

function makeTx(staged: Write[]) {
  const model = (name: string) => ({
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if (name === 'opsIntakeEvent' && failOutbox) throw new Error('outbox insert failed')
      const id = `${name}_${++seq}`
      staged.push({ model: name, data })
      return { id, code: (data.code as string | undefined) ?? undefined, createdAt: new Date() }
    },
  })
  return {
    rfq: model('rfq'),
    accountActivity: model('accountActivity'),
    media: model('media'),
    rfqAttachment: model('rfqAttachment'),
    callbackLead: model('callbackLead'),
    opsIntakeEvent: model('opsIntakeEvent'),
  }
}

vi.mock('@indus/db', () => ({
  db: {
    storeSettings: { findFirst: async () => ({ intakeRoute: route }) },
    callbackLead: { count: async () => 0 },
    $transaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
      const staged: Write[] = []
      const result = await work(makeTx(staged))
      committed.push(...staged)
      order.push('commit')
      return result
    },
  },
  nextRfqCode: async () => `RFQ-26-${String(++seq).padStart(4, '0')}`,
}))

vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn }))

const afterCallbacks: (() => unknown)[] = []
vi.mock('next/server', () => ({
  after: (cb: () => unknown) => {
    order.push('after')
    afterCallbacks.push(cb)
  },
}))

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.9', 'user-agent': 'test' }),
}))

const inngestSend = vi.fn()
vi.mock('../inngest/client', () => ({
  inngest: { send: (...a: unknown[]) => inngestSend(...a) },
}))

const sendEnquiryEmail = vi.fn()
vi.mock('./enquiry-email', () => ({
  sendEnquiryEmail: (...a: unknown[]) => sendEnquiryEmail(...a),
}))

vi.mock('./rfq-intake', () => ({
  resolveOrCreateAnonymousContact: async () => ({ accountId: 'acc_1', contactId: 'con_1' }),
}))

vi.mock('./supabase-admin', () => ({
  STORAGE_BUCKETS: { documents: 'product-documents' },
  supabaseAdmin: () => ({}),
}))

process.env.QUOTE_TOKEN_SECRET ??= 'test-secret-for-the-action-matrix'

const { submitContactForm } = await import('../app/(storefront)/contact/actions')
const { submitMarketEnquiry } = await import('../app/(storefront)/markets/actions')
const { submitManufacturingEnquiry } = await import('../app/(storefront)/manufacturing/actions')
const { submitQualityControlEnquiry } = await import('../app/(storefront)/quality-control/actions')
const { submitIndustryEnquiry } = await import('../app/(storefront)/industries/actions')
const { requestCallback } = await import('../actions/callback')

function fd(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

const person = { company: 'Example Trading', contactName: 'Test Buyer', email: 'buyer@example.com' }

type Case = {
  name: string
  legacyModel: 'rfq' | 'callbackLead'
  form: string
  run: () => Promise<unknown>
  /** Whether a failed transaction surfaces as a thrown error (the designed forms) or is caught. */
  throwsOnTxFailure: boolean
}

const CASES: Case[] = [
  {
    name: 'contact',
    legacyModel: 'rfq',
    form: 'contact',
    throwsOnTxFailure: false,
    run: () =>
      submitContactForm(
        { status: 'idle' },
        fd({
          firstName: 'Test',
          lastName: 'Buyer',
          email: 'buyer@example.com',
          company: 'Example Trading',
          phone: '+971 50 123 4567',
          skus: 'HP-1234',
          message: 'Need four of these',
        })
      ),
  },
  {
    name: 'markets',
    legacyModel: 'rfq',
    form: 'markets',
    throwsOnTxFailure: true,
    run: () =>
      submitMarketEnquiry(
        fd({
          ...person,
          marketSlug: 'brazil',
          source: 'market_quote_form',
          partList: '10 x 1/2in hose assemblies',
          attachments: '[]',
        })
      ),
  },
  {
    name: 'manufacturing',
    legacyModel: 'rfq',
    form: 'manufacturing',
    throwsOnTxFailure: true,
    run: () =>
      submitManufacturingEnquiry(fd({ ...person, description: 'Machined adaptor to drawing' })),
  },
  {
    name: 'quality-control',
    legacyModel: 'rfq',
    form: 'quality_control',
    throwsOnTxFailure: true,
    run: () => submitQualityControlEnquiry(fd({ ...person, scope: 'Third-party inspection' })),
  },
  {
    name: 'industries',
    legacyModel: 'rfq',
    form: 'industries',
    throwsOnTxFailure: true,
    run: () =>
      submitIndustryEnquiry(
        fd({
          ...person,
          industrySlug: 'data-center-liquid-cooling',
          description: 'Quick couplings for a cooling loop',
        })
      ),
  },
  {
    name: 'call-back',
    legacyModel: 'callbackLead',
    form: 'callback',
    throwsOnTxFailure: false,
    run: () =>
      requestCallback(
        fd({
          surface: 'D',
          trigger: 'exit',
          name: 'Test Caller',
          email: 'caller@example.com',
          phoneCountry: 'AE',
          phone: '501234567',
          elapsedMs: '5000',
        })
      ),
  },
]

beforeEach(() => {
  committed = []
  failOutbox = false
  order.length = 0
  afterCallbacks.length = 0
  inngestSend.mockReset().mockResolvedValue({ ids: ['x'] })
  sendEnquiryEmail.mockReset().mockResolvedValue(true)
})

afterEach(() => {
  route = 'admin'
})

const outbox = () => committed.filter((w) => w.model === 'opsIntakeEvent')

describe.each(CASES)('$name', (c) => {
  it('route admin: the legacy row only, no outbox row, no event, visitor stays in CC', async () => {
    route = 'admin'
    await c.run()
    expect(committed.some((w) => w.model === c.legacyModel)).toBe(true)
    expect(outbox()).toHaveLength(0)
    expect(afterCallbacks).toHaveLength(0)
    expect(inngestSend).not.toHaveBeenCalled()
    expect(sendEnquiryEmail.mock.calls[0]![0]).toMatchObject({
      intakeEventId: null,
      dropVisitorCc: false,
    })
  })

  it.each(['both', 'ops'] as const)(
    'route %s: one outbox row committed with the legacy row, event after commit',
    async (r) => {
      route = r
      await c.run()
      const rows = outbox()
      expect(rows).toHaveLength(1)
      const legacy = committed.find((w) => w.model === c.legacyModel)
      expect(legacy).toBeDefined()
      const payload = WebsiteSubmissionV1.parse(rows[0]!.data.payload)
      expect(payload.form).toBe(c.form)
      expect(rows[0]!.data.sourceTable).toBe(c.legacyModel === 'rfq' ? 'rfqs' : 'callback_leads')

      // Fired only after the commit, through after().
      expect(order.indexOf('commit')).toBeLessThan(order.indexOf('after'))
      expect(inngestSend).not.toHaveBeenCalled()
      await Promise.all(afterCallbacks.map((cb) => cb()))
      expect(inngestSend).toHaveBeenCalledTimes(1)
      const sent = inngestSend.mock.calls[0]![0] as { id: string; name: string }
      expect(sent.name).toBe('ops/intake.received')
      expect(sent.id).toMatch(/^intake:opsIntakeEvent_\d+$/)

      const mail = sendEnquiryEmail.mock.calls[0]![0] as Record<string, unknown>
      expect(mail.intakeEventId).toBe(sent.id.slice('intake:'.length))
      expect(mail.dropVisitorCc).toBe(r === 'ops')
    }
  )

  it('a failing event send never fails the action', async () => {
    route = 'both'
    inngestSend.mockRejectedValue(new Error('inngest down'))
    const result = await c.run()
    await Promise.all(afterCallbacks.map((cb) => cb()))
    expect(outbox()).toHaveLength(1)
    // The contact form answers { status: 'success' }; the others { success: true }.
    expect(JSON.stringify(result)).toMatch(/"success":true|"status":"success"/)
  })

  it('a failed outbox insert rolls back the legacy row with it', async () => {
    route = 'both'
    failOutbox = true
    if (c.throwsOnTxFailure) {
      await expect(c.run()).rejects.toThrow('outbox insert failed')
    } else {
      await c.run()
    }
    expect(committed).toHaveLength(0)
    expect(afterCallbacks).toHaveLength(0)
    expect(inngestSend).not.toHaveBeenCalled()
  })
})

describe('rejected submissions write nothing', () => {
  it('a call-back from a bot (too fast) writes no lead and no outbox row', async () => {
    route = 'both'
    await requestCallback(
      fd({
        surface: 'D',
        trigger: 'exit',
        name: 'Bot',
        email: 'bot@example.com',
        phoneCountry: 'AE',
        phone: '501234567',
        elapsedMs: '10',
      })
    )
    expect(committed).toHaveLength(0)
    expect(sendEnquiryEmail).not.toHaveBeenCalled()
  })

  it('a contact form caught by the honeypot writes nothing', async () => {
    route = 'both'
    await submitContactForm({ status: 'idle' }, fd({ website: 'spam.example', email: 'x@y.z' }))
    expect(committed).toHaveLength(0)
  })
})
