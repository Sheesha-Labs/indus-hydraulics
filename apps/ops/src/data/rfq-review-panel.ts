import 'server-only'
import { shortlistForGroup, type DocumentData, type Letterhead, type RfqSendPlan } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access'
import { gatherShortlistInputs } from '../server/sourcing/shortlist'
import { getRfqDraftView, type CheckRow } from './rfq-draft'
import { getRfqPreview } from './rfq-preview'

/**
 * Board 105 · the Send supplier RFQs card in Review (S12-T06): the side panel's data. One tab per supplier with the
 * email exactly as it will go and its identifier check by category, the A4 RFQ once, whether the RFQ wording still
 * awaits the Owner's sign-off, and the suppliers that could be added (relevant to the group, not on the RFQ, with
 * why one cannot be when it cannot).
 */
export interface PanelTab {
  recipientId: string
  supplierId: string
  supplier: string
  short: string
  draft: {
    subject: string
    from: { name: string; address: string }
    to: string
    cc: string
    attachments: string[]
    bodyText: string
  } | null
  opener: string | null
  rows: CheckRow[]
  checked: boolean
  passed: boolean
  editHref: string
}

export interface SendRfqsPanel {
  rfqId: string
  rfqRef: string
  enquiryRef: string
  enquiryId: string
  tabs: PanelTab[]
  doc: { data: DocumentData; letterhead: Letterhead } | null
  previewHref: string
  linesBlock: string
  lines: Array<{ position: number; internalRef: string; partNo: string | null; description: string; qty: string; make: string }>
  awaitingSignoff: boolean
  candidates: Array<{ supplierId: string; name: string; disabled: string | null }>
  canEdit: boolean
}

export async function getSendRfqsPanel(
  plan: RfqSendPlan,
  user: Pick<OpsUser, 'id' | 'role' | 'canSeeMargins' | 'canSendSupplierMail'>
): Promise<SendRfqsPanel | null> {
  const preview = await getRfqPreview(plan.enquiryRef, plan.rfqRef, null, user)
  if (!preview) return null
  const base = `/enquiries/${plan.enquiryRef}/rfqs/${plan.rfqRef}`
  const tabs: PanelTab[] = []
  for (const r of preview.draft.recipients) {
    const v =
      r.id === preview.draft.current?.recipientId
        ? preview.draft
        : await getRfqDraftView(plan.enquiryRef, plan.rfqRef, r.supplierId, user)
    const c = v?.current ?? null
    tabs.push({
      recipientId: r.id,
      supplierId: r.supplierId,
      supplier: r.name,
      short: r.short,
      draft: c?.draft
        ? {
            subject: c.draft.subject,
            from: c.draft.from,
            to: c.draft.to,
            cc: c.draft.cc,
            attachments: c.draft.attachments,
            bodyText: c.draft.bodyText,
          }
        : null,
      opener: c && !c.opener.generic ? c.opener.sentence : null,
      rows: c?.check.rows ?? [],
      checked: !!c?.check.ran,
      passed: !!c?.check.passed,
      editHref: `${base}?supplier=${r.supplierId}`,
    })
  }

  // Suppliers that could be added: relevant to this group, not already asked.
  const inputs = await gatherShortlistInputs(plan.enquiryId)
  const group = await opsDb.supplierRfq.findUnique({ where: { id: plan.rfqId }, select: { tradeGroupId: true } })
  const need = inputs.groups.find((g) => g.groupId === group?.tradeGroupId)?.need
  const on = new Set(preview.draft.recipients.map((r) => r.supplierId))
  // Best first by the shortlist score; the excluded (blocked, no verified contact) after, disabled with why.
  const candidates = need
    ? (() => {
        const s = shortlistForGroup(
          inputs.candidates.filter((c) => !on.has(c.supplierId)),
          need,
          100
        )
        return [
          ...s.picked.map((p) => ({ supplierId: p.supplierId, name: p.name, disabled: null })),
          ...s.excluded.map((x) => ({
            supplierId: x.supplierId,
            name: x.name,
            disabled: x.reason.startsWith('Blocked') ? 'Blocked' : 'No verified contact',
          })),
        ]
      })()
    : []

  return {
    rfqId: plan.rfqId,
    rfqRef: plan.rfqRef,
    enquiryRef: plan.enquiryRef,
    enquiryId: plan.enquiryId,
    tabs,
    doc: preview.doc,
    previewHref: base,
    linesBlock: preview.draft.linesBlock,
    lines: preview.draft.lines,
    awaitingSignoff: preview.draft.templateAwaitingSignoff,
    candidates,
    canEdit: preview.draft.canEdit,
  }
}
