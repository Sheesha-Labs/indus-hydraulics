import { describe, expect, it } from 'vitest'
import {
  INTAKE_EVENT_NAME,
  INTAKE_SCHEMA_VERSION,
  parseSubmission,
  toOutboxRow,
  type WebsiteSubmissionInput,
} from './index'

const contactForm: WebsiteSubmissionInput = {
  v: 1,
  kind: 'website_rfq',
  form: 'contact',
  contact: { name: 'Jordan Example', company: 'Sample Client LLC', email: 'Buyer@Example.test' },
  lines: [{ text: 'EX-100 gate valve 2"', qty: 4, productId: 'prod-1', sku: 'EX-100' }],
  message: 'Please quote with delivery to Dubai.',
  page: { url: 'https://example.test/contact', market: 'ae' },
  campaign: { source: 'google' },
  attachments: [
    {
      bucket: 'docs',
      path: 'rfq-attachments/2026-12-02/x.pdf',
      filename: 'drawing.pdf',
      size: 1200,
      mime: 'application/pdf',
    },
  ],
  legacy: { table: 'rfqs', id: 'rfq-1', code: 'RFQ-2026-0001' },
}

const callbackForm: WebsiteSubmissionInput = {
  v: 1,
  kind: 'callback',
  form: 'callback',
  contact: {
    name: 'Sam Example',
    email: 'sam@example.test',
    phoneE164: '+971500000000',
    phoneCountry: 'AE',
  },
  callback: {
    surface: 'popup',
    trigger: 'exit',
    deskOpen: true,
    requestedAt: '2026-12-02T08:00:00.000Z',
    category: 'Hoses',
  },
  legacy: { table: 'callback_leads', id: 'cb-1' },
}

describe('@indus/intake', () => {
  it('names the event and the version', () => {
    expect(INTAKE_EVENT_NAME).toBe('ops/intake.received')
    expect(INTAKE_SCHEMA_VERSION).toBe(1)
  })

  it('accepts a contact form and normalises the email', () => {
    const r = parseSubmission(contactForm)
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.contact.email).toBe('buyer@example.test')
  })

  it('accepts a call-back, and refuses one without its callback block', () => {
    expect(parseSubmission(callbackForm).success).toBe(true)
    const { callback: _c, ...noBlock } = callbackForm
    const r = parseSubmission(noBlock)
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error).toContain('callback')
  })

  it('refuses more than 200 lines or 6 attachments', () => {
    const many = { ...contactForm, lines: Array.from({ length: 201 }, () => ({ text: 'x' })) }
    expect(parseSubmission(many).success).toBe(false)
    const files = {
      ...contactForm,
      attachments: Array.from({ length: 7 }, () => contactForm.attachments![0]!),
    }
    expect(parseSubmission(files).success).toBe(false)
  })

  it('strips unknown keys', () => {
    const r = parseSubmission({
      ...contactForm,
      extra: 'x',
      contact: { ...contactForm.contact, extra: 1 },
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data).not.toHaveProperty('extra')
      expect(r.data.contact).not.toHaveProperty('extra')
    }
  })

  it('carries the test flag and builds the outbox row from the legacy id', () => {
    const row = toOutboxRow({ ...contactForm, test: true })
    expect(row).toMatchObject({
      kind: 'website_rfq',
      schemaVersion: 1,
      sourceTable: 'rfqs',
      sourceId: 'rfq-1',
    })
    expect(row.payload.test).toBe(true)
    expect(toOutboxRow(callbackForm).sourceTable).toBe('callback_leads')
  })

  it('summarises a bad payload without its values', () => {
    const r = parseSubmission({ v: 2, kind: 'website_rfq' })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error).not.toContain('website_rfq')
  })
})
