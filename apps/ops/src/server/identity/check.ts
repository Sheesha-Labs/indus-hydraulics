import 'server-only'
import { createHash } from 'node:crypto'
import { structuredCall, type StructuredCallInput, type StructuredResult } from '@indus/ops-ai'
import {
  DETERMINISTIC_CHECK_VERSION,
  IDENTIFIER_KIND_LABEL,
  outboundContentHash,
  runDeterministicCheck,
  type AttachmentContent,
  type CheckDirection,
  type DeterministicResult,
  type Finding,
  type IdentityTerm,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { aiLedger } from '../assistant/ai-ledger'
import { assistantTransport, isAssistantConfigured } from '../assistant/model'
import {
  identifierFindingsSchema,
  identifierUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
  type IdentifierFindings,
} from '../assistant/prompts/identifier-check.v2'
import { factLines } from './fact-lines'
import { clientDenyTerms, supplierDenyTerms } from './facts'

/**
 * The identifier check (S12-T01b, ADR-13): the deterministic scan (ops-core) and the model check (Sonnet 5.5,
 * identifier_check@2 since S37-T05) over one exact outgoing content, stored as an identifier_check_run.
 *
 *   cache      (inputSha256, checkVersion, direction) is unique: the same bytes are checked once.
 *   blocks     any deterministic finding (never overridable: the text must change); any model finding with
 *              severity 'block' (the Owner may override it with a logged reason).
 *   errors     a model that cannot answer (no key, refusal, budget, invalid output) never passes. Such a result is
 *              returned but not stored, so the next attempt runs the model again.
 *   skipped    no protected facts at all (a message with no client and no supplier on record): the deterministic
 *              half alone decides.
 *
 * The send gate (registerIdentifierGate) recomputes the hash from the queued row and its stored attachments and
 * needs a passing or overridden run for exactly that hash.
 */
export const CHECK_VERSION = `${DETERMINISTIC_CHECK_VERSION}+${PROMPT_VERSION}`
export const MODEL_UNAVAILABLE = 'Model check unavailable; retry'
const MAX_ATTACHMENT_TEXT = 40_000
const MAX_BODY = 60_000

export interface CheckAttachment extends AttachmentContent {
  sha256: string
}

export interface CheckContent {
  subject: string
  bodyText: string | null
  bodyHtml: string | null
  to: string[]
  cc: string[]
  attachments: CheckAttachment[]
}

export interface ModelFinding {
  quote: string
  why: string
  severity: 'block' | 'warn'
}

export type ModelVerdict = 'clear' | 'finding' | 'skipped' | 'error'

export interface IdentifierCheckResult {
  /** Null when the result was not stored (a model error). */
  runId: string | null
  direction: CheckDirection
  inputSha256: string
  checkVersion: string
  passed: boolean
  deterministic: Finding[]
  scanned: DeterministicResult['scanned']
  model: { verdict: ModelVerdict; findings: ModelFinding[] }
  overridden: boolean
  /** The sentence shown when it did not pass. */
  reason: string | null
  cached: boolean
}

export const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex')

export function contentHash(c: CheckContent): string {
  return outboundContentHash(
    {
      subject: c.subject,
      bodyText: c.bodyText,
      bodyHtml: c.bodyHtml,
      to: c.to,
      cc: c.cc,
      attachments: c.attachments.map((a) => ({ fileName: a.fileName, sha256: a.sha256 })),
    },
    sha256Hex
  )
}

/** Model-call seam: the eval and the tests pass their own. */
export type ModelCall = (
  args: Omit<StructuredCallInput<IdentifierFindings>, 'ledger' | 'transport'>
) => Promise<StructuredResult<IdentifierFindings>>

/** The production call: the ledger reserves budget first, the transport is the Messages API. */
export const defaultModelCall: ModelCall = (args) =>
  structuredCall({ ...args, ledger: aiLedger, transport: assistantTransport() })

const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()

/** Keep only findings whose quote is really in the content (a model may not invent a quote). */
export function verbatimFindings(found: IdentifierFindings, haystack: string): ModelFinding[] {
  const hay = squash(haystack)
  return found.findings.filter((f) => f.quote.trim().length > 0 && hay.includes(squash(f.quote)))
}

export async function judgeWithModel(
  input: {
    direction: CheckDirection
    facts: readonly string[]
    content: CheckContent
    enquiryId: string | null
  },
  call: ModelCall
): Promise<{ verdict: ModelVerdict; findings: ModelFinding[]; aiCallId: string | null }> {
  if (!input.facts.length) return { verdict: 'skipped', findings: [], aiCallId: null }
  const c = input.content
  const body = [
    c.bodyText ?? '',
    c.bodyHtml && !c.bodyText ? c.bodyHtml.replace(/<[^>]+>/g, ' ') : '',
  ]
    .join('\n')
    .slice(0, MAX_BODY)
  const attachmentText = c.attachments
    .map((a) => a.text ?? '')
    .join('\n---\n')
    .slice(0, MAX_ATTACHMENT_TEXT)
  const fileNames = c.attachments.map((a) => a.fileName)
  let res: StructuredResult<IdentifierFindings>
  try {
    res = await call({
      route: 'identity',
      purpose: 'other',
      system: SYSTEM_PARTS,
      user: identifierUser({
        direction: input.direction,
        facts: input.facts,
        subject: c.subject,
        body,
        fileNames,
        attachmentText,
      }),
      zod: identifierFindingsSchema,
      maxTokens: 2_000,
      promptVersion: PROMPT_VERSION,
      enquiryId: input.enquiryId,
      actionId: null,
    })
  } catch {
    return { verdict: 'error', findings: [], aiCallId: null }
  }
  if (!res.ok) return { verdict: 'error', findings: [], aiCallId: res.callIds[0] ?? null }
  const findings = verbatimFindings(
    res.value,
    [c.subject, body, fileNames.join('\n'), attachmentText].join('\n')
  )
  return {
    verdict: findings.length ? 'finding' : 'clear',
    findings,
    aiCallId: res.callIds[0] ?? null,
  }
}

/** The sentence for a failed check: the first deterministic hit, else the first blocking model finding. */
export function failureReason(
  direction: CheckDirection,
  deterministic: readonly Finding[],
  model: { verdict: ModelVerdict; findings: readonly ModelFinding[] }
): string | null {
  const party =
    direction === 'to_client'
      ? 'Supplier details never go to a client.'
      : 'Client details never go to a supplier.'
  const d = deterministic[0]
  if (d) {
    const where = d.where.replace('_', ' ')
    return `Found a ${IDENTIFIER_KIND_LABEL[d.kind]} (“${d.term}”) in the ${where}. ${party}`
  }
  if (model.verdict === 'error') return MODEL_UNAVAILABLE
  const b = model.findings.find((f) => f.severity === 'block')
  return b ? `“${b.quote}” ${b.why.replace(/\.$/, '')}. ${party}` : null
}

type RunRow = {
  id: string
  passed: boolean
  deterministicFindings: Prisma.JsonValue
  modelVerdict: string
  modelFindings: Prisma.JsonValue
  overrideReason: string | null
}

function fromRow(
  row: RunRow,
  direction: CheckDirection,
  inputSha256: string,
  cached: boolean
): IdentifierCheckResult {
  const deterministic = (row.deterministicFindings ?? []) as unknown as Finding[]
  const model = {
    verdict: row.modelVerdict as ModelVerdict,
    findings: (row.modelFindings ?? []) as unknown as ModelFinding[],
  }
  const overridden = !!row.overrideReason
  return {
    runId: row.id,
    direction,
    inputSha256,
    checkVersion: CHECK_VERSION,
    passed: row.passed || overridden,
    deterministic,
    scanned: [],
    model,
    overridden,
    reason: row.passed || overridden ? null : failureReason(direction, deterministic, model),
    cached,
  }
}

const runSelect = {
  id: true,
  passed: true,
  deterministicFindings: true,
  modelVerdict: true,
  modelFindings: true,
  overrideReason: true,
} satisfies Prisma.IdentifierCheckRunSelect

export interface RunCheckInput {
  direction: CheckDirection
  enquiryId: string | null
  subjectType?: $Enums.RecordType | null
  subjectId?: string | null
  content: CheckContent
  /** The recipient company, when it is itself a client: its own name is not a leak to itself. */
  exemptCompanyId?: string | null
}

export async function runIdentifierCheck(
  input: RunCheckInput,
  deps: { model?: ModelCall; deny?: { terms: IdentityTerm[]; facts: string[] } } = {}
): Promise<IdentifierCheckResult> {
  const inputSha256 = contentHash(input.content)
  const existing = await opsDb.identifierCheckRun.findUnique({
    where: {
      inputSha256_checkVersion_direction: {
        inputSha256,
        checkVersion: CHECK_VERSION,
        direction: input.direction,
      },
    },
    select: runSelect,
  })
  if (existing) return fromRow(existing, input.direction, inputSha256, true)

  let deny = deps.deny
  if (!deny) {
    if (input.direction === 'to_client') {
      const s = input.enquiryId ? await supplierDenyTerms(input.enquiryId) : null
      deny = { terms: s?.terms ?? [], facts: s ? factLines('to_client', s.facts) : [] }
    } else {
      const c = await clientDenyTerms(input.enquiryId, {
        exemptCompanyId: input.exemptCompanyId ?? null,
      })
      deny = { terms: c.terms, facts: factLines(input.direction, c.facts) }
    }
  }
  const c = input.content
  const det = runDeterministicCheck({
    direction: input.direction,
    deny: deny.terms,
    surfaces: {
      subject: c.subject,
      ...(c.bodyText !== null ? { bodyText: c.bodyText } : {}),
      ...(c.bodyHtml !== null ? { bodyHtml: c.bodyHtml } : {}),
      to: c.to,
      cc: c.cc,
      attachments: c.attachments.map(({ sha256: _sha, ...a }) => a),
    },
  })

  const call: ModelCall | null = deps.model ?? (isAssistantConfigured() ? defaultModelCall : null)
  const model = call
    ? await judgeWithModel(
        { direction: input.direction, facts: deny.facts, content: c, enquiryId: input.enquiryId },
        call
      )
    : deny.facts.length
      ? { verdict: 'error' as const, findings: [], aiCallId: null }
      : { verdict: 'skipped' as const, findings: [], aiCallId: null }

  const passed =
    det.passed && model.verdict !== 'error' && !model.findings.some((f) => f.severity === 'block')
  const result: IdentifierCheckResult = {
    runId: null,
    direction: input.direction,
    inputSha256,
    checkVersion: CHECK_VERSION,
    passed,
    deterministic: det.findings,
    scanned: det.scanned,
    model: { verdict: model.verdict, findings: model.findings },
    overridden: false,
    reason: passed ? null : failureReason(input.direction, det.findings, model),
    cached: false,
  }
  if (model.verdict === 'error') return result

  try {
    const row = await opsDb.identifierCheckRun.create({
      data: {
        direction: input.direction,
        subjectType: input.subjectType ?? null,
        subjectId: input.subjectId ?? null,
        enquiryId: input.enquiryId,
        inputSha256,
        checkVersion: CHECK_VERSION,
        deterministicFindings: det.findings as unknown as Prisma.InputJsonValue,
        modelVerdict: model.verdict,
        modelFindings: model.findings as unknown as Prisma.InputJsonValue,
        aiCallId: model.aiCallId,
        passed,
      },
      select: { id: true },
    })
    return { ...result, runId: row.id }
  } catch (e) {
    // A concurrent check of the same bytes won the insert: use its row.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const won = await opsDb.identifierCheckRun.findUnique({
        where: {
          inputSha256_checkVersion_direction: {
            inputSha256,
            checkVersion: CHECK_VERSION,
            direction: input.direction,
          },
        },
        select: runSelect,
      })
      if (won) return fromRow(won, input.direction, inputSha256, true)
    }
    throw e
  }
}

/** What outbound_email.identifierCheck stores (and the gate compares). */
export function storedCheck(r: IdentifierCheckResult, at = new Date()) {
  return { runId: r.runId, inputSha256: r.inputSha256, passed: r.passed, at: at.toISOString() }
}

/** The run that covers exactly these bytes, if any. */
export async function runFor(
  inputSha256: string,
  direction: CheckDirection
): Promise<{ id: string; passed: boolean; overridden: boolean } | null> {
  const row = await opsDb.identifierCheckRun.findUnique({
    where: {
      inputSha256_checkVersion_direction: { inputSha256, checkVersion: CHECK_VERSION, direction },
    },
    select: { id: true, passed: true, overrideReason: true },
  })
  return row ? { id: row.id, passed: row.passed, overridden: !!row.overrideReason } : null
}
