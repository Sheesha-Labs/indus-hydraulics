/**
 * The Inngest concurrency budget (ADR-04; docs/infra-decisions.md §1).
 *
 * The plan is Pro since 2026-12-05: 100 concurrent steps, ACCOUNT-WIDE, shared with the website's own Inngest
 * jobs (it was the free plan's 5 until then). Ops does not give each function its own slots. Every Ops function
 * runs in one of three shared lanes: an environment-scoped concurrency key that all functions of the lane queue
 * on together, so Ops as a whole never runs more than the lanes' sum at once.
 *
 *   live   3   reading new mail, the send queue, connect / reconnect: what a person waits for
 *   bulk   6   the past-mail import, the history import and the delete-everything purge: never blocks live mail
 *               (3 until 2026-12-06: a 3-month import fetched ~330 messages an hour, a day and a half for 13k)
 *   house  2   crons: heartbeat, safety poll, watch renewal, health, send reconcile
 *
 * The lanes are no longer capped by the plan but by the database: every running step holds one `ops_app`
 * connection (connection_limit=1) and `ops_app` allows 15, with people's page requests and /api/health beside
 * the jobs. OPS_JOB_CONNECTION_BUDGET keeps the lanes' sum at 11 so 4 stay for requests (two people use Ops; the pool
 * is Supavisor in transaction mode, so a step holds its server connection only while a query or transaction runs).
 * `concurrency.test.ts` checks every function sits in exactly one lane and that the lanes fit both limits.
 */
export const OPS_INNGEST_CONCURRENCY_CAP = 100

/** ops_app connections the lanes may hold at once (CONNECTION LIMIT 15, less requests and health). */
export const OPS_JOB_CONNECTION_BUDGET = 11

/** Slots left for the website's jobs on the shared account. */
export const WEBSITE_RESERVE = 1

export const OPS_LANES = { live: 3, bulk: 6, house: 2 } as const

export type OpsLane = keyof typeof OPS_LANES

/** The CEL key of a lane: a constant string, so every function in the lane shares one queue. */
export function laneKey(lane: OpsLane): string {
  return `"ops-${lane}"`
}

/** The lane's concurrency constraint, scoped to the Inngest environment (a preview never takes production's). */
export function laneConcurrency(lane: OpsLane): { scope: 'env'; key: string; limit: number } {
  return { scope: 'env', key: laneKey(lane), limit: OPS_LANES[lane] }
}
