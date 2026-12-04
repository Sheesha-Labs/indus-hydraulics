# Runbooks: when a dependency fails (S36-T05)

Mechanisms only: no addresses beyond the role mailboxes, no names, no secrets. Key rotation has its own runbook
(`runbooks/key-rotation.md`).

## How to use this

- **Who:** the Helper is on call first; the Owner is told (the banner and the notification already say so).
- **Signals:** Sentry project `indus-operations`; `GET /api/health` (signed in) — `aiCircuit`, `zoho`, `fx`,
  `activeStates`, `mailboxes`, `sendQueue`, `db.opsAppConnections`; the Inngest dashboard app `indus-operations`;
  the Supabase pooler graph.
- **Drills:** run outside production only. `bun run drill:proxy` starts the local fault proxy on :8787;
  `bun run drill:anthropic -- --minutes 16`, `bun run drill:zoho -- --minutes 10`, `bun run drill:pool -- --count 14
  --seconds 300`. Each writes an `ops.drill_run` row; `bun run drill:record -- <drill> <outcome> "<notes>"` records a
  manual one. Every script refuses production (APP_ENV, VERCEL_ENV, or the production database host in
  `OPS_PROD_DB_HOST`).

---

## 1 · Mailbox token revoked

**Symptom.** Red banner "sales@ disconnected HH:MM. The Assistant can't read or send client mail." (purchase@:
supplier mail), the pill turns red, a locked notification; queued sends show "Waiting for sales@".

**Detection.** The next Gmail sync or send gets `invalid_grant`; the mailbox status becomes `disconnected` within one
sync attempt. `/api/health` → `mailboxes[].status`.

**Immediate action.** Nothing is lost: mail stays in Gmail, sends wait as `waiting_for_mailbox`.

**Recovery.** Settings › Mailboxes › Reconnect, signed in as the mailbox's own Google account. Sync resumes from the
stored history cursor; waiting sends are re-gated and sent once.

**Verification.** `select status from ops.mailbox where address like 'sales@%'` is `live`; `select count(*) from
ops.outbound_email where status = 'waiting_for_mailbox'` reaches 0; message counts match Gmail's for the gap.

**Never.** Do not resend from Gmail drafts while sends are `waiting_for_mailbox` — they go once on reconnect.

## 2 · Gmail push (Pub/Sub) outage

**Symptom.** Mail arrives late; after the threshold the mailbox shows "sales@ is N hours behind. Google is slow to
notify us. Checking every 5 minutes."

**Detection.** No push for the mailbox; the safety poll (every 10 minutes) keeps reading. `/api/health` →
`mailboxes[].lagSeconds`.

**Immediate action.** None needed: the safety poll keeps mail flowing; nothing is duplicated (unique mailbox +
Gmail id).

**Recovery.** Check the push subscription in the GCP console (endpoint and OIDC settings as `docs/gmail-setup.md`
records them); re-create it if it was removed. The banner clears on the next push.

**Verification.** Lag under 5 minutes; no duplicate `mail_message` rows for the outage window.

**Never.** Do not point a production subscription at a development endpoint (drills use the `-dev-sub` one only).

## 3 · AI provider overloaded (Anthropic 529)

**Symptom.** "Reading is delayed; nothing is lost. The AI service is not responding. Retrying every 2 minutes since
HH:MM." on Today, Review and Mail; Mail rows "In queue"; pill "Reading delayed".

**Detection.** The first provider failure after the SDK's own retries opens the circuit (`ops.provider_circuit`,
`/api/health` → `aiCircuit.state = open`); a notification goes to the Owner and the Helper.

**Immediate action.** None: Assistant runs retry the model step at +2, +4 and +8 minutes, then wait for recovery.
Approvals and already-drafted sends keep working.

**Recovery.** Automatic: `ops.ai.probe` (every 2 minutes) sends one tiny Haiku call once a probe is due; success
closes the circuit, resolves the notice and resumes every parked run.

**Verification.** `select state from ops.provider_circuit where provider = 'anthropic'` is `closed`; every message
received during the outage has exactly one classify action.

**Never.** Do not re-run classify by hand for messages "In queue" — they resume by themselves.

## 4 · Zoho rate limited or failing (429)

**Symptom.** First "Zoho Books is limiting requests. Sync continues more slowly." (info); after the threshold (45
minutes in UAE working hours, setting `system.states`) the red "Zoho Books sync failing since HH:MM … Zoho says:
'…'" with Reconnect Zoho; invoices show "Not checked since HH:MM".

**Detection.** `ops.integrations.health` (every 5 minutes, database only) and the banner read the same state;
`/api/health` → `zoho`.

**Immediate action.** Nothing is written twice: the client checks before it creates; the token bucket honours
Retry-After.

**Recovery.** A 429 clears by itself. For an auth error, Settings › Accounting › Reconnect Zoho.

**Verification.** `integration_connection.status` is `connected`; no duplicate Zoho objects for the window.

**Never.** Do not create invoices in Zoho by hand while sync is failing — the console would not know them.

## 5 · Database pooler pressure (ops_app near 15, EMAXCONN)

**Symptom.** Pages show their error state with "Try again"; Inngest steps retry; `/api/health` flags
`db.opsAppConnections` above 12.

**Detection.** Sentry "ops_app connections above the alert line"; the Supabase pooler graph.

**Immediate action.** 1) Check `select usename, count(*) from pg_stat_activity group by 1`. 2) Pause the Assistant
from the sidebar pill (stops model work and sends). 3) Pause the history import and any backfill. 4) Check whether a
storefront deploy or an IndexNow burst is in flight.

**Recovery.** Connections drain as requests finish; nothing needs a restart.

**Verification.** ops_app connections under 8; error states gone on refresh.

**Never.** Do not redeploy to "restart" during pressure — a deploy adds connections. The lasting lever is the
compute size (ADR-04).

---

## Drill log

| Date | Drill | Environment | Outcome | Time to detect | Time to recover | Notes |
|---|---|---|---|---|---|---|
| 2026-12-04 | zoho_429 | local | partial | — | — | Recorder smoke test only; the live drills wait for a drill mailbox and the dev Pub/Sub subscription (Owner). |
