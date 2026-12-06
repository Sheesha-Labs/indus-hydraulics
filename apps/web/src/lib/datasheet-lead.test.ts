import { describe, expect, it } from 'vitest'
import { readSavedContact, validateDatasheetFields } from './datasheet-lead'

const ok = {
  name: 'Fatima Al Hashimi',
  email: 'fatima@example.com',
  company: 'Gulf Marine',
  dial: '+971',
  phone: '052 123 4567',
}

describe('validateDatasheetFields', () => {
  it('accepts a complete form', () => {
    expect(validateDatasheetFields(ok)).toEqual({})
  })

  it('names every missing field', () => {
    const errors = validateDatasheetFields({
      name: '',
      email: 'x',
      company: ' ',
      dial: '+971',
      phone: '12',
    })
    expect(Object.keys(errors).sort()).toEqual(['company', 'email', 'name', 'phone'])
  })

  it('requires the company, not just the person', () => {
    expect(validateDatasheetFields({ ...ok, company: 'A' })).toHaveProperty('company')
  })
})

describe('readSavedContact', () => {
  it('reads back what the form saved', () => {
    const saved = { name: 'A B', email: 'a@b.co', company: 'C', iso: 'AE', phone: '52 1' }
    expect(readSavedContact(JSON.stringify(saved))).toEqual(saved)
  })

  it('ignores missing, broken or partial values', () => {
    expect(readSavedContact(null)).toBeNull()
    expect(readSavedContact('{')).toBeNull()
    expect(readSavedContact(JSON.stringify({ name: 'A' }))).toBeNull()
  })
})
