import { describe, expect, it } from 'vitest'
import {
  ACTION_KEYS,
  CAREFUL_SEND_EXCEPTIONS,
  CATALOGUE_KEYS,
  PRICED_CLIENT_SENDS,
  SENDS_EXTERNALLY,
  SYSTEM_KEYS,
  actionPosition,
  isActionKey,
} from './keys'
import { LOCKED_LEVELS, MAX_LEVELS } from './levels'
import { validateLevel } from './presets'

describe('action keys', () => {
  it('seeds 32 catalogue keys and 55 system keys (S05 added two, S06 three, S08 two, S09 two, S10 three, S11 one, S22 one, S24 one, S25 four, S26 one, S28 two), each once', () => {
    expect(CATALOGUE_KEYS).toHaveLength(32)
    expect(SYSTEM_KEYS).toHaveLength(56)
    expect(ACTION_KEYS).toHaveLength(88)
    expect(new Set(ACTION_KEYS).size).toBe(88)
  })

  it('uses snake_case keys', () => {
    for (const key of ACTION_KEYS) expect(key).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/)
  })

  it('positions catalogue rows by number and system rows from 101', () => {
    expect(actionPosition('classify_mail')).toBe(1)
    expect(actionPosition('send_quotation')).toBe(20)
    expect(actionPosition('supplier_pos')).toBe(28)
    expect(actionPosition('supplier_payments')).toBe(32)
    expect(actionPosition('qualify_enquiry')).toBe(101)
    expect(actionPosition('log_call_follow_up')).toBe(134)
    expect(actionPosition('manual_reply')).toBe(135)
    expect(actionPosition('ooo_facts')).toBe(136)
    expect(actionPosition('instruction')).toBe(139)
    expect(actionPosition('resolve_extracted_line')).toBe(141)
    expect(actionPosition('match_client_answers')).toBe(142)
    expect(actionPosition('client_question_fallback')).toBe(143)
    expect(actionPosition('request_supplier_documents')).toBe(144)
    expect(actionPosition('supplier_reliability_summary')).toBe(146)
    expect(actionPosition('import_terms')).toBe(147)
    expect(actionPosition('supplier_not_chosen_notice')).toBe(148)
    expect(actionPosition('match_payment')).toBe(149)
    expect(actionPosition('client_tpi_notice')).toBe(151)
    expect(actionPosition('book_freight')).toBe(152)
    expect(actionPosition('client_split_consent')).toBe(153)
    expect(actionPosition('request_shipping_document')).toBe(154)
    expect(actionPosition('capture_supplier_documents')).toBe(156)
    expect(new Set(ACTION_KEYS.map(actionPosition)).size).toBe(88)
  })

  it('recognises only seeded keys', () => {
    expect(isActionKey('chase_suppliers')).toBe(true)
    expect(isActionKey('send_whatsapp')).toBe(false)
  })
})

describe('SENDS_EXTERNALLY', () => {
  it('names only seeded keys, each once', () => {
    for (const key of SENDS_EXTERNALLY) expect(isActionKey(key)).toBe(true)
    expect(new Set(SENDS_EXTERNALLY).size).toBe(SENDS_EXTERNALLY.length)
  })

  it('includes every client and supplier email of the catalogue', () => {
    for (const key of [
      'ack_email',
      'send_supplier_rfqs',
      'chase_suppliers',
      'send_quotation',
      'supplier_pos',
      'payment_reminders',
    ] as const) {
      expect(SENDS_EXTERNALLY).toContain(key)
    }
  })

  it('leaves out internal actions (labels, records, reminders to you, money never)', () => {
    for (const key of [
      'classify_mail',
      'label_gmail',
      'create_enquiry',
      'follow_up_reminders',
      'document_checklist_reminders',
      'supplier_payments',
      'update_fx_rates',
    ] as const) {
      expect(SENDS_EXTERNALLY as readonly string[]).not.toContain(key)
    }
  })

  it('allows only chase_suppliers and ack_website above Draft and ask under Careful', () => {
    expect(Object.keys(CAREFUL_SEND_EXCEPTIONS).sort()).toEqual(['ack_website', 'chase_suppliers'])
    for (const key of Object.keys(CAREFUL_SEND_EXCEPTIONS)) {
      expect(SENDS_EXTERNALLY as readonly string[]).toContain(key)
    }
  })
})

describe('PRICED_CLIENT_SENDS', () => {
  it('is #20, #26, #27 and #31', () => {
    expect([...PRICED_CLIENT_SENDS].map(actionPosition).sort((a, b) => a - b)).toEqual([
      20, 26, 27, 31,
    ])
  })

  it('every member sends externally', () => {
    for (const key of PRICED_CLIENT_SENDS) expect(SENDS_EXTERNALLY).toContain(key)
  })

  it('every member is locked at Draft and ask or capped at Draft and ask', () => {
    const locked = LOCKED_LEVELS as Partial<Record<string, string>>
    const capped = MAX_LEVELS as Partial<Record<string, string>>
    for (const key of PRICED_CLIENT_SENDS) {
      expect(locked[key] === 'draft_and_ask' || capped[key] === 'draft_and_ask').toBe(true)
    }
  })

  it('validateLevel refuses Do and tell and Do quietly for each, even on a row that forgot its cap', () => {
    for (const key of PRICED_CLIENT_SENDS) {
      for (const def of [
        { key, lockedLevel: null, maxLevel: null },
        { key, lockedLevel: null, maxLevel: 'do_quietly' as const },
      ]) {
        expect(validateLevel(def, 'do_and_tell').success).toBe(false)
        expect(validateLevel(def, 'do_quietly').success).toBe(false)
      }
    }
  })

  it('may still be lowered to Suggest or Off when only capped', () => {
    for (const key of ['order_ack_proforma', 'advance_reminders', 'payment_reminders'] as const) {
      const def = { key, lockedLevel: null, maxLevel: 'draft_and_ask' as const }
      expect(validateLevel(def, 'draft_and_ask').success).toBe(true)
      expect(validateLevel(def, 'suggest').success).toBe(true)
      expect(validateLevel(def, 'off').success).toBe(true)
    }
  })
})
