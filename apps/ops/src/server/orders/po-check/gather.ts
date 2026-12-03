import 'server-only'
import type { QuotationCandidate } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { parseBytes, readStoredBytes } from '../../intake/parse/index'

/**
 * What #24 reads for a PO that arrived by email (S22-T03): the email body and the text of its PDF, sheet or
 * document attachments (the first one that reads is the PO document), the enquiry the thread is linked to, the
 * client the sender belongs to, and the quotations that could be the one ordered (the client's and the thread's).
 */
export type PoMailInput = {
  messageId: string
  subject: string
  from: string
  origin: string
  threadEnquiryId: string | null
  senderClientId: string | null
  documents: Array<{ name: string; text: string }>
  poFile: { fileId: string; filename: string } | null
  candidates: QuotationCandidate[]
  /** For the receipt and the PO check: the sales mailbox the email came to. */
  mailboxId: string | null
}

const MAX_CHARS = 60_000

function docText(doc: Awaited<ReturnType<typeof parseBytes>>): string | null {
  switch (doc.kind) {
    case 'pdf':
      return doc.pages.map((p) => p.text).join('\n')
    case 'sheet':
    case 'docx':
    case 'email':
      return doc.text
    default:
      return null
  }
}

export async function gatherPoMail(messageId: string): Promise<PoMailInput> {
  const m = await opsDb.mailMessage.findUniqueOrThrow({
    where: { id: messageId },
    select: {
      id: true,
      subject: true,
      fromAddress: true,
      bodyText: true,
      origin: true,
      mailboxId: true,
      thread: { select: { enquiryId: true } },
      attachments: {
        select: { filename: true, fileId: true, file: { select: { bucket: true, path: true } } },
        take: 6,
      },
    },
  })
  const documents: PoMailInput['documents'] = [{ name: 'email', text: m.bodyText ?? '' }]
  let poFile: PoMailInput['poFile'] = null
  for (const a of m.attachments) {
    if (!a.file || !a.fileId) continue
    const bytes = await readStoredBytes({ bucket: a.file.bucket, path: a.file.path }).catch(
      () => null
    )
    if (!bytes) continue
    const text = docText(
      await parseBytes(bytes, a.filename).catch(() => ({ kind: 'unreadable' }) as never)
    )
    if (!text?.trim()) continue
    documents.push({ name: a.filename, text: text.slice(0, MAX_CHARS) })
    poFile ??= { fileId: a.fileId, filename: a.filename }
  }
  const sender = await opsDb.contact.findFirst({
    where: { email: { equals: m.fromAddress, mode: 'insensitive' } },
    select: { companyId: true },
  })
  const clientId = sender?.companyId ?? null
  const quotations = await opsDb.quotation.findMany({
    where: {
      number: { not: null },
      OR: [
        ...(clientId ? [{ clientId }] : []),
        ...(m.thread?.enquiryId ? [{ enquiryId: m.thread.enquiryId }] : []),
      ],
    },
    select: {
      id: true,
      enquiryId: true,
      number: true,
      status: true,
      clientId: true,
      supersededBy: { select: { id: true } },
      enquiry: { select: { ref: true, clientRef: true } },
    },
    take: 200,
    orderBy: { createdAt: 'desc' },
  })
  return {
    messageId: m.id,
    subject: m.subject ?? '',
    from: m.fromAddress,
    origin: m.origin,
    threadEnquiryId: m.thread?.enquiryId ?? null,
    senderClientId: clientId,
    documents,
    poFile,
    candidates:
      clientId || m.thread?.enquiryId
        ? quotations.map((q) => ({
            id: q.id,
            enquiryId: q.enquiryId,
            number: q.number!,
            status: q.status,
            supersededById: q.supersededBy?.id ?? null,
            clientId: q.clientId,
            clientRef: q.enquiry.clientRef,
            enquiryRef: q.enquiry.ref,
          }))
        : [],
    mailboxId: m.mailboxId,
  }
}
