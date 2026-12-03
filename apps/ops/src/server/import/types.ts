import type { $Enums, Prisma } from '@indus/ops-db'
import type { ImportConfidence, StageKey } from '@indus/ops-core'

/**
 * History import engine types (S20-T02a). A stage handler reads one page of its sources from a stored cursor and
 * writes candidates; a materialiser turns an accepted candidate into live records through the owning domain
 * service. Both are registered by the sources (T02b) and the review materialisers (T05, T06).
 */
export type ImportSource = $Enums.ImportSource
export type ImportEntity = $Enums.ImportEntity
export type Tx = Prisma.TransactionClient

export interface StageJob {
  id: string
  kind: string
  sources: ImportSource[]
  monthsBack: number
  exclusions: unknown
  parentJobId: string | null
  startedAt: Date | null
  startedById: string | null
}

export interface StagePageInput {
  job: StageJob
  stage: { key: StageKey; done: number; total: number | null }
  cursor: Record<string, unknown> | null
}

export interface StagePageResult {
  /** Items handled so far in this stage (cumulative). */
  done: number
  total: number | null
  cursor: Record<string, unknown> | null
  /** The stage has nothing left to read. */
  finished: boolean
  /** Counters to add to the job (clients found, threads skipped …). */
  counters?: Record<string, number>
  /** A Message Batch was submitted: the stage resumes when it ends. */
  waitForBatch?: string
  /** The stage cannot continue (Zoho disconnected, mailbox disconnected): it pauses with this reason. */
  blocked?: 'zoho' | 'mailbox'
  /** Nothing to read yet (the mailbox backfill is still running, Zoho's daily allowance is spent): wait. */
  waitMs?: number
}

export type StageHandler = (input: StagePageInput) => Promise<StagePageResult>

export interface CandidateInput {
  jobId: string
  entity: ImportEntity
  sourceSystem: ImportSource
  sourceKey: string
  payload: Prisma.InputJsonValue
  evidence?: Prisma.InputJsonValue
  flags?: Prisma.InputJsonValue
  confidence: ImportConfidence
}

export interface MaterialisedRecord {
  recordType: $Enums.RecordType
  recordId: string
  /** The source key the record is recorded under (defaults to the candidate's). */
  sourceKey?: string
  /** The record already existed (linked, merged into): it is the candidate's target but never undone. */
  existing?: true
}

export interface MaterialiseContext {
  jobId: string
  userId: string
  /** The person's explicit choice for a Likely or Unsure candidate (an interpretation, a merge target). */
  choice?: Record<string, unknown> | null
}

export type Materialiser = (
  tx: Tx,
  candidate: {
    id: string
    entity: ImportEntity
    sourceSystem: ImportSource
    sourceKey: string
    payload: Prisma.JsonValue
    confidence: ImportConfidence
    mergeWithId: string | null
  },
  ctx: MaterialiseContext
) => Promise<MaterialisedRecord[]>
