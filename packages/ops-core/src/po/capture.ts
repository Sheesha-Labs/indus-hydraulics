// The client PO as read by the model (S22-T03, prompt client-po-capture@1), and its verification. Every value is
// kept only when its quote appears in the document; a value whose quote is missing is dropped (Unsure, never
// written). Pure.
import { z } from 'zod'

const quoted = <T extends z.ZodTypeAny>(v: T) =>
  z.object({ value: v, quote: z.string().max(300) }).nullable()

export const clientPoSchema = z.object({
  isPurchaseOrder: z.boolean(),
  poNumber: quoted(z.string().max(60)),
  poDate: quoted(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  currency: quoted(z.string().length(3)),
  quotationRefs: z.array(z.string().max(40)).max(10),
  lines: z
    .array(
      z.object({
        position: z.number().int().min(1).max(999),
        clientPartNo: z.string().max(80).nullable(),
        description: z.string().max(400),
        qty: z.number().positive(),
        uom: z.string().max(20).nullable(),
        rate: z.number().nonnegative().nullable(),
        quote: z.string().max(400),
      })
    )
    .max(200),
  terms: z.object({
    payment: quoted(z.string().max(300)),
    deliveryDate: quoted(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
    incoterm: quoted(z.string().max(60)),
    latePenalty: quoted(
      z.object({
        ratePctPerWeek: z.number().min(0).max(100).nullable(),
        capPct: z.number().min(0).max(100).nullable(),
        text: z.string().max(300),
      })
    ),
    documents: quoted(z.string().max(300)),
    inspection: quoted(z.string().max(300)),
    warranty: quoted(z.string().max(300)),
  }),
  authoriser: quoted(z.string().max(120)),
})
export type ClientPoRead = z.infer<typeof clientPoSchema>

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()

export type VerifiedPo = {
  isPurchaseOrder: boolean
  poNumber: string | null
  poDate: string | null
  currency: string | null
  quotationRefs: string[]
  lines: Array<{
    position: number
    clientPartNo: string | null
    description: string
    qty: number
    uom: string | null
    rate: number | null
  }>
  terms: {
    payment: string | null
    deliveryDate: string | null
    incoterm: string | null
    latePenalty: { ratePctPerWeek: number | null; capPct: number | null; text: string } | null
    documents: string | null
    inspection: string | null
    warranty: string | null
  }
  authoriser: string | null
  dropped: string[]
}

/** Keep each value only when its quote is in the document (whitespace and case aside). */
export function verifyClientPo(read: ClientPoRead, documentText: string): VerifiedPo {
  const doc = norm(documentText)
  const dropped: string[] = []
  const keep = <T>(name: string, v: { value: T; quote: string } | null): T | null => {
    if (!v) return null
    if (v.quote && doc.includes(norm(v.quote))) return v.value
    dropped.push(name)
    return null
  }
  const lines = read.lines.filter((l) => {
    const ok = !!l.quote && doc.includes(norm(l.quote))
    if (!ok) dropped.push(`line ${l.position}`)
    return ok
  })
  return {
    isPurchaseOrder: read.isPurchaseOrder,
    poNumber: keep('PO number', read.poNumber),
    poDate: keep('PO date', read.poDate),
    currency: keep('currency', read.currency),
    quotationRefs: read.quotationRefs.filter((r) => doc.includes(norm(r))),
    lines: lines.map(({ quote: _q, ...l }) => l),
    terms: {
      payment: keep('payment terms', read.terms.payment),
      deliveryDate: keep('delivery date', read.terms.deliveryDate),
      incoterm: keep('Incoterm', read.terms.incoterm),
      latePenalty: keep('late-delivery penalty', read.terms.latePenalty),
      documents: keep('documents', read.terms.documents),
      inspection: keep('inspection', read.terms.inspection),
      warranty: keep('warranty', read.terms.warranty),
    },
    authoriser: keep('authoriser', read.authoriser),
    dropped,
  }
}
