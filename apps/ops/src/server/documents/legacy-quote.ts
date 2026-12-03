import 'server-only'
import { createHmac } from 'node:crypto'
import { verifyLegacyQuoteToken, type DocMac, type LegacyQuoteTokenResult } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { headers } from 'next/headers'
import { env } from '../../lib/env'
import { clientIp } from '../../lib/request-origin'
import { hit } from '../access/rate-limit'
import { ipHash } from '../auth/session-store'

/**
 * Old website quotation links (S21-T07, ADR-16). The website signed `/quote/<RFQ code>?token=`; its pages now
 * redirect here with the token unchanged. The history import (S20) brought the RFQ in as an enquiry (its candidate
 * evidence keeps the RFQ code) and its quotations, with the issued PDF stored as a file. This module verifies the
 * token with the website's secret (verify only) and finds what to show: the latest imported quotation of that
 * enquiry, the PDF file and whether Operations has replaced it since.
 */
const mac: DocMac = (secret, message) =>
  new Uint8Array(createHmac('sha256', secret).update(message).digest())

export function verifyLegacyLink(
  token: string | null | undefined,
  code: string
): LegacyQuoteTokenResult {
  const secret = env().QUOTE_TOKEN_SECRET
  if (!secret) return { ok: false, reason: 'bad_signature' }
  return verifyLegacyQuoteToken(token, code, [secret], mac)
}

export type LegacyQuotation = {
  quotationId: string
  number: string | null
  enquiryId: string
  pdfFileId: string | null
  /** A quotation Operations issued after it, for the same enquiry ("replaced" state). */
  replacedBy: { number: string } | null
}

export async function findLegacyQuotation(code: string): Promise<LegacyQuotation | null> {
  const enquiry = await opsDb.importCandidate.findFirst({
    where: {
      entity: 'enquiry',
      sourceSystem: 'legacy_admin',
      targetId: { not: null },
      evidence: { path: ['code'], equals: code },
    },
    orderBy: { id: 'desc' },
    select: { targetId: true },
  })
  if (!enquiry?.targetId) return null
  const quotations = await opsDb.quotation.findMany({
    where: { enquiryId: enquiry.targetId, number: { not: null } },
    orderBy: [{ createdAt: 'desc' }],
    select: { id: true, number: true, origin: true, status: true, createdAt: true },
  })
  const imported = quotations.filter((q) => q.origin !== 'ops')
  const latest = imported[0]
  if (!latest) return null
  const newer = quotations.find(
    (q) => q.origin === 'ops' && q.createdAt > latest.createdAt && q.status !== 'draft' && q.number
  )
  const cand = await opsDb.importCandidate.findFirst({
    where: { entity: 'quotation', sourceSystem: 'legacy_admin', targetId: latest.id },
    orderBy: { id: 'desc' },
    select: { payload: true },
  })
  const pdf = (cand?.payload as { documentFileId?: unknown } | null)?.documentFileId
  return {
    quotationId: latest.id,
    number: latest.number,
    enquiryId: enquiry.targetId,
    pdfFileId: typeof pdf === 'string' ? pdf : null,
    replacedBy: newer?.number ? { number: newer.number } : null,
  }
}

/** One activity row per open (no share link exists for an imported quotation). */
export async function recordLegacyOpen(q: LegacyQuotation, kind: 'page' | 'pdf'): Promise<void> {
  try {
    await opsDb.activityEvent.create({
      data: {
        subjectType: 'quotation',
        subjectId: q.quotationId,
        enquiryId: q.enquiryId,
        kind: 'link',
        field: 'legacy_link_opened',
        note: `Old website link opened (${kind === 'pdf' ? 'PDF' : 'page'})`,
        actorKind: 'system',
      },
    })
  } catch (e) {
    console.error('[legacy-quote] open not recorded', e)
  }
}

/** Opens of /q/legacy/<code>: 60 an hour per address and 30 per code (a link is opened a handful of times). */
export async function legacyOpenAllowed(code: string): Promise<boolean> {
  const ip = ipHash(clientIp(await headers()))
  const [byIp, byCode] = await Promise.all([
    hit(`legacy-q-ip:${ip}`, { windowSeconds: 3_600, max: 60 }),
    hit(`legacy-q:${code}`, { windowSeconds: 3_600, max: 30 }),
  ])
  return byIp && byCode
}
