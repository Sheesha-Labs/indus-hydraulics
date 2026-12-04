import 'server-only'
import { createHash } from 'node:crypto'
import { strToU8, zipSync } from 'fflate'
import { fillTemplate, toCsv, type CsvColumn, type MonthCheck } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { sendSystemEmail } from '../mail/system-email'
import { getCompanyLegalName, getSettings } from '../settings/get'
import { OPS_BUCKETS, type OpsBucket } from '../storage/buckets'
import { getStorage } from '../storage/storage'
import { computeMonthClose } from './month-close'

/**
 * Board 206 · the month pack to the accountant (S27-T05, §4.6 `month_pack`; the Owner sends it).
 *
 *   buildMonthPack   CSVs (UTF-8 with BOM, ISO dates, plain numbers): invoices, credit notes, payments received,
 *                    supplier bills, supplier payments, order profit, FX differences and the checklist; the PDFs of
 *                    the tax invoices and credit notes issued in the month (the stored, immutable files); zipped
 *                    once, stored in ops-documents with its SHA-256 as a stored_file
 *   sendMonthPack    the Owner's: to money.accountantEmail from the system sender (Reply-To sales@ via the
 *                    system_email sender setting) with the zip attached, the `month_pack` template filled by code
 *                    with the checklist and any gaps. Refused with no accountant address, while a check fails and
 *                    money.monthPackAllowIncomplete is off, or for a zip over 20 MB. packSentAt is set once it has
 *                    gone; the Owner then closes the month.
 *
 * (decision) The system channel sends at once (no 5-minute hold, as for every system email): the Owner confirms
 * in a dialog first. The summary is a CSV, not a PDF.
 */
const MAX_BYTES = 20 * 1024 * 1024
const range = (period: string) => {
  const from = new Date(`${period}-01T00:00:00Z`)
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1))
  return { from, to }
}
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)
const dec = (d: Prisma.Decimal | null | undefined) => (d ? d.toFixed(2) : null)
const monthLabel = (p: string) =>
  new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

function col<R>(
  key: string,
  header: string,
  value: (r: R) => string | number | null
): CsvColumn<R> {
  return { key, header, value }
}

export interface MonthPack {
  fileId: string
  sha256: string
  sizeBytes: number
  files: string[]
  bytes: Uint8Array
  filename: string
}

export async function buildMonthPack(period: string, checks: MonthCheck[]): Promise<MonthPack> {
  const { from, to } = range(period)
  const [docs, payments, bills, supplierPays, allocations, close] = await Promise.all([
    opsDb.clientInvoice.findMany({
      where: {
        kind: { in: ['tax_invoice', 'credit_note'] },
        issuedAt: { gte: from, lt: to },
        number: { not: null },
      },
      orderBy: { number: 'asc' },
      select: {
        kind: true,
        number: true,
        issuedAt: true,
        dueAt: true,
        status: true,
        currency: true,
        subtotal: true,
        vatAmount: true,
        vatAmountAed: true,
        total: true,
        advanceDeducted: true,
        amountDue: true,
        fxRateToAed: true,
        vatTreatment: true,
        zohoInvoiceId: true,
        documentId: true,
        client: { select: { name: true, legalName: true } },
        order: { select: { ref: true, clientPoNumber: true } },
        creditNoteFor: { select: { number: true } },
      },
    }),
    opsDb.paymentReceived.findMany({
      where: { receivedAt: { gte: from, lt: to } },
      orderBy: { receivedAt: 'asc' },
      select: {
        receivedAt: true,
        amount: true,
        currency: true,
        bankRateToAed: true,
        reference: true,
        status: true,
        zohoPaymentId: true,
        client: { select: { name: true } },
        allocations: { select: { amount: true, invoice: { select: { number: true } } } },
      },
    }),
    opsDb.supplierInvoice.findMany({
      where: { receivedAt: { gte: from, lt: to } },
      orderBy: { receivedAt: 'asc' },
      select: {
        number: true,
        receivedAt: true,
        amount: true,
        currency: true,
        status: true,
        zohoBillId: true,
        supplier: { select: { name: true } },
        supplierPo: { select: { number: true } },
      },
    }),
    opsDb.supplierPayment.findMany({
      where: { paidAt: { gte: from, lt: to }, status: 'paid' },
      orderBy: { paidAt: 'asc' },
      select: {
        kind: true,
        amount: true,
        currency: true,
        paidAt: true,
        bankReference: true,
        zohoPaymentId: true,
        supplier: { select: { name: true } },
        supplierPo: { select: { number: true } },
      },
    }),
    opsDb.paymentAllocation.findMany({
      where: { payment: { receivedAt: { gte: from, lt: to } }, NOT: { fxDifferenceAed: 0 } },
      select: {
        amount: true,
        fxDifferenceAed: true,
        invoice: { select: { number: true, currency: true } },
        payment: {
          select: { receivedAt: true, currency: true, amount: true, bankRateToAed: true },
        },
      },
    }),
    opsDb.monthClose.findUnique({ where: { period }, select: { summary: true } }),
  ])
  type Doc = (typeof docs)[number]
  const docCols: CsvColumn<Doc>[] = [
    col('number', 'Number', (r) => r.number),
    col('date', 'Date', (r) => day(r.issuedAt)),
    col('due', 'Due', (r) => day(r.dueAt)),
    col('client', 'Client', (r) => r.client.legalName || r.client.name),
    col('order', 'Order', (r) => r.order.ref),
    col('po', 'Client PO', (r) => r.order.clientPoNumber),
    col('against', 'Against invoice', (r) => r.creditNoteFor?.number ?? null),
    col('ccy', 'Currency', (r) => r.currency),
    col('subtotal', 'Subtotal', (r) => dec(r.subtotal)),
    col('vat', 'VAT', (r) => dec(r.vatAmount)),
    col('vat_aed', 'VAT (AED)', (r) => dec(r.vatAmountAed)),
    col('total', 'Total', (r) => dec(r.total)),
    col('advance', 'Advance deducted', (r) => dec(r.advanceDeducted)),
    col('due_amount', 'Amount due', (r) => dec(r.amountDue)),
    col('rate', 'AED rate (CBUAE)', (r) => (r.fxRateToAed ? r.fxRateToAed.toFixed(6) : null)),
    col('treatment', 'VAT treatment', (r) => r.vatTreatment),
    col('status', 'Status', (r) => r.status),
    col('zoho', 'Zoho id', (r) => r.zohoInvoiceId),
  ]
  type Pay = (typeof payments)[number]
  type Bill = (typeof bills)[number]
  type SPay = (typeof supplierPays)[number]
  type Fx = (typeof allocations)[number]
  type OrderRow = {
    ref: string
    estimatePct: string | null
    actualPct: string | null
    deltaPts: string | null
  }
  const summary = (close?.summary ?? {}) as { perOrder?: OrderRow[] }
  const files: Record<string, Uint8Array> = {
    'invoices.csv': strToU8(
      toCsv(
        docCols,
        docs.filter((d) => d.kind === 'tax_invoice')
      )
    ),
    'credit-notes.csv': strToU8(
      toCsv(
        docCols,
        docs.filter((d) => d.kind === 'credit_note')
      )
    ),
    'payments-received.csv': strToU8(
      toCsv<Pay>(
        [
          col('date', 'Date', (r) => day(r.receivedAt)),
          col('client', 'Client', (r) => r.client?.name ?? null),
          col('ccy', 'Currency', (r) => r.currency),
          col('amount', 'Amount', (r) => dec(r.amount)),
          col('rate', 'Bank rate to AED', (r) =>
            r.bankRateToAed ? r.bankRateToAed.toFixed(6) : null
          ),
          col('ref', 'Reference', (r) => r.reference),
          col('status', 'Status', (r) => r.status),
          col('to', 'Allocated to', (r) =>
            r.allocations
              .map((a) => `${a.invoice.number ?? '(proforma)'} ${a.amount.toFixed(2)}`)
              .join('; ')
          ),
          col('zoho', 'Zoho id', (r) => r.zohoPaymentId),
        ],
        payments
      )
    ),
    'supplier-bills.csv': strToU8(
      toCsv<Bill>(
        [
          col('date', 'Received', (r) => day(r.receivedAt)),
          col('supplier', 'Supplier', (r) => r.supplier.name),
          col('number', 'Bill number', (r) => r.number),
          col('po', 'Our PO', (r) => r.supplierPo.number),
          col('ccy', 'Currency', (r) => r.currency),
          col('amount', 'Amount', (r) => dec(r.amount)),
          col('status', 'Status', (r) => r.status),
          col('zoho', 'Zoho bill id', (r) => r.zohoBillId),
        ],
        bills
      )
    ),
    'supplier-payments.csv': strToU8(
      toCsv<SPay>(
        [
          col('date', 'Paid', (r) => day(r.paidAt)),
          col('supplier', 'Supplier', (r) => r.supplier.name),
          col('po', 'Our PO', (r) => r.supplierPo.number),
          col('kind', 'Kind', (r) => r.kind),
          col('ccy', 'Currency', (r) => r.currency),
          col('amount', 'Amount', (r) => dec(r.amount)),
          col('ref', 'Bank reference', (r) => r.bankReference),
          col('zoho', 'Zoho id', (r) => r.zohoPaymentId),
        ],
        supplierPays
      )
    ),
    'order-profit.csv': strToU8(
      toCsv<OrderRow>(
        [
          col('ref', 'Order', (r) => r.ref),
          col('est', 'Estimate margin %', (r) => r.estimatePct),
          col('act', 'Actual margin %', (r) => r.actualPct),
          col('delta', 'Change (points)', (r) => r.deltaPts),
        ],
        summary.perOrder ?? []
      )
    ),
    'fx-differences.csv': strToU8(
      toCsv<Fx>(
        [
          col('date', 'Received', (r) => day(r.payment.receivedAt)),
          col('invoice', 'Invoice', (r) => r.invoice.number),
          col('inv_ccy', 'Invoice currency', (r) => r.invoice.currency),
          col('pay_ccy', 'Paid in', (r) => r.payment.currency),
          col('allocated', 'Allocated', (r) => dec(r.amount)),
          col('fx', 'FX difference (AED)', (r) => dec(r.fxDifferenceAed)),
        ],
        allocations
      )
    ),
    'checklist.csv': strToU8(
      toCsv<MonthCheck>(
        [col('label', 'Check', (r) => r.label), col('ok', 'Done', (r) => (r.ok ? 'yes' : 'no'))],
        checks
      )
    ),
  }
  // The issued PDFs, exactly the files the clients received.
  const versions = await opsDb.documentVersion.findMany({
    where: {
      documentId: { in: docs.map((d) => d.documentId).filter((x): x is string => !!x) },
      fileId: { not: null },
    },
    orderBy: { version: 'desc' },
    select: { documentId: true, file: { select: { bucket: true, path: true, filename: true } } },
  })
  const seen = new Set<string>()
  for (const v of versions) {
    if (seen.has(v.documentId) || !v.file) continue
    seen.add(v.documentId)
    const stream = await getStorage().openRead(v.file.bucket as OpsBucket, v.file.path)
    if (!stream) continue
    files[`documents/${v.file.filename}`] = new Uint8Array(await new Response(stream).arrayBuffer())
  }
  const bytes = zipSync(files, { level: 6 })
  if (bytes.byteLength > MAX_BYTES)
    throw new SafeError('The month pack is over 20 MB; send it from Zoho instead.')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const filename = `indus-month-pack-${period}.zip`
  const path = `month-packs/${period}/${filename.replace('.zip', '')}-${sha256.slice(0, 12)}.zip`
  await getStorage().upload(OPS_BUCKETS.documents, path, bytes, 'application/zip')
  const existing = await opsDb.storedFile.findFirst({
    where: { bucket: OPS_BUCKETS.documents, path, sha256 },
    select: { id: true },
  })
  const fileId =
    existing?.id ??
    (
      await opsDb.storedFile.create({
        data: {
          bucket: OPS_BUCKETS.documents,
          path,
          filename,
          mimeType: 'application/zip',
          sizeBytes: bytes.byteLength,
          sha256,
          source: 'generated',
        },
        select: { id: true },
      })
    ).id
  return {
    fileId,
    sha256,
    sizeBytes: bytes.byteLength,
    files: Object.keys(files).sort(),
    bytes,
    filename,
  }
}

/** "Send month pack to accountant" (the Owner's, after confirming). */
export async function sendMonthPack(
  by: { id: string; role: 'owner' | 'helper' },
  period: string,
  deps: { send?: typeof sendSystemEmail } = {}
): Promise<{ status: string; files: number; sha256: string }> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan sends the month pack.')
  const [[money], view, tpl, company, owner] = await Promise.all([
    getSettings(['money'] as const),
    computeMonthClose(period),
    opsDb.emailTemplate.findUnique({
      where: { key: 'month_pack' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    getCompanyLegalName(),
    opsDb.user.findUnique({ where: { id: by.id }, select: { name: true } }),
  ])
  if (view.status === 'closed') throw new SafeError('This month is closed; its pack has gone.')
  if (!money.accountantEmail)
    throw new SafeError("Add the accountant's address in Settings › Accounting.")
  const gaps = view.checks.filter((c) => !c.ok)
  if (gaps.length && !money.monthPackAllowIncomplete)
    throw new SafeError('Finish the checklist first; a pack with gaps is switched off in Settings.')
  if (!tpl) throw new SafeError('The month_pack template is missing (Settings › Templates).')
  const pack = await buildMonthPack(period, view.checks)
  const values = {
    month_label: monthLabel(period),
    company_name: company ?? 'Indus Hydraulics',
    checklist: view.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join('\n'),
    gaps_sentence: gaps.length
      ? `Still open: ${gaps.map((g) => g.label).join('; ')}. We will send what changes.`
      : 'Every check is done.',
    owner_name: owner?.name ?? 'Indus Hydraulics',
  }
  const subject = fillTemplate(tpl.subjectTemplate, values).text
  const text = fillTemplate(tpl.bodyTemplate, values)
    .text.replace(/\n{3,}/g, '\n\n')
    .trim()
  const html = text
    .split('\n\n')
    .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`)
    .join('')
  const out = await (deps.send ?? sendSystemEmail)({
    kind: 'month_pack',
    to: money.accountantEmail,
    subject,
    html,
    text,
    idempotencyKey: `month-pack:${period}:${pack.sha256.slice(0, 16)}`,
    attachments: [{ filename: pack.filename, content: pack.bytes }],
    links: { subjectType: 'settings', subjectId: null },
  })
  if (out.status === 'failed')
    throw new SafeError('The month pack did not go; try again in a minute.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'settings',
        subjectId: by.id,
        changes: [
          {
            field: `month_close.${period}.packSentAt`,
            before: null,
            after: pack.sha256,
            kind: 'settings',
          },
        ],
        note: `Month pack ${period} sent (${pack.files.length} files, SHA-256 ${pack.sha256.slice(0, 12)}…)`,
      },
      (t) =>
        t.monthClose.update({
          where: { period },
          data: { packSentAt: new Date() },
        })
    )
  }, TX_OPTIONS)
  return { status: out.status, files: pack.files.length, sha256: pack.sha256 }
}
