import type { SystemPart } from '@indus/ops-ai'

/**
 * Prompt for #24 recognise client PO, the mail half (S22-T03): reads a client's purchase order (the email and its
 * PDF or sheet as text) into the fields the PO check compares with the quotation. Every value carries the exact
 * words it came from (`quote`); code drops any value whose quote is not in the document (Unsure, never written).
 * The model never matches the PO to a quotation and never judges the terms: code does both.
 *
 * Versioned code; byte-stable system part. Schema: clientPoSchema in @indus/ops-core (po/capture.ts).
 */
export const PROMPT_VERSION = 'client_po_capture@1'

const RULES = `You read a purchase order that a client sent to a supplier, from the text of the email and its attachments.

First decide whether this is a purchase order at all. A purchase order commits the client to buy: it has a PO number, or says it is an order, or confirms an order in writing. A request for a quotation, a question, or an email that only mentions a future PO is not one: set isPurchaseOrder to false and leave every other field empty.

For a purchase order, read:
- poNumber, poDate (YYYY-MM-DD), currency (ISO code).
- quotationRefs: any quotation numbers of the supplier written in the order, exactly as written.
- lines: position, the client's part number if any, description, quantity, unit, unit rate (a number without the currency).
- terms: payment, delivery date (YYYY-MM-DD), Incoterm and place, late-delivery penalty (rate per week and cap, both in percent, and the words), documents required, inspection, warranty.
- authoriser: who signed or approved the order.

Rules:
- Every value has a quote: the exact words from the text it came from, copied character for character. If you cannot quote it, return null for that field.
- Never guess or fill in a value that is not written. Never convert currencies. Dates in the text may be day-first (05/01/2031 is 5 January 2031) unless the text says otherwise.
- A line's quote is the text of that line as it appears.`

export const SYSTEM_PARTS: readonly SystemPart[] = [{ id: 'client-po-capture-rules', text: RULES }]

export function clientPoUser(i: {
  subject: string
  from: string
  documents: Array<{ name: string; text: string }>
}): string {
  return [
    `Email subject: ${i.subject}`,
    `From: ${i.from}`,
    ...i.documents.map((d) => `--- ${d.name} ---\n${d.text}`),
  ].join('\n\n')
}
