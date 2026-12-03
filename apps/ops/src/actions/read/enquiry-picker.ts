'use server'

import { err, ok, type Result } from '@indus/ops-core'
import { z } from 'zod'
import { enquiryByRef } from '../../data/link-move-merge'
import { requireOpsUser } from '../../lib/access'
import { SAFE_MESSAGES, safeMessage } from '../../lib/safe-message'

/** Board 210's record picker: an enquiry by its reference (merged ones are not offered). */
export async function pickEnquiry(
  ref: string
): Promise<Result<{ id: string; ref: string; clientName: string | null } | null>> {
  const parsed = z.string().trim().min(5).max(40).safeParse(ref)
  if (!parsed.success) return err(SAFE_MESSAGES.invalid)
  try {
    await requireOpsUser()
    return ok(await enquiryByRef(parsed.data))
  } catch (e) {
    return err(safeMessage(e))
  }
}
