# Runbooks: when a dependency fails (S36-T05) and day-to-day operations (S37-T06)

Mechanisms only: no addresses beyond the role mailboxes, no names, no secrets. Key rotation has its own runbook
(`runbooks/key-rotation.md`); backups and the restore drill are in `backup-and-restore.md`; capacity in
`capacity.md`.

> **Before you deploy anything**
> - Merge in batches: one sprint, one PR, one production deploy (each deploy is billed build time).
> - No deploy, local production build or production script while a hosted build runs
>   (`npx vercel api "/v6/deployments?state=BUILDING,QUEUED,INITIALIZING&limit=5"` must be empty).
> - Apply a PR's migrations to production **before** it merges (`packages/ops-db/migrations/README.md`).
> - No bulk job (import, backfill, reindex, Zoho reconcile) within an hour of a storefront deploy or an IndexNow
>   burst: the pooler is shared.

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

## 6 · Mailbox reconnect (password change, revoked grant, app untrusted by the Workspace admin)

**Symptom.** As section 1, or "Reconnect needed" on Settings › Mailboxes after a password change or a Workspace
admin change; Today shows the mailbox red.

**Detection.** `ops.mailbox.status` is `token_expired` or `disconnected`; the locked notification fired once.

**Immediate action.** Nothing to send by hand: queued mail waits as `waiting_for_mailbox`. Tell whoever owns the
mailbox account that a reconnect is due.

**Recovery steps.**
1. Settings › Mailboxes › Reconnect on the right row. The Google screen opens with the mailbox as `login_hint`: sign
   in as **that** mailbox's account, never another one.
2. Approve the same scopes (read, send, labels). If Google says the app is blocked, the Workspace admin re-trusts the
   Ops OAuth app first (Admin console › Security › API controls), then reconnect.
3. The capability check runs (send-as alias, labels); history catch-up starts from the stored cursor.
4. Waiting sends are re-gated: those still valid go once; stale ones become redrafts on Review.

**Verification.** The row is `live`; `waiting_for_mailbox` count reaches 0; the gap's message count matches Gmail;
new mail is labelled `Indus/*`.

**What must never happen.** Reconnecting a mailbox row with a different Google account; sending the waiting mail
from Gmail by hand while it is queued (it would go twice).

## 7 · Zoho reconnect (token expired, data centre, organisation pin, scopes)

**Symptom.** "Zoho Books sync failing since …" banner; Settings › Integrations › Zoho shows Reconnect.

**Detection.** `ops.zoho.poll` logs 401 / `invalid_code`; `/api/health` → `zoho` = `failing` or `disconnected`.

**Immediate action.** Ops keeps working; invoices and payments stop updating from Zoho. Do not create in Zoho by hand
what Ops is about to push.

**Recovery steps.**
1. Settings › Integrations › Zoho › Reconnect, as the Zoho user that owns the organisation. The data centre is
   detected from the callback; confirm the **pinned organisation** shown is the Indus one.
2. Scopes must include contacts, estimates, invoices and customer payments (read; write when push is live).
3. "Poll now": the cursor overlaps the last 10 minutes, so nothing between the failure and now is missed.
4. Next morning, read the nightly reconcile result and the "changed in Zoho" flags.

**Verification.** `zoho` is `connected`; one poll logged in `zoho_sync_log`; no duplicate estimate or invoice (check
before create holds: the push looks up by number first).

**What must never happen.** Re-pushing an estimate or invoice that already exists in Zoho; switching the pinned
organisation to make an error go away.

## 8 · Website intake rollback

**Symptom.** "Website forms are not reaching Operations" banner, or Ops records intake wrongly.

**Detection.** `ops.intake.health` raised the notification; Settings › Intake's dark-run card shows rows waiting.

**Immediate action.** The website keeps recording and emailing every form: nothing is lost. Decide the route.

**Recovery steps.**
1. Settings › Data › Cutover (from S21) or, as the fallback, as the postgres role:
   `OPS_MIGRATION_URL=<postgres URL> bun scripts/record-intake-route-change.ts --to both --reason "<why>"`
   (`--to admin` to stop Ops recording at all). One statement, one activity row. No storefront deploy is needed.
2. Fix the cause in Ops.
3. The sweep (`ops.intake.sweep`, every two minutes) replays every unconsumed outbox row exactly once (the claim and
   the records commit together); `X-Indus-Intake` stops the website's alert email being recorded twice.
4. Flip back with the script when fixed.

**Verification.** `scripts/intake-dark-run-report.sql` (read-only) shows its second result empty; "Send a test
submission" says "Test received at hh:mm".

**What must never happen.** Deleting outbox rows; flipping from `admin` straight to `ops`; a flip by SQL that is not
recorded afterwards with `--record-only`.

## 9 · Ambiguous send (unknown result)

**Symptom.** A send card says "We don't know whether this went" (status `unknown`): Gmail timed out after the
request left.

**Detection.** `ops.mail.send.reconcile` (every 15 minutes) searches Sent for `X-Indus-Outbound`; if it cannot
decide, the card stays and the Owner is told.

**Immediate action.** Do not resend.

**Recovery steps.**
1. In Gmail (the same mailbox), search `rfc822msgid:<the Message-ID shown on the card>`.
2. Found in Sent: **Mark as sent** on the card (records the decision; the thread links).
3. Not found after the reconcile window: **Resend**, ticking "I checked Sent and it is not there" (a new outbound row
   with a new key and the next attempt number; the original records `resent`).

**Verification.** The card is gone; the outbound row has a decision, by whom and when.

**What must never happen.** Resending without checking Sent; resending from Gmail by hand.

## 10 · Numbering out of step (board 214)

**Symptom.** Settings › Numbering shows a sequence "out of step"; a notification from `ops.numbering.continuity`.

**Detection.** The nightly continuity run compares `issued_number`, `external_number_observation` (Sent mail, the
website admin) and Zoho's latest estimate and invoice numbers.

**Immediate action.** Keep issuing in Ops; numbers are allocated only at approval, so nothing is wrong yet.

**Recovery steps.**
1. Read the evidence on board 214: which source is ahead, by how much, since when.
2. If Zoho or the website is ahead: the Owner seeds the sequence forward with the evidence (`Seed forward…`, which
   calls `seed_number_sequence` with the reason), then sets Zoho's auto-number behind Ops so Ops stays the issuer.
3. `INDUS/INV` must equal Zoho's next invoice number; a skipped number is recorded as void, never reused.

**Verification.** The sequence shows "in step"; the next issued number is the expected one.

**What must never happen.** Renumbering an issued document; reusing a released or voided number; seeding backwards.

## Drill log

| Date | Drill | Environment | Outcome | Time to detect | Time to recover | Notes |
|---|---|---|---|---|---|---|
| 2026-12-04 | zoho_429 | local | partial | — | — | Recorder smoke test only; the live drills wait for a drill mailbox and the dev Pub/Sub subscription (Owner). |
