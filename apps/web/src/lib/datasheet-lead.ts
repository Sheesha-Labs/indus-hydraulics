import { toE164 } from './phone'

/**
 * The datasheet form's rules, shared by the dialog and the server action so
 * the browser's "Enter your company" and the server's are the same check.
 * Pure: no DOM, no database.
 */

export const DATASHEET_MESSAGES = {
  name: 'Enter your name.',
  email: 'Enter a valid email address.',
  company: 'Enter your company.',
  phone: 'Enter a phone number we can reach.',
} as const

export type DatasheetField = keyof typeof DATASHEET_MESSAGES
export type DatasheetFieldErrors = Partial<Record<DatasheetField, string>>

/** What a lead form's server action answers; the dialog acts on it. */
export type LeadFormResult =
  | { success: true; data: { url: string | null } }
  | { success: false; error: 'invalid'; fieldErrors: DatasheetFieldErrors }
  | { success: false; error: 'rate_limited' | 'failed' }

/** Display order, and the order the form focuses the first bad field. */
export const DATASHEET_FIELDS: readonly DatasheetField[] = ['name', 'email', 'company', 'phone']

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function validateDatasheetFields(input: {
  name: string
  email: string
  company: string
  dial: string
  phone: string
}): DatasheetFieldErrors {
  const errors: DatasheetFieldErrors = {}
  const name = input.name.trim()
  if (name.length < 2 || name.length > 80) errors.name = DATASHEET_MESSAGES.name
  const email = input.email.trim()
  if (email.length > 254 || !EMAIL.test(email)) errors.email = DATASHEET_MESSAGES.email
  const company = input.company.trim()
  if (company.length < 2 || company.length > 120) errors.company = DATASHEET_MESSAGES.company
  if (!toE164(input.dial, input.phone)) errors.phone = DATASHEET_MESSAGES.phone
  return errors
}

/**
 * localStorage key for the visitor's own details, kept after a successful
 * form so the next datasheet opens with the form already filled in. Only in
 * the visitor's own browser; never read by the server.
 */
export const DATASHEET_CONTACT_KEY = 'ih_ds_contact'

export type SavedContact = {
  name: string
  email: string
  company: string
  iso: string
  phone: string
}

export function readSavedContact(raw: string | null): SavedContact | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<SavedContact>
    const keys: (keyof SavedContact)[] = ['name', 'email', 'company', 'iso', 'phone']
    if (!keys.every((k) => typeof v[k] === 'string')) return null
    return v as SavedContact
  } catch {
    return null
  }
}
