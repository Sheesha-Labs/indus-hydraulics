import 'server-only'
import { opsDb } from '@indus/ops-db'
import { env } from '../../lib/env'
import { getSetting } from '../settings/get'

/**
 * Client-document link secret rotation (S34-T06, ADR-16). Links verify with the current secret and, while it is
 * set, the previous one. After a rotation the live links created before it still need the previous secret until
 * they expire; this says how many and until when, so the previous secret is dropped only when it is safe.
 */
export interface DocTokenRotation {
  previousConfigured: boolean
  rotatedAt: string | null
  linksSignedWithPrevious: number
  safeToDropPreviousAfter: string | null
}

export async function docTokenRotationStatus(now = new Date()): Promise<DocTokenRotation> {
  const e = env()
  const rotatedAt = (await getSetting('security.doc_token_rotated_at')).at
  if (!rotatedAt)
    return {
      previousConfigured: Boolean(e.OPS_DOC_TOKEN_SECRET_PREVIOUS),
      rotatedAt: null,
      linksSignedWithPrevious: 0,
      safeToDropPreviousAfter: null,
    }
  const at = new Date(`${rotatedAt}T00:00:00+04:00`)
  const agg = await opsDb.shareLink.aggregate({
    where: { createdAt: { lt: at }, expiresAt: { gt: now }, status: 'active' },
    _count: { _all: true },
    _max: { expiresAt: true },
  })
  return {
    previousConfigured: Boolean(e.OPS_DOC_TOKEN_SECRET_PREVIOUS),
    rotatedAt,
    linksSignedWithPrevious: agg._count._all,
    safeToDropPreviousAfter: agg._max.expiresAt?.toISOString() ?? null,
  }
}
