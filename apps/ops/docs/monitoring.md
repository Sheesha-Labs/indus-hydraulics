# Monitoring and alerts (S37-T07, ADR-24)

Every alert Ops relies on: what raises it, the threshold, who is told and how, the runbook section, and how to make
it fire outside production. No PII or mail content reaches Sentry (`src/lib/sentry-scrub.ts`, tested). The public
console URL is the only host named here.

> **Sentry is not configured in production yet** (security review SR-09): until `SENTRY_DSN` and
> `NEXT_PUBLIC_SENTRY_DSN` are set, every "Sentry" row below records nothing. In-app notifications, email and push
> rows work today.

## Alerts

| Signal | Source | Threshold | Told (how) | Runbook | Fire it outside production |
|---|---|---|---|---|---|
| Website forms not reaching Ops | `ops.intake.health` → notification `intake_not_reaching`; banner | oldest unconsumed outbox row > `intake.alerts.silenceMinutes`, or a failed test submission | Owner and Helper (in-app, push, email) | 8 | Stop the consume function locally and submit a form; or Settings › Intake › Send a test submission with Inngest stopped |
| Intake contract refused a submission | Sentry `website submission refused by the intake contract` (tags job, source) | any | Sentry issue (email to AB) | 8 | Insert an outbox row with an invalid payload locally |
| Gmail watch renewal failed | Sentry `Gmail watch renewal failed` (tags job=gmail.health, mailbox) | any | Sentry (AB) | 2 | `bun run drill:proxy`, then point the watch call at it; or set a past `watchExpiresAt` with `watchError` locally |
| No history sync for 30 minutes (desk hours) | Sentry `No Gmail sync for 30 minutes`; banner "Reading delayed" | 30 min without a sync, 08:00–18:00 GST working days | Sentry (AB); in-app banner | 2 | Pause the sync function locally for 31 minutes inside desk hours |
| Mailbox access lost | notification `mailbox_disconnected` (locked) + Sentry `Gmail mailbox access lost` | `invalid_grant` | Owner and Helper (all channels, locked) | 1, 6 | Revoke the local test mailbox's token (S36 drill `token_revocation`) |
| Send step failed | `ops.mail.send` run fails → FailureCard; Sentry `Send failed` (fingerprint `ops.mail.send` + failure kind, added S37-T07); Inngest failure alert | any failed or unknown send | Owner (card on Review), Sentry (AB), Inngest email (AB) | 9 | `bun run drill:proxy` with Gmail send pointed at it; or a recipient the gate refuses |
| Ambiguous send | notification `action_failed` "We don't know whether this went" (`ops.mail.send.reconcile`) | Sent search inconclusive | Owner | 9 | Make the local transport time out after accepting |
| Pool exhaustion (P2024, EMAXCONN) | Sentry events grouped under one fingerprint `db-pool-exhausted` (S37-T07) | any | Sentry (AB) | 5 | `bun run drill:pool -- --count 14 --seconds 300` |
| `ops_app` connections above 12 | `ops.system.heartbeat` every 10 min (S37-T07) and `GET /api/health` → Sentry `ops_app connections above the alert line` | > 12 | Sentry (AB) | 5 | `bun run drill:pool -- --count 13` |
| AI provider unavailable | circuit opens → notification `ai_provider_unavailable`, banner, Sentry | 3 consecutive 5xx/529 | Owner and Helper (in-app) | 3 | `bun run drill:anthropic -- --minutes 16` |
| Zoho failing | notification `zoho_sync_failing`, banner, Sentry `zoho books api error` | `system.states.zohoFailingAfterMinutes` | Owner (in-app) | 4, 7 | `bun run drill:zoho -- --minutes 10` |
| CBUAE rates late | banner "Today's CBUAE rates have not arrived", notification `fx_stale` | after `system.states.fxStaleAfter` on a working day | Owner (in-app) | — | Delete today's local rate after 10:30 GST |
| Mail pipeline slow | Sentry `Mail pipeline p95 latency above 180 s` | p95 > 180 s | Sentry (AB) | 3 | Run the classify step against the drill proxy with a delay |
| AI budget thresholds | notification `budget_threshold` | 80 % and 100 % of the month | Owner (in-app, email) | — | Lower the local budget below month-to-date spend |
| Weekly storage backup incomplete | notification `action_failed` + Sentry (`ops.backup.storage`) | any failed copy or listing | Owner (in-app), Sentry | backup-and-restore.md | The backup DB test's failing fake storage |
| Console down | Sentry Uptime (below) | 2 failed checks | KB and AB (email) | — | Stop the server the monitor points at |

## Sentry settings Ayush creates (UI)

1. Project `indus-operations`; set `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_AUTH_TOKEN` in Vercel
   (production) with `vercel env add`.
2. Uptime monitors: `GET https://operations.indushydraulics.com/api/health/live` every 5 minutes expecting 200; and
   `GET https://operations.indushydraulics.com/sign-in` every 5 minutes expecting 200 with header
   `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`. Alert KB and AB by email after 2 consecutive failures.
3. Alert rule: every new issue in `indus-operations` → email AB; issues tagged `fingerprint:db-pool-exhausted` or
   titled `ops_app connections above the alert line` → email KB and AB.
4. CSP reports arrive as Security issues (`report-to csp`): leave them on, triage weekly.

## Inngest settings Ayush creates (dashboard › app `indus-operations` › each function › Alerts)

Failure alerts, email to AB, for: `ops.mail.send`, `ops.gmail.sync`, `ops.gmail.watch.renew`, `ops.intake.consume`,
`ops.intake.health`, `ops.zoho.push`, `ops.backup.storage`.

## Fire tests

Run locally on 2026-12-04 with the S36 drill scripts and unit tests:

| Alert | Result |
|---|---|
| Sentry scrubbing (`sentry-scrub.test.ts`) | passes: bodies, html, text, raw, tokens, email addresses removed from event and breadcrumbs |
| `ops_app` above 12 from the heartbeat | `server/monitoring/connections.test.ts`: fires above 12 with the stable fingerprint, not at 12 |
| Pool fingerprint | `sentry-scrub.test.ts`: a P2024 / EMAXCONN event gets `db-pool-exhausted` |
| Send failure | `server/mail-send/send-report.test.ts`: a failed or unknown send captures once with `ops.mail.send` + kind |
| Live Sentry delivery | not possible until the DSN exists (SR-09) |
