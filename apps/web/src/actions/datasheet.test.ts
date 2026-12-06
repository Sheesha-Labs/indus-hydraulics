import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
  The datasheet form sends the same enquiry email as every other storefront
  form: to the two enquiry inboxes (inside sendEnquiryEmail), the visitor in CC
  unless Operations acknowledges visitors itself (route 'ops').
*/

let route = 'admin'
let documents: { id: string; kind: string; isGated: boolean }[] = []
const created: Record<string, unknown>[] = []

vi.mock('@indus/db', () => ({
  db: {
    storeSettings: { findFirst: async () => ({ intakeRoute: route }) },
    product: {
      findFirst: async () => ({
        id: 'p1',
        sku: 'IH-TEST-1',
        title: 'Test coupling',
        documents,
      }),
    },
    datasheetLead: {
      count: async () => 0,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data)
        return { id: 'lead1' }
      },
    },
  },
}))

vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn }))
vi.mock('next/server', () => ({ after: (cb: () => unknown) => void cb() }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.9', 'user-agent': 'test' }),
}))
vi.mock('../inngest/client', () => ({ inngest: { send: vi.fn() } }))

const sendEnquiryEmail = vi.fn()
vi.mock('../lib/enquiry-email', () => ({
  sendEnquiryEmail: (...a: unknown[]) => sendEnquiryEmail(...a),
}))

const { requestDatasheet } = await import('./datasheet')

function form(over: Record<string, string> = {}) {
  const fd = new FormData()
  const v = {
    sku: 'IH-TEST-1',
    name: 'Sam Buyer',
    email: 'sam@example.com',
    company: 'Example Marine',
    phoneCountry: 'AE',
    phone: '501234567',
    pageUrl: 'https://indushydraulics.com/p/test-coupling',
    elapsedMs: '5000',
    website: '',
    ...over,
  }
  for (const [k, x] of Object.entries(v)) fd.set(k, x)
  return fd
}

type Mail = {
  formLabel: string
  senderEmail: string
  company: string
  details: [string, string | null][]
  dropVisitorCc: boolean
  nextStep: string
}
const mail = () => sendEnquiryEmail.mock.calls[0]![0] as Mail

beforeEach(() => {
  route = 'admin'
  documents = [{ id: 'doc1', kind: 'datasheet', isGated: false }]
  created.length = 0
  sendEnquiryEmail.mockReset().mockResolvedValue(true)
})

describe('requestDatasheet email', () => {
  it('a download: stored, mailed with the details and the sheet link, visitor in CC', async () => {
    const r = await requestDatasheet(form())
    expect(r).toEqual({ success: true, data: { url: '/api/documents/doc1' } })
    expect(created).toHaveLength(1)
    const m = mail()
    expect(m.formLabel).toBe('Datasheet download')
    expect(m.senderEmail).toBe('sam@example.com')
    expect(m.company).toBe('Example Marine')
    expect(m.dropVisitorCc).toBe(false)
    const d = Object.fromEntries(m.details)
    expect(d.Phone).toBe('+971 50 123 4567')
    expect(d.Part).toBe('Test coupling')
    expect(d['Part number']).toBe('IH-TEST-1')
    expect(d.Datasheet).toMatch(/\/api\/documents\/doc1$/)
    expect(m.nextStep).toMatch(/reply to this email/)
  })

  it('a request (no datasheet online): mailed as a request, visitor in CC', async () => {
    documents = []
    const r = await requestDatasheet(form())
    expect(r).toEqual({ success: true, data: { url: null } })
    const m = mail()
    expect(m.formLabel).toBe('Datasheet request')
    expect(m.dropVisitorCc).toBe(false)
    expect(Object.fromEntries(m.details).Datasheet).toMatch(/Not online yet/)
  })

  it.each([
    ['admin', false],
    ['both', false],
    ['ops', true],
  ] as const)(
    'route %s: visitor dropped from CC is %s, as for the other forms',
    async (r, drop) => {
      route = r
      await requestDatasheet(form())
      expect(mail().dropVisitorCc).toBe(drop)
    }
  )

  it('a honeypot hit stores nothing and mails nobody', async () => {
    await requestDatasheet(form({ website: 'spam.example' }))
    expect(created).toHaveLength(0)
    expect(sendEnquiryEmail).not.toHaveBeenCalled()
  })
})
