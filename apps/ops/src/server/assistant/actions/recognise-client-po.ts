import 'server-only'
import {
  markSubmissionProcessed,
  portalCardFacts,
  type PortalCardFacts,
} from '../../client-portal/cards'
import { registerAction } from '../registry'
import type { ActionDefinition, ActionRequest, Check, ProposalDraft } from '../types'

/**
 * Action #24 recognise client PO (catalogue key `recognise_client_po`). S18-T03 builds its client-portal half, two
 * deterministic cards chosen by the request's sourceVersion (no model, no new action):
 *
 *   portal-accept:<submissionId>   "PO arrives": the client accepted the quotation online, with or without a PO; the
 *                                  card checks the PO number, the file type and a total the client typed, and Open
 *                                  goes to the quotation with the PO (the PO check itself is S22, board 69)
 *   portal-changes:<submissionId>  "Client reply": a change request from the online quotation (lines, message,
 *                                  files), shown in the client's thread as a reply (#2's family, kept here because
 *                                  #2 lands in the Unsure pile, not Review)
 *
 * S22 adds the mail half (a PO arriving by email). A person always sees these cards whatever the level: a client's
 * online acceptance is not an order until a person has checked the PO.
 */
type Mode = 'accept' | 'changes'

function modeOf(sv: ActionRequest['sourceVersion']): { mode: Mode; submissionId: string } {
  const m = /^portal-(accept|changes):([0-9a-f-]{36})$/i.exec(String(sv))
  if (!m) throw new Error('recognise_client_po: the mail half arrives in S22')
  return { mode: m[1] as Mode, submissionId: m[2]! }
}

const WHEN = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const when = (iso: string) => WHEN.format(new Date(iso)).replace('Sept', 'Sep').replace(',', '')

export interface PortalCardPreview {
  kind: 'client_portal'
  /** The card's type chip: "PO arrives" or "Client reply" (board 229). */
  label: string
  href: string
  facts: { label: string; value: string }[]
  message: string | null
}

function hrefOf(f: PortalCardFacts): string {
  return f.enquiryRef ? `/enquiries/${f.enquiryRef}/quotation` : '/review'
}

const definition: ActionDefinition<PortalCardFacts, PortalCardFacts> = {
  key: 'recognise_client_po',
  group: 'orders',
  aiPurpose: 'other',
  external: false,
  concurrencyGroup: 'orders',
  surface: 'review',
  alwaysAsk: {
    guardrail: 'client_portal',
    reason:
      'An online acceptance or change request is read by a person before anything else happens',
  },

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const { submissionId } = modeOf(request.sourceVersion)
    const facts = await portalCardFacts(submissionId, request.subjectId)
    return { input: facts, versions: { submission: submissionId, status: facts.status } }
  },

  async propose(input) {
    return {
      ok: true,
      out: input,
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out) {
    const checks: Check[] =
      out.mode === 'accept'
        ? [
            out.poNumber
              ? { label: `PO number ${out.poNumber}`, status: 'pass' }
              : { label: 'No PO number yet', status: 'warn', detail: 'PO to follow' },
            out.poFile
              ? {
                  label: `PO file is a ${out.poFile.mime === 'application/pdf' ? 'PDF' : 'picture'}`,
                  status: 'pass',
                }
              : { label: 'No PO file attached', status: 'warn' },
            {
              label: out.quotationTotal
                ? `Quotation total ${out.currency ?? ''} ${out.quotationTotal}`.replace(/\s+/g, ' ')
                : 'Quotation total not stated',
              status: 'pass',
            },
          ]
        : [
            out.lines.length
              ? { label: `Lines ${out.lines.join(', ')} named`, status: 'pass' }
              : { label: 'No line named', status: 'warn' },
            {
              label: `${out.files.length} file${out.files.length === 1 ? '' : 's'} attached`,
              status: 'pass',
            },
          ]
    return { out, checks, confidence: 'sure' }
  },

  toProposal(v): ProposalDraft {
    const f = v.out
    const who = [f.name, f.role].filter(Boolean).join(', ')
    const preview: PortalCardPreview =
      f.mode === 'accept'
        ? {
            kind: 'client_portal',
            label: 'PO arrives',
            href: hrefOf(f),
            facts: [
              { label: 'Accepted by', value: `${who || 'the client'} · ${when(f.at)}` },
              { label: 'PO', value: f.poToFollow ? 'To follow' : (f.poNumber ?? 'No number') },
              ...(f.poFile ? [{ label: 'PO file', value: f.poFile.name }] : []),
              ...(f.email ? [{ label: 'Email', value: f.email }] : []),
            ],
            message: f.message,
          }
        : {
            kind: 'client_portal',
            label: 'Client reply',
            href: hrefOf(f),
            facts: [
              { label: 'Lines', value: f.lines.length ? f.lines.join(', ') : 'None chosen' },
              ...(f.files.length ? [{ label: 'Files', value: f.files.join(', ') }] : []),
            ],
            message: f.message,
          }
    const number = f.quotationNumber ?? 'the quotation'
    return f.mode === 'accept'
      ? {
          headline: f.poToFollow
            ? `${f.client} accepted ${number} online · PO to follow`
            : `${f.client} accepted ${number} online · ${f.poNumber ?? 'PO'} attached`,
          reasons: [
            {
              text: `Accepted by ${who || 'the client'}, ${when(f.at)}. Goes to the PO check (board 69).`,
            },
          ],
          preview: preview as never,
          checks: v.checks,
          confidence: v.confidence,
          onApproveText: 'the acceptance is marked read; open the quotation for its PO.',
        }
      : {
          headline: f.lines.length
            ? `Change request on line${f.lines.length === 1 ? '' : 's'} ${f.lines.join(' and ')} from the online quotation`
            : 'Change request from the online quotation',
          reasons: [{ text: 'Shown in the client thread as a reply, with the message and files.' }],
          preview: preview as never,
          checks: v.checks,
          confidence: v.confidence,
          onApproveText: 'the change request is marked read; reply from the client thread.',
        }
  },

  async effect(tx, v) {
    await markSubmissionProcessed(tx, v.out.submissionId, new Date())
    return {
      note: v.out.mode === 'accept' ? 'Online acceptance read' : 'Change request read',
      undoable: false,
    }
  },

  async currentVersions(request) {
    const { submissionId } = modeOf(request.sourceVersion)
    const f = await portalCardFacts(submissionId, request.subjectId)
    return { submission: submissionId, status: f.status === 'received' ? 'received' : f.status }
  },
}

registerAction(definition)
export default definition
