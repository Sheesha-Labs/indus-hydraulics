import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WebsiteSubmissionV1 } from '@indus/intake'

/*
  S19-T02: the website's half of the Operations intake. Every collaborator is mocked: the route read, the
  transaction client, Inngest, `after()` and the enquiry email's transport. The matrix covers the three routes
  (admin writes nothing, both and ops write one row in the caller's transaction), a refused payload that must
  never roll back the website's own row, a failed or slow event send that must never fail the request, and the
  X-Indus-Intake header and visitor-CC rule on the website's email.
*/

const findFirst = vi.fn()
const sendCount = vi.fn()
vi.mock('@indus/db', () => ({
  db: {
    storeSettings: { findFirst: (...a: unknown[]) => findFirst(...a) },
    sentEmail: { count: (...a: unknown[]) => sendCount(...a) },
  },
}))

vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
}))

const afterSpy = vi.fn()
vi.mock('next/server', () => ({
  after: (cb: () => unknown) => afterSpy(cb),
}))

const inngestSend = vi.fn()
vi.mock('../inngest/client', () => ({
  inngest: { send: (...a: unknown[]) => inngestSend(...a) },
}))

const sendEmail = vi.fn()
vi.mock('@indus/email', () => ({
  renderEnquiryReceived: () => ({ subject: 's', html: '<p>h</p>', text: 't' }),
  sendEmail: (...a: unknown[]) => sendEmail(...a),
}))
vi.mock('./email-branding', () => ({
  loadEmailBranding: async () => ({
    legalName: 'Indus',
    vatTrn: null,
    registeredAddressLines: [],
    fromEmail: 'no-reply@example.com',
    fromName: null,
  }),
}))
vi.mock('./supabase-admin', () => ({
  STORAGE_BUCKETS: { documents: 'product-documents' },
  supabaseAdmin: () => ({}),
}))

const intake = await import('./ops-intake')
const { sendEnquiryEmail, enquiryCc, INTAKE_HEADER } = await import('./enquiry-email')

const RFQ = { id: 'rfq_1', code: 'RFQ-26-0001' }

function txClient() {
  const create = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: 'evt_1' }))
  return { create, tx: { opsIntakeEvent: { create } } as never }
}

beforeEach(() => {
  findFirst.mockReset()
  sendCount.mockReset().mockResolvedValue(0)
  afterSpy.mockReset()
  inngestSend.mockReset().mockResolvedValue({ ids: ['x'] })
  sendEmail.mockReset().mockResolvedValue({ ok: true })
})

describe('getIntakeRoute', () => {
  it.each(['admin', 'both', 'ops'] as const)('returns the stored route %s', async (route) => {
    findFirst.mockResolvedValue({ intakeRoute: route })
    expect(await intake.getIntakeRoute()).toBe(route)
  })

  it('treats an unknown value, a missing row and a failed read as admin', async () => {
    findFirst.mockResolvedValue({ intakeRoute: 'everywhere' })
    expect(await intake.getIntakeRoute()).toBe('admin')
    findFirst.mockResolvedValue(null)
    expect(await intake.getIntakeRoute()).toBe('admin')
    findFirst.mockRejectedValue(new Error('pool exhausted'))
    expect(await intake.getIntakeRoute()).toBe('admin')
  })
})

describe('writeIntakeEvent', () => {
  it('writes one row keyed by the legacy table and id, with a payload the contract accepts', async () => {
    const { create, tx } = txClient()
    const id = await intake.writeIntakeEvent(
      tx,
      intake.buildRfqSubmission({
        form: 'contact',
        name: 'Test Buyer',
        company: 'Example Trading',
        email: 'Buyer@Example.com',
        phone: '+971 50 123 4567',
        message: 'Need 4 couplings',
        pageUrl: 'https://example.com/contact',
        rfq: RFQ,
      })
    )
    expect(id).toBe('evt_1')
    expect(create).toHaveBeenCalledTimes(1)
    const data = create.mock.calls[0]![0].data
    expect(data).toMatchObject({
      kind: 'website_rfq',
      schemaVersion: 1,
      sourceTable: 'rfqs',
      sourceId: 'rfq_1',
    })
    const payload = WebsiteSubmissionV1.parse(data.payload)
    expect(payload.contact).toMatchObject({
      email: 'buyer@example.com',
      phoneE164: '+971501234567',
    })
    expect(payload.legacy).toEqual({ table: 'rfqs', id: 'rfq_1', code: 'RFQ-26-0001' })
  })

  it('skips a payload the contract refuses instead of throwing (the website row must survive)', async () => {
    const { create, tx } = txClient()
    const id = await intake.writeIntakeEvent(
      tx,
      intake.buildRfqSubmission({ form: 'contact', name: 'X', email: 'not-an-email', rfq: RFQ })
    )
    expect(id).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })

  it('lets a database error throw so the shared transaction rolls back', async () => {
    const create = vi.fn(async () => {
      throw new Error('insert failed')
    })
    await expect(
      intake.writeIntakeEvent(
        { opsIntakeEvent: { create } } as never,
        intake.buildRfqSubmission({ form: 'contact', name: 'X', email: 'x@example.com', rfq: RFQ })
      )
    ).rejects.toThrow('insert failed')
  })
})

describe('buildRfqSubmission', () => {
  it('maps attachments to bucket, path, filename, size and mime, at most six', () => {
    const files = Array.from({ length: 8 }, (_, i) => ({
      bucket: 'product-documents',
      path: `rfq-uploads/a/${i}.pdf`,
      label: `drawing-${i}.pdf`,
      size: 1000 + i,
      contentType: 'application/pdf',
    }))
    const s = WebsiteSubmissionV1.parse(
      intake.buildRfqSubmission({
        form: 'markets',
        name: 'A',
        email: 'a@example.com',
        country: 'Nigeria',
        market: 'nigeria',
        attachments: files,
        rfq: RFQ,
      })
    )
    expect(s.attachments).toHaveLength(6)
    expect(s.attachments[0]).toEqual({
      bucket: 'product-documents',
      path: 'rfq-uploads/a/0.pdf',
      filename: 'drawing-0.pdf',
      size: 1000,
      mime: 'application/pdf',
    })
    expect(s.page.market).toBe('nigeria')
    expect(s.contact.country).toBe('Nigeria')
  })

  it.each(['contact', 'markets', 'manufacturing', 'quality_control', 'industries'] as const)(
    'form %s produces a website_rfq the contract accepts',
    (form) => {
      const r = WebsiteSubmissionV1.safeParse(
        intake.buildRfqSubmission({ form, name: 'A', email: 'a@example.com', rfq: RFQ })
      )
      expect(r.success).toBe(true)
    }
  )
})

describe('buildCallbackSubmission', () => {
  it('produces a call-back with its block, campaign and legacy row', () => {
    const s = WebsiteSubmissionV1.parse(
      intake.buildCallbackSubmission({
        id: 'cb_1',
        name: 'Caller',
        email: 'caller@example.com',
        phoneE164: '+971501234567',
        phoneCountry: 'AE',
        category: 'Hoses and fittings',
        description: 'Burst hose on a loader',
        surface: 'B',
        trigger: 'exit',
        deskOpen: false,
        pageUrl: '/p/hose',
        pageTitle: 'Hose',
        referrer: null,
        market: null,
        utm: { source: 'google', medium: null, campaign: 'brand', term: null, content: null },
        ipHash: 'abc',
        requestedAt: new Date('2026-12-02T10:00:00Z'),
      })
    )
    expect(s.kind).toBe('callback')
    expect(s.callback).toMatchObject({ surface: 'B', trigger: 'exit', deskOpen: false })
    expect(s.campaign).toEqual({ source: 'google', campaign: 'brand' })
    expect(s.legacy).toEqual({ table: 'callback_leads', id: 'cb_1' })
  })
})

describe('fireIntakeEvent / fireAfterResponse', () => {
  it('sends the event with an idempotency id', async () => {
    expect(await intake.fireIntakeEvent('evt_1')).toBe(true)
    expect(inngestSend).toHaveBeenCalledWith({
      id: 'intake:evt_1',
      name: 'ops/intake.received',
      data: { id: 'evt_1' },
    })
  })

  it('never throws when the send fails (the sweep picks the row up)', async () => {
    inngestSend.mockRejectedValue(new Error('inngest down'))
    expect(await intake.fireIntakeEvent('evt_1')).toBe(false)
  })

  it('defers to after() inside a request and sends at once outside one', async () => {
    intake.fireAfterResponse('evt_1')
    expect(afterSpy).toHaveBeenCalledTimes(1)
    expect(inngestSend).not.toHaveBeenCalled()

    afterSpy.mockImplementation(() => {
      throw new Error('outside a request scope')
    })
    intake.fireAfterResponse('evt_2')
    await Promise.resolve()
    expect(inngestSend).toHaveBeenCalledWith(expect.objectContaining({ id: 'intake:evt_2' }))
  })

  it('does nothing without an event id (route admin)', () => {
    intake.fireAfterResponse(null)
    expect(afterSpy).not.toHaveBeenCalled()
    expect(inngestSend).not.toHaveBeenCalled()
  })
})

describe('phoneAsE164', () => {
  it.each([
    ['+971 50 123 4567', '+971501234567'],
    ['00971-50-123-4567', '+971501234567'],
    ['050 123 4567', undefined],
    ['', undefined],
    [null, undefined],
  ])('%s', (raw, want) => {
    expect(intake.phoneAsE164(raw)).toBe(want)
  })
})

describe('the website email under each route', () => {
  it('keeps the visitor in CC on admin and both, drops them on ops', () => {
    expect(intake.dropsVisitorCc('admin')).toBe(false)
    expect(intake.dropsVisitorCc('both')).toBe(false)
    expect(intake.dropsVisitorCc('ops')).toBe(true)
    expect(enquiryCc('v@example.com', { ccAllowed: true })).toEqual(['v@example.com'])
    expect(enquiryCc('v@example.com', { ccAllowed: true, dropVisitorCc: true })).toEqual([])
    expect(enquiryCc('v@example.com', { ccAllowed: false })).toEqual([])
  })

  const base = {
    reference: 'RFQ-26-0001',
    formLabel: 'Contact form',
    senderName: 'V',
    senderEmail: 'v@example.com',
    details: [] as [string, string | null | undefined][],
    message: null,
    pageUrl: '/contact',
  }

  it('route admin: no X-Indus-Intake header, visitor in CC', async () => {
    await sendEnquiryEmail({ ...base, intakeEventId: null, dropVisitorCc: false })
    const arg = sendEmail.mock.calls[0]![0]
    expect(arg.headers).toBeUndefined()
    expect(arg.cc).toEqual(['v@example.com'])
  })

  it('route both: the header carries the outbox id, visitor still in CC', async () => {
    await sendEnquiryEmail({ ...base, intakeEventId: 'evt_1', dropVisitorCc: false })
    const arg = sendEmail.mock.calls[0]![0]
    expect(arg.headers).toEqual({ [INTAKE_HEADER]: 'evt_1' })
    expect(arg.cc).toEqual(['v@example.com'])
  })

  it('route ops: the header carries the outbox id and the visitor is not copied', async () => {
    await sendEnquiryEmail({ ...base, intakeEventId: 'evt_1', dropVisitorCc: true })
    const arg = sendEmail.mock.calls[0]![0]
    expect(arg.headers).toEqual({ [INTAKE_HEADER]: 'evt_1' })
    expect(arg.cc).toEqual([])
  })
})
