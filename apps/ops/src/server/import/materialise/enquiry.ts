import 'server-only'
import { Prisma } from '@indus/ops-db'
import { registerMaterialiser } from '../candidates'
import type { ImportSource, MaterialisedRecord, Tx } from '../types'
import { importedEnquiryRef, originOf, requireClient } from './shared'

/**
 * Accepting a past enquiry (board 119, S20-T05). The client must already be accepted (board 118 first). Stage from
 * the status read at import, or the one the person fixed:
 *   Won → won · Lost → lost · Quoted → quoted · No reply → closed (other, "No reply (imported)") · Open → closed
 *   (other, "Imported: no quotation found")
 * Lines become enquiry lines; the thread it came from is linked (mail_link, rule) and the thread belongs to it.
 */
type Payload = {
  title: string
  clientRef?: string | null
  date?: string | null
  companyKey?: string | null
  status: 'won' | 'lost' | 'no_reply' | 'quoted' | 'open'
  lines?: Array<{
    position: number
    description: string
    partNumber?: string
    qty?: string
    uom?: string
  }>
  threadId?: string | null
  code?: string
}

const STAGE = {
  won: { stage: 'won' as const },
  lost: { stage: 'lost' as const },
  quoted: { stage: 'quoted' as const },
  no_reply: {
    stage: 'closed' as const,
    closedReason: 'other' as const,
    closeNote: 'No reply (imported)',
  },
  open: {
    stage: 'closed' as const,
    closedReason: 'other' as const,
    closeNote: 'Imported: no quotation found',
  },
}

/**
 * The enquiry this candidate already became, if any: a run again (or a second job over the same mail) must not
 * create it twice, and a thread already worked as a live enquiry stays that enquiry. (2026-12-05: the import had no
 * such check, so re-running it duplicated every accepted enquiry.)
 */
async function alreadyThere(
  tx: Tx,
  c: { sourceSystem: ImportSource; sourceKey: string },
  threadId: string | null | undefined
): Promise<string | null> {
  const prior = await tx.importedRecord.findFirst({
    where: {
      sourceSystem: c.sourceSystem,
      sourceKey: c.sourceKey,
      recordType: 'enquiry',
      undoneAt: null,
    },
    select: { recordId: true },
  })
  if (
    prior &&
    (await tx.enquiry.findUnique({ where: { id: prior.recordId }, select: { id: true } }))
  )
    return prior.recordId
  if (!threadId) return null
  const t = await tx.mailThread.findUnique({ where: { id: threadId }, select: { enquiryId: true } })
  return t?.enquiryId ?? null
}

registerMaterialiser('enquiry', async (tx, c, ctx) => {
  const p = c.payload as unknown as Payload
  const existing = await alreadyThere(tx, c, p.threadId)
  if (existing) return [{ recordType: 'enquiry', recordId: existing, existing: true }]
  const status = ((ctx.choice as { status?: Payload['status'] } | null)?.status ??
    p.status) as Payload['status']
  const clientId = await requireClient(tx, ctx.jobId, p.companyKey)
  const at = p.date ? new Date(p.date) : new Date()
  const code = (c.payload as { code?: string } | null)?.code ?? null
  const s = STAGE[status] ?? STAGE.open
  const enquiry = await tx.enquiry.create({
    data: {
      ref: await importedEnquiryRef(tx, at.getUTCFullYear(), code),
      title: (p.title || 'Past enquiry').slice(0, 200),
      clientId,
      clientRef: p.clientRef ?? null,
      receivedVia: c.sourceSystem === 'legacy_admin' ? 'legacy_admin' : 'history_import',
      receivedAt: at,
      origin: originOf(c.sourceSystem),
      stage: s.stage,
      ...('closedReason' in s
        ? { closedReason: s.closedReason, closeNote: s.closeNote, closedAt: at }
        : {}),
    },
    select: { id: true },
  })
  const out: MaterialisedRecord[] = [{ recordType: 'enquiry', recordId: enquiry.id }]
  for (const [i, l] of (p.lines ?? []).entries()) {
    const qty =
      l.qty && /^\d+(\.\d+)?$/.test(l.qty) ? new Prisma.Decimal(l.qty) : new Prisma.Decimal(1)
    const line = await tx.enquiryLine.create({
      data: {
        enquiryId: enquiry.id,
        no: i + 1,
        description: l.description.slice(0, 1000),
        qty,
        uom: l.uom?.slice(0, 12) || 'pcs',
        ...(l.partNumber ? { clientPartNo: l.partNumber.slice(0, 120) } : {}),
        status: status === 'won' || status === 'quoted' || status === 'lost' ? 'quoted' : 'open',
      },
      select: { id: true },
    })
    out.push({
      recordType: 'enquiry_line',
      recordId: line.id,
      sourceKey: `${c.sourceKey}#${i + 1}`,
    })
  }
  if (p.threadId) {
    await tx.mailThread.updateMany({
      where: { id: p.threadId, enquiryId: null },
      data: { enquiryId: enquiry.id },
    })
    const messages = await tx.mailMessage.findMany({
      where: { threadId: p.threadId },
      select: { id: true },
    })
    if (messages.length)
      await tx.mailLink.createMany({
        data: messages.map((m) => ({
          messageId: m.id,
          enquiryId: enquiry.id,
          subjectType: 'enquiry' as const,
          subjectId: enquiry.id,
          linkedBy: 'rule' as const,
          confidence: 'sure' as const,
        })),
        skipDuplicates: true,
      })
  }
  return out
})
