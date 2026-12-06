# Infrastructure decisions (S00-T04)

Facts that size later sprints, and the hosted pieces as built. Each is read from a dashboard and recorded here with the date and who
recorded it. No secrets, keys or connection strings belong in this file.

## 1. Inngest concurrency cap

Whether the plan's concurrency limit applies per function or to the whole account, and its value.

- Consequence: `OPS_INNGEST_CONCURRENCY_CAP` in `src/inngest/plan.ts` must equal the cap available to Ops.
  `concurrency.test.ts` fails if the Ops functions together exceed it. If the cap is account-wide and shared with
  the website, upgrade the plan before mail goes live (S04 gate, 10-architecture Appendix I #7).

| Recorded value | Date | By |
|---|---|---|
| Free plan, **5 concurrent steps, account-wide, shared with the website**. Ops runs in three shared lanes (live 2, bulk 1, house 1) = 4, leaving 1 for the website. | 2026-11-23 | Owner (decided to stay on the free plan) |
| **Pro plan ($99/month): 1,000,000 executions a month and 100 concurrent steps, account-wide.** Upgraded after the free plan's 50,000 executions ran out on 2026-12-04. The lanes become live 3, bulk 3, house 2 = 8; the limit is now the `ops_app` connection budget (15, see §2), not the plan. | 2026-12-05 | Owner (upgraded; execution cuts deliberately skipped) |
| **bulk 3 → 6** (lanes 11, 4 of `ops_app`'s 15 left for requests). The 3-month history import fetched past mail at ~330 messages an hour with 3 slots, a day and a half for 13k messages. | 2026-12-06 | Owner (asked to speed up the fetches) |

How the lanes work (`src/inngest/plan.ts`): every Ops function declares one lane through `defineOpsFunction({ lane })`, an
environment-scoped Inngest concurrency key (`"ops-live"`, `"ops-bulk"`, `"ops-house"`) that all functions of the lane
queue on together. A function may add one per-key limit inside its lane (one send at a time per mailbox, one sync per
mailbox, one connect per mailbox). `concurrency.test.ts` checks every function sits in exactly one lane at the lane's
limit, and that the lanes plus the website's reserve fit the cap. It replaced the S00 rule "the sum of every function's
limit fits the cap", which 11 functions could never meet at 5.

- **live 2**: new-mail sync, new-message fetch, the send queue, connect/reconnect. What a person waits for.
- **bulk 1**: the past-mail import (its own fetch event, `ops/gmail.message.fetch.backfill`) and the delete-everything
  purge. A 12/24-month import runs one step at a time and never takes the live lane's slots.
- **house 1**: heartbeat, safety poll, watch renewal, health, send reconcile. Late by a few minutes under load; none sends.

Consequences: when the website's own jobs are busy, Ops work waits in Inngest's queue (later, never lost or sent
twice). The past-mail import takes longer than it would on a paid plan. Assistant work from S05 joins the live or bulk
lane; revisit the plan if Review or sends lag. Also watch the free plan's monthly run allowance during the import.

## 2. Supavisor per-user pool size

The pool size per user, database and mode on the Supabase pooler, and the total client cap.

- Context: `ops_app` has `CONNECTION LIMIT 15` and every serverless instance uses `connection_limit=1`
  (ADR-04), because the shared pooler (200-client cap) has failed after deploys before. The per-user pool must fit
  `ops_app` beside the website's `postgres` pool.

| Recorded value | Date | By |
|---|---|---|
| Free plan, **5 concurrent steps, account-wide, shared with the website**. Ops runs in three shared lanes (live 2, bulk 1, house 1) = 4, leaving 1 for the website. | 2026-11-23 | Owner (decided to stay on the free plan) |

How the lanes work (`src/inngest/plan.ts`): every Ops function declares one lane through `defineOpsFunction({ lane })`, an
environment-scoped Inngest concurrency key (`"ops-live"`, `"ops-bulk"`, `"ops-house"`) that all functions of the lane
queue on together. A function may add one per-key limit inside its lane (one send at a time per mailbox, one sync per
mailbox, one connect per mailbox). `concurrency.test.ts` checks every function sits in exactly one lane at the lane's
limit, and that the lanes plus the website's reserve fit the cap. It replaced the S00 rule "the sum of every function's
limit fits the cap", which 11 functions could never meet at 5.

- **live 2**: new-mail sync, new-message fetch, the send queue, connect/reconnect. What a person waits for.
- **bulk 1**: the past-mail import (its own fetch event, `ops/gmail.message.fetch.backfill`) and the delete-everything
  purge. A 12/24-month import runs one step at a time and never takes the live lane's slots.
- **house 1**: heartbeat, safety poll, watch renewal, health, send reconcile. Late by a few minutes under load; none sends.

Consequences: when the website's own jobs are busy, Ops work waits in Inngest's queue (later, never lost or sent
twice). The past-mail import takes longer than it would on a paid plan. Assistant work from S05 joins the live or bulk
lane; revisit the plan if Review or sends lag. Also watch the free plan's monthly run allowance during the import.

## 3. Supabase API key system

Whether the project has the new publishable/secret keys or only the legacy `anon`/`service_role` keys.

- Consequence: with the new system Ops uses its own secret key `indus-operations` as `SUPABASE_SECRET_KEY` (from
  S03), revocable without touching the website; otherwise the service-role key.

| Recorded value | Date | By |
|---|---|---|
| New system present (publishable + secret keys; legacy anon/service_role still enabled). For now Ops uses the project's shared `default` secret key as `SUPABASE_SECRET_KEY` (Owner's decision at S03 close; revoking it also affects the website). A dedicated `indus_operations` key remains the target. `SUPABASE_URL` and the key set in Vercel Production. | 2026-11-23 | S03 close |

## 4. Google sign-in client (recorded 2026-11-22)

- Cloud project `indus-operations` inside the Workspace organisation, created by the Workspace super admin (the
  company, not a personal account, owns it).
- Google Auth Platform: user type **Internal**; scopes `openid`, `userinfo.email`, `userinfo.profile` only. Gmail
  (`gmail.modify`) is added in S04; Internal means no restricted-scope verification.
- Web client `indus-operations-web`: origins `https://operations.indushydraulics.com` and `http://localhost:3100`;
  redirect URIs `/api/auth/callback/google` on both. **Not** marked "for an AI-powered agent": that flag is for
  clients using Google's MCP tools, and Ops calls the Gmail API itself. A Google MCP workflow, if ever, gets its own
  client.
- Admin console › API controls: "Trust internal apps" is on, and the client is also listed explicitly as Trusted
  for the whole organisation, so tightening the internal-apps setting later does not lock Ops out.
- `GOOGLE_OPS_CLIENT_ID` / `GOOGLE_OPS_CLIENT_SECRET` (sensitive) are on Vercel Production only: preview URLs are
  not registered redirect URIs, so Google sign-in cannot work on previews.

## 5. Domain (recorded 2026-11-22)

`operations.indushydraulics.com` is a CNAME to the project-specific Vercel target, in the Spaceship **default**
record group (the "external API custom" group belongs to an integration that may rewrite it). TTL 300. Vercel shows
it verified; the certificate is issued with the first production deployment.
