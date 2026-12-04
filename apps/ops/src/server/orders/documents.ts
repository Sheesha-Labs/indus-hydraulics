import 'server-only'
import {
  applyTemplate,
  buildOa,
  buildPi,
  type ClientSafeOrderDoc,
  type DocumentData,
  type Letterhead,
  type OaInput,
  type PiInput,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { loadLetterhead } from '../documents/assets'
import { toClientSafeOrderDoc } from '../documents/mappers'
import { getActiveTemplate } from '../documents/templates'
import { peek } from '../numbering/allocate'

/**
 * The order's client documents (S24-T02, board 38): the order acknowledgement and the advance proforma, built from
 * toClientSafeOrderDoc (no supplier, cost or margin can reach them), the active template, the letterhead from the
 * database, and the terms as acknowledged (the order's snapshot, else the quotation's frozen terms).
 */
export type OrderDocKind = 'oa' | 'pi'
const KEY: Record<OrderDocKind, 'order_ack' | 'proforma'> = { oa: 'order_ack', pi: 'proforma' }

export interface TermRow {
  category: string
  label: string
  text: string
  source: 'quotation' | 'order'
  changedBy?: string | null
  changedAt?: string | null
  reason?: string | null
}

const title = (c: string) => c.replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase())

/** The terms on the order: its snapshot when one was taken or changed, else the quotation's as sent. */
export async function orderTerms(orderId: string): Promise<TermRow[]> {
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      termsSnapshot: true,
      quotation: {
        select: { terms: { orderBy: { position: 'asc' }, select: { category: true, text: true } } },
      },
    },
  })
  if (Array.isArray(o.termsSnapshot)) return o.termsSnapshot as unknown as TermRow[]
  return (o.quotation?.terms ?? []).map((t) => ({
    category: t.category,
    label: title(t.category),
    text: t.text,
    source: 'quotation' as const,
  }))
}

export interface OrderDoc {
  kind: OrderDocKind
  data: DocumentData
  letterhead: Letterhead
  numberShown: string | null
}

export async function orderDocument(
  orderId: string,
  kind: OrderDocKind,
  opts: { number?: string | null; date?: string } = {}
): Promise<OrderDoc> {
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { currency: true },
  })
  const next = opts.number ? null : await peek(opsDb, KEY[kind]).catch(() => null)
  const [safe, terms, active, owner] = await Promise.all([
    toClientSafeOrderDoc(kind, orderId, {
      ...(opts.number ? { number: opts.number } : {}),
      ...(next ? { previewNumber: `${next} · next free` } : {}),
      ...(opts.date ? { date: opts.date } : {}),
    }),
    orderTerms(orderId),
    getActiveTemplate(kind),
    opsDb.user.findFirst({
      where: { role: 'owner', status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true },
    }),
  ])
  const { letterhead } = await loadLetterhead({
    role: 'client',
    currency: o.currency,
    signerId: owner?.id ?? null,
  })
  const ctx = {
    terms: terms.map((t) => ({ label: t.label, text: t.text })),
    bank: letterhead.bank.lines.length ? { lines: letterhead.bank.lines } : null,
    signer: { name: owner?.name ?? 'Sales', role: 'Sales' },
    previewLabel: kind === 'oa' ? 'INDUS/OA · not numbered yet' : 'INDUS/PI · not numbered yet',
  }
  const built =
    kind === 'oa'
      ? buildOa(safe as ClientSafeOrderDoc<OaInput>, ctx)
      : buildPi(safe as ClientSafeOrderDoc<PiInput>, ctx)
  return {
    kind,
    data: applyTemplate(built, active.definition),
    letterhead,
    numberShown: opts.number ?? (next ? `${next} · next free` : null),
  }
}
