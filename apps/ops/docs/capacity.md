# Capacity and connection budget (S37-T02)

ADR-04 gives Indus Operations at most **15** connections as `ops_app` through the shared Supavisor pooler, and Ops
load must never starve the storefront. This file records the list-screen query review on a two-year volume seed,
the indexes it added, the load harness, the local load run (Stage A), the production checklist (Stage B), the
Inngest concurrency check and the compute decision. Neutral data only; no literals from production.

## Volume seed

`packages/ops-db/src/seed-volume.ts` (local only; refuses any non-local `DATABASE_URL`, no override). Run on a copy
of the local database (`ops_volume`), on top of the existing fixtures:

| Rows | Seeded | In the copy after seeding |
|---|---|---|
| enquiries | 6,000 | 6,117 |
| enquiry lines | 60,000 | 73,573 |
| supplier RFQ recipients | 25,000 | 27,869 |
| supplier quotes | 12,000 | 13,469 |
| quotations | 4,000 | 4,882 |
| orders | 900 | 1,347 |
| mail messages (2 mailboxes) | 80,000 | 82,825 |
| activity events | 150,000 | 173,409 |
| assistant actions | 60,000 | 73,417 |
| AI calls | 30,000 | 30,274 |

Idempotent (a second run adds nothing), 500-row batches, one transaction each.

## Query review

Method: `apps/ops/src/data/capacity.volume.test.ts` (opt-in, `OPS_VOLUME_DATABASE_URL`) calls each screen's loader
with a first visit's parameters between two marker statements, on a database with `auto_explain` (ANALYZE,
BUFFERS, JSON) and **`jit = off`, as in production**. `scripts/ops-load/explain-report.ts` attributes the logged
plans to screens.

> With JIT on (the local Postgres default) the Enquiries list took ~300 ms, 207 ms of it JIT compilation.
> Production has `jit = off` (checked read-only), so the numbers below are taken with JIT off.

"Statements" counts SQL statements: Prisma issues one per relation it loads, so a single `findMany` with
`include` can be several. The ≤ 2 rule is about reads a page asks for; screens above 2 are listed as follow-ups.

| Screen | Statements | Before (ms) | After (ms) | Worst node before | Seq scans > 10k rows (after) |
|---|---|---|---|---|---|
| Enquiries, table | 2 | 67.3 | 66.3 | Nested Loop over the pipeline view's laterals · 6,117 rows | — |
| Enquiries, board | 2 | 67.5 | 68.7 | Nested Loop · 6,068 rows | — |
| Quotations | 6 | 1.7 | 1.7 | Aggregate · 13 rows | — |
| Orders | 6 | 0.5 | 0.5 | Index Scan `order_stage_idx` | — |
| Suppliers | 3 | 6.9 | 6.3 | Sort · 3,413 rows | — |
| Clients | 2 | 13.4 | 13.8 | Nested Loop · 482 rows | — |
| Parts | 3 | 6.7 | 6.5 | Sort · 51 rows | — |
| **Review** | 9 | **9.6** (140 with the send branch) | **2.3** | **Seq Scan on assistant_action, 73,417 rows** | — |
| Today | 32 | 21.3 | 21.3 | Aggregate of line counts | enquiry_line (60,314; Prisma `_count`) |
| **Assistant log** | 2 | **197.8** | **53.7** | **Seq Scan on activity_event, 173,410 rows** | assistant_action (73,417; hash join in the view) |
| Mail, sales folder | 5 | 0.9 | 0.4 | Nested Loop · 51 rows | — |
| Mail, folder counts | 4 | 0.9 | 0.7 | Index Scan `mail_message_mailboxId_receivedAt_idx` | — |
| Search, reference | 2 | 0.4 | 0.4 | Bitmap Index Scan `search_document_refs_trgm` | — |
| Search, words | 2 | 0.0 | 0.1 | Bitmap Index Scan | — |
| Search, emails | 1 | 0.0 | 0.0 | Bitmap Index Scan `mail_message_tsv_gin` | — |
| Tasks | 7 | 0.6 | 0.6 | Seq Scan on user · 62 rows | — |
| Enquiry cockpit | 12 | 0.7 | 0.7 | Bitmap Index Scan | — |

Review "before" with the send branch: the Done-today query's `EXISTS (outbound_email …)` ran a bitmap scan per
candidate row (140 ms) until `outbound_email_action_idx`.

### Production, top ops_app statements (pg_stat_statements, 2026-12-04, read-only, normalised)

| Total ms | Calls | Mean ms | Statement |
|---|---|---|---|
| 20,775 | 3,987 | 5.21 | `INSERT INTO ops.mail_message …` (search vector trigger) |
| 4,461 | 6,584 | 0.68 | `INSERT INTO ops.mail_attachment …` |
| 3,144 | 3,439 | 0.91 | `UPDATE ops.mail_message SET bodyHtmlFileId …` |
| 2,904 | 10,538 | 0.28 | `SELECT stored_file.id WHERE bucket, sha256, path LIKE …` |
| 2,807 | 6,440 | 0.44 | `INSERT INTO ops.stored_file …` |
| 1,929 | 2,138 | 0.90 | `INSERT INTO ops.mail_thread …` |
| 1,814 | 2,482 | 0.73 | `SELECT mail_message.id WHERE threadId, id <> … ORDER BY id` |
| **1,579** | **10** | **157.92** | **`SELECT … FROM mail_message WHERE direction, origin, receivedAt >=, classification IN (…) ORDER BY receivedAt DESC` (Today › Came in)** |
| 981 | 3,987 | 0.25 | `SELECT mail_thread.id WHERE mailboxId, gmailThreadId` |
| 820 | 13,509 | 0.06 | `UPDATE mailbox_sync_state SET lastPushAt …` |
| 780 | 1,744 | 0.45 | `UPDATE mail_thread SET lastMessageAt …` |
| 634 | 8,834 | 0.07 | `INSERT INTO mailbox_sync_state … ON CONFLICT …` |
| 611 | 26,357 | 0.02 | `SELECT mailbox.id, status, accessTokenEnc …` |
| 585 | 542 | 1.08 | `SELECT ops.ai_budget_release_stale(…)` |
| 442 | 14,401 | 0.03 | `SELECT gmail_label.id WHERE mailboxId, name LIKE …` |
| 429 | 1,543 | 0.28 | `INSERT INTO settings_entry … ON CONFLICT …` |
| 395 | 234,633 | 0.00 | `DEALLOCATE ALL` |
| 379 | 14,407 | 0.03 | `SELECT mailbox_sync_state …` |
| 377 | 5,567 | 0.07 | `INSERT INTO mailbox_sync_state …` |
| 364 | 5,946 | 0.06 | `UPDATE mailbox_sync_state SET lagSeconds …` |
| 345 | 14,401 | 0.02 | `SELECT mailbox.id, status, pausedAt …` |
| 328 | 14,897 | 0.02 | `SELECT assistant_state …` |
| 320 | 14,425 | 0.02 | `SELECT mailbox_sync_state.mailboxId, historyId …` |
| 306 | 14,404 | 0.02 | `SELECT mailbox.id WHERE address …` |
| 272 | 234,628 | 0.00 | `COMMIT` |

Everything is sub-millisecond except the backfill writes (expected) and Today › Came in, which gets its own index.

## Indexes added

`packages/ops-db/migrations/202612040939_ops_s37_indexes.sql`, all `CREATE INDEX CONCURRENTLY IF NOT EXISTS`,
applied with `psql -v ON_ERROR_STOP=1 -f` (statement by statement), each mirrored in `schema.prisma` by map name:

| Index | Serves |
|---|---|
| `assistant_action_decided_by_idx` (`decidedById`, `decidedAt DESC`) WHERE `decidedAt IS NOT NULL` | Review › Done today |
| `outbound_email_action_idx` (`actionId`) WHERE `actionId IS NOT NULL` | Review › Done today (failed or unknown sends) |
| `assistant_action_event_user_at_idx` (`at`) WHERE `actorKind = 'user'` | Assistant log, decisions |
| `activity_event_user_manual_at_idx` (`at`) WHERE `actionId IS NULL AND actorKind = 'user'` | Assistant log, a person's own edits |
| `mail_message_live_inbound_received_idx` (`receivedAt DESC`) WHERE inbound and live | Today › Came in, Mail not-business, pipeline backlog |

`select indexrelid::regclass from pg_index where not indisvalid;` is empty locally after each apply.

### Accepted, with reasons

- **Enquiries list (66 ms at 6,000 enquiries).** `enquiry_pipeline_v` computes the line counts, latest quotation
  and first order for every enquiry before sorting by deadline; no index removes that. Linear in enquiries: about
  130 ms at four years. Follow-up: page the enquiry ids first (sort and limit on `enquiry`), then join the laterals
  for the 50 rows (a view change, its own task).
- **Assistant log (54 ms).** The view hash-joins `assistant_action` once (73k rows read in about 2 ms); fine at
  this scale.
- **Today (32 statements, 21 ms).** Today is a set of providers, one small query each; the 60k-row read is
  Prisma's `_count` of lines for new enquiries (5 ms). Follow-up: a single count query for the new-enquiry card.
- **Statement counts above 2** (Quotations, Orders, Review, Tasks, the cockpit): Prisma relation loads; each is
  under 3 ms here. Recorded rather than rewritten.

## Load harness (not in CI)

| File | What it does |
|---|---|
| `apps/ops/load/auth-state.ts` | Headed browser; the person signs in themselves; storage state to `$OPS_LOAD_STATE_DIR/<label>.json` (outside the repo, mode 600). `--local-test-email` (localhost only) uses the e2e test provider for Stage A. |
| `apps/ops/load/journeys.ts` | Owner and Helper journeys, read-only: every click through `safeClick`, which refuses a mutating name (`load/guard.ts`, tested in `src/lib/load-guard.test.ts`). |
| `apps/ops/load/two-users.ts` | Both journeys in loops for `--minutes`, 3–8 s think time; the UI's own live-count polling runs as normal. |
| `apps/ops/load/mail-burst.ts` | `[ops load test] <n>` emails from the drill mailbox to an Indus mailbox only (`load/burst-guard.ts`, at most 50), through the Gmail client allow-list. |
| `scripts/ops-load/sample-connections.sh` | Every 5 s: ops_app total, active, idle in transaction, all clients, max_connections (read-only). |
| `scripts/ops-load/storefront-probe.sh` | Every 10 s: 20 storefront URLs (paths from the sitemap), status and time. |
| `scripts/ops-load/report.ts` | Peak and p95 connections; storefront errors and p95 before, during and after. |
| `scripts/ops-load/explain-report.ts` | The query-review table from an auto_explain log. |

## Stage A (local, 2026-12-04)

Local Postgres with the production role limits, `next dev` on the volume copy (`jit = off`), the Inngest dev
server and its crons connected, three extra connections held by another role for 10 minutes (storefront
pressure, `hold-connections.ts`), and `two-users.ts` for 10 minutes.

| Measure | Result |
|---|---|
| Journeys | Owner 4 loops, Helper 15 loops, 0 errors |
| `ops_app` connections | peak **1**, p95 1 (130 samples, 0 failed) |
| All client backends | peak 6 of `max_connections` 100 |
| Idle in transaction | peak 1 |
| P2024 / statement timeouts | 0 / 0 (dev server log) |

One Node process holds one connection (`connection_limit=1`), so locally every request and every Inngest step
shares it: Stage A proves the reads finish and nothing waits on the pool, not the fan-out. On Vercel each
concurrently running function instance holds its own connection; that peak is what Stage B measures.

Not run in Stage A: the 200-message synthetic mail burst through the fake Gmail transport and a history-import
job over the volume seed at the same time (the import's own S20 tests cover its batching and pooler back-off).

## Stage B (production) — checklist for Ayush

Run only in a quiet window KB approves: no hosted build in flight, no storefront deploy or IndexNow burst in the
last hour. Claude does not run anything against production for this stage.

1. `npx vercel api "/v6/deployments?state=BUILDING,QUEUED,INITIALIZING&limit=5"` shows no deployments.
2. `export OPS_LOAD_STATE_DIR="$HOME/.config/indus/ops-load"; mkdir -p "$OPS_LOAD_STATE_DIR"; chmod 700 "$OPS_LOAD_STATE_DIR"`
3. `(cd apps/ops && bun load/auth-state.ts --base https://operations.indushydraulics.com --label kb)` (KB signs in),
   then the same with `--label ab` (AB signs in).
4. In three terminals: `scripts/ops-load/sample-connections.sh "$OPS_MIGRATION_URL" 2400 > ~/scratch/b-conn.csv`,
   `scripts/ops-load/storefront-probe.sh 2400 > ~/scratch/b-store.csv`, and
   `(cd apps/ops && bun load/two-users.ts --base https://operations.indushydraulics.com --minutes 30)`.
5. After five minutes: `(cd apps/ops && bun --conditions=react-server load/mail-burst.ts --from <drill mailbox> --to <purchase mailbox> --count 30)`.
6. From Settings (Owner): a one-month backfill re-scan of the purchase mailbox and a Zoho reconcile, if connected.
7. `bun scripts/ops-load/report.ts ~/scratch/b-conn.csv ~/scratch/b-store.csv --window <start>,<end>`; paste the
   output below. Pass: ops_app peak ≤ 15, zero P2024 in Sentry and the Vercel logs, storefront errors 0 and no
   p95 step during the window.
8. `rm -rf "$OPS_LOAD_STATE_DIR"` (the session states).

Stage B results: _not run yet._

## Inngest concurrency

Declared: lanes live 2 + bulk 1 + house 1 = 4, plus the website reserve 1 = **5**, equal to the plan cap of 5
concurrent steps (`OPS_INNGEST_CONCURRENCY_CAP`, account-wide on the free plan; `concurrency.test.ts` passes,
86 functions, every one in exactly one lane). Observed: the local dev server does not enforce the account cap, so
the peak is read from the Inngest dashboard during Stage B.

## Compute decision

Production snapshot (2026-12-04, read-only): 15 client backends of `max_connections` 60, `ops_app` 1. Ops' own
peak by construction is its concurrent Vercel instances (each holds at most one connection, `connection_limit=1`)
plus the Inngest lanes (4), well under 15; locally Stage A never exceeded the figure above.

**Recommendation for KB:** no compute upgrade for launch. The pooler failures so far came from storefront build
and IndexNow bursts and from an uncached storefront query, not from Ops; Ops' indexes now keep its slowest
production statement below a few milliseconds. Re-decide after Stage B, or if `/api/health` reports `ops_app`
above 12 more than once a week, or after the history import (the largest bulk read).

KB's decision: _awaiting_.
