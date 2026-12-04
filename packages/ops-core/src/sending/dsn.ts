/**
 * Delivery status notifications (S36-T03): the recipient's server's report on a send, from a multipart/report
 * (RFC 3464) or the common plain-text bounce bodies. Pure; mail text is data, never instructions.
 */
export interface ParsedDsn {
  finalRecipient: string | null
  status: string | null
  diagnosticCode: string | null
  originalMessageId: string | null
  xIndusOutbound: string | null
}

const field = (text: string, name: string) => {
  const m = text.match(new RegExp(`^${name}:\\s*(.+)$`, 'im'))
  return m ? m[1]!.trim() : null
}

export function parseDsn(rawHeaders: string, bodyText: string): ParsedDsn {
  const all = `${rawHeaders}\n${bodyText}`
  const finalRaw = field(all, 'Final-Recipient') ?? field(all, 'Original-Recipient')
  const finalRecipient = finalRaw
    ? finalRaw.replace(/^rfc822;\s*/i, '').trim()
    : (bodyText.match(
        /(?:to|address)\s*(?:<)?([^\s<>@]+@[^\s<>]+?)(?:>)?\s*(?:couldn't|could not|was not|failed|not found|does not exist)/i
      )?.[1] ?? null)
  let status = field(all, 'Status')
  const diagnosticCode = field(all, 'Diagnostic-Code')?.replace(/^smtp;\s*/i, '') ?? null
  if (!status) {
    const m = `${diagnosticCode ?? ''} ${bodyText}`.match(/\b([245]\.\d{1,3}\.\d{1,3})\b/)
    status = m ? m[1]! : null
  }
  const originalMessageId = field(all, 'Original-Message-ID') ?? field(bodyText, 'Message-ID')
  const xIndusOutbound = field(all, 'X-Indus-Outbound')
  return { finalRecipient, status, diagnosticCode, originalMessageId, xIndusOutbound }
}
