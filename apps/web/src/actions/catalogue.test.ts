import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
  The catalogues hub's download form: validated, stored, mailed to the desk like
  every other storefront form, and answered with the tracked download link.
  Without a configured file there is nothing to open, so it refuses.
*/

let route = 'admin'
let count = 0
const created: Record<string, unknown>[] = []

vi.mock('@indus/db', () => ({
  db: {
    storeSettings: { findFirst: async () => ({ intakeRoute: route }) },
    catalogueLead: {
      count: async () => count,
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

const { requestCatalogue } = await import('./catalogue')

function form(over: Record<string, string> = {}) {
  const fd = new FormData()
  const v = {
    slug: 'hose',
    name: 'Sam Buyer',
    email: 'sam@example.com',
    company: 'Example Marine',
    phoneCountry: 'AE',
    phone: '501234567',
    pageUrl: 'https://indushydraulics.com/catalogues',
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
}
const mail = () => sendEnquiryEmail.mock.calls[0]![0] as Mail

beforeEach(() => {
  route = 'admin'
  count = 0
  created.length = 0
  process.env.CATALOGUE_FILES_BASE_URL = 'https://files.example.test/catalogues'
  sendEnquiryEmail.mockReset().mockResolvedValue(true)
})

describe('requestCatalogue', () => {
  it('stores the lead, mails the desk and answers with the tracked link', async () => {
    const r = await requestCatalogue(form())
    expect(r).toEqual({
      success: true,
      data: {
        url: '/catalogues/hose/download?utm_source=site&utm_medium=form&utm_campaign=catalogues-hub',
      },
    })
    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({
      slug: 'hose',
      email: 'sam@example.com',
      phoneE164: '+971501234567',
    })
    const m = mail()
    expect(m.formLabel).toBe('Catalogue download')
    expect(m.senderEmail).toBe('sam@example.com')
    expect(m.dropVisitorCc).toBe(false)
    const d = Object.fromEntries(m.details)
    expect(d.Phone).toBe('+971 50 123 4567')
    expect(d.Catalogue).toMatch(/^Hydraulic Hose Catalogue \(IH-HH-01\)$/)
  })

  it('route ops drops the visitor from CC, as for the other forms', async () => {
    route = 'ops'
    await requestCatalogue(form())
    expect(mail().dropVisitorCc).toBe(true)
  })

  it('an unknown catalogue, or no configured file, refuses', async () => {
    expect(await requestCatalogue(form({ slug: 'nope' }))).toEqual({
      success: false,
      error: 'failed',
    })
    delete process.env.CATALOGUE_FILES_BASE_URL
    expect(await requestCatalogue(form())).toEqual({ success: false, error: 'failed' })
    expect(created).toHaveLength(0)
  })

  it('a missing field is reported per field and stores nothing', async () => {
    const r = await requestCatalogue(form({ company: '', email: 'nope' }))
    expect(r.success).toBe(false)
    if (!r.success && r.error === 'invalid') {
      expect(Object.keys(r.fieldErrors).sort()).toEqual(['company', 'email'])
    }
    expect(created).toHaveLength(0)
    expect(sendEnquiryEmail).not.toHaveBeenCalled()
  })

  it('a honeypot hit or a too-fast submit stores nothing and mails nobody', async () => {
    await requestCatalogue(form({ website: 'spam.example' }))
    await requestCatalogue(form({ elapsedMs: '100' }))
    expect(created).toHaveLength(0)
    expect(sendEnquiryEmail).not.toHaveBeenCalled()
  })

  it('over the per-network limit answers rate_limited', async () => {
    count = 10
    expect(await requestCatalogue(form())).toEqual({ success: false, error: 'rate_limited' })
    expect(created).toHaveLength(0)
  })
})
