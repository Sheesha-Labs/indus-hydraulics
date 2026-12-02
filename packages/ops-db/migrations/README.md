# Ops SQL migrations (`ops` schema)

Indus Operations lives in its own Postgres schema, `ops`, in the same Supabase database as the
website (architecture ADR-03). It has its own Prisma schema (`../prisma/schema.prisma`), its own
generated client (`../generated/client`, git-ignored) and this folder of hand-written SQL. The
rules are the website's (`packages/db/migrations/README.md`), adapted.

> **`db:push` is disabled for this package and must not be run.** `bun run --filter
> @indus/ops-db db:push` prints why and exits 1. Prisma would also see the website's `public`
> schema and propose destructive changes to it, and it cannot express the generated `tsvector`
> columns, CHECKs, partial uniques, triggers, roles or RLS that these files carry. Never run
> `prisma migrate dev` either. Edit `schema.prisma` for the types, write the SQL here for the
> database, and keep the two in step by hand.

## Naming

    YYYYMMDDHHMM_ops_snake_case_description.sql

Always get the name from the script, never by hand:

```bash
bash packages/ops-db/scripts/new-migration.sh add_the_thing
# → packages/ops-db/migrations/202611221015_ops_add_the_thing.sql
```

It uses `date +%Y%m%d%H%M` (local time) and moves forward a minute at a time while the prefix
is taken in **either** this folder **or** `packages/db/migrations`. Both folders are applied to
the same database, so a prefix must be unique across the two. `src/migration-filenames.test.ts`
fails the build if a name does not match `^\d{12}_ops_[a-z0-9_]+\.sql$`, if two files share a
prefix (in this folder or across both), if the order is not chronological, or if a file is
missing from the table below. Its assertion helper is a byte-identical copy of
`packages/db/src/migration-folder-assertions.ts`, and a test fails if the copies drift.

## Writing a migration

- Wrap the file in `BEGIN; … COMMIT;` unless Postgres forbids it (`CREATE INDEX CONCURRENTLY`,
  `VACUUM`, or an `ALTER TYPE … ADD VALUE` whose value the same transaction would use).
- Make it idempotent: `IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS` +
  `CREATE TRIGGER`, and `DO` blocks that check the catalogue first. Re-running a file must be
  safe: running `scripts/apply-local.sh` twice in a row must succeed.
- Generate base DDL without a database:
  `(cd packages/ops-db && bunx prisma migrate diff --from-schema-datamodel <old> --to-schema-datamodel prisma/schema.prisma --script)`,
  then hand-edit it and list every hand edit in the file header, so the next diff can be
  reconciled (see `…_ops_enums_and_tables.sql`).
- Reference Supabase roles (`anon`, `authenticated`, `service_role`) only inside `DO` blocks
  that check `pg_roles`, so the file also runs on plain Postgres.
- New tables need RLS on and an `ops_app_all` policy, the grants of
  `…_ops_rls_and_grants.sql`, and `REVOKE … FROM PUBLIC` on any new function. A per-schema
  default privilege cannot revoke Postgres's global `EXECUTE` grant to `PUBLIC`.
- **No passwords, ever.** The repository is public. Role passwords are set out of band in the
  Supabase SQL editor and stored only in Vercel env. The only password in this package is the
  local-only one in `scripts/apply-local.sh`, which refuses any host but localhost.
- **No supplier or client names** (CLAUDE.md §14). Fixtures say "Example Valve Co" and
  "Sample Client LLC".

### Enum values ship ahead of code (C31)

`ALTER TYPE ops."X" ADD VALUE 'y'` goes in its own migration, applied **before** the PR whose
code uses it. Adding the value is safe while the old client runs; a **row** using it is not —
the deployed client throws reading a value it does not know. So no row may use a new value
until the regenerated client is deployed. `ADD VALUE` cannot run inside a transaction block
that later uses the value, so keep it in a file of its own.

## Applying

Apply in plain `ls` order with `prisma db execute` over the **direct** connection
(`OPS_DIRECT_URL`, as `postgres`), **before** merging the PR that needs the change, then
regenerate the client:

```bash
(cd packages/ops-db && bunx prisma db execute --url "$OPS_DIRECT_URL" --file migrations/<file>.sql)
bun run --filter @indus/ops-db db:generate
```

Never while a hosted build is running (both hit the same pooler), and never within an hour of
a storefront deploy or an IndexNow burst (ADR-04).

Locally, `bash packages/ops-db/scripts/apply-local.sh <localhost url>` applies
`../sql/local/public-stub.sql` (stand-in Supabase roles and website tables — **never** on
Supabase), every migration, and a local-only `ops_app` password. Then check the result as
`ops_app`:

```bash
(cd packages/ops-db && bunx prisma db execute \
  --url "postgresql://ops_app:ops_app_local@localhost:54329/postgres" --file sql/verify.sql)
```

## Supabase lint exception: `security_definer_view`

`ops.catalogue_product_v`, `ops.catalogue_variant_v` and `ops.catalogue_cross_ref_v` are owned
by `postgres` and deliberately **not** `security_invoker`: `ops_app` has no grant on any
`public` table and reads the catalogue through the owner's rights. Supabase's linter reports
this as `security_definer_view`. The exception is accepted because `ops` is not exposed to
PostgREST and `anon` / `authenticated` have no `USAGE` on the schema (06-map-schema.md §6).
Do not "fix" it by switching the views to `security_invoker`: Ops would lose the catalogue.

## Files

| File | Purpose | Applied to prod |
|------|---------|-----------------|
| `202611212357_ops_roles_and_schema.sql` | Roles `ops_app` (NOINHERIT, CONNECTION LIMIT 15, `search_path ops`, 15 s statement / 5 s lock / 30 s idle-in-transaction timeouts) and `ops_maint` (limit 2, 120 s), no passwords. Schema `ops` owned by `postgres`; USAGE revoked from PUBLIC and the Supabase API roles, granted to the two Ops roles; default privileges revoked. Asserts the Ops roles hold no privilege on any `public` table. | 2026-11-22 |
| `202611212358_ops_extensions.sql` | Asserts `pg_trgm` (creates it only if absent: `extensions` schema when present, else `public`) and records its schema in the comment on schema `ops`. No `vector`. | 2026-11-22 |
| `202611212359_ops_enums_and_tables.sql` | `prisma migrate diff --from-empty` output (165 enums, 144 tables, 231 indexes, 224 foreign keys), hand-edited: `gen_random_uuid()` id defaults, eight generated weighted `searchTsv` columns, `ops.immutable_array_to_string`, 28 currency and 46 actor foreign keys, idempotency guards. | 2026-11-22 |
| `202611220000_ops_constraints_indexes.sql` | CHECKs (reference formats, revision ≥ 1, chasers 0–3, ordered equivalence pairs, money ≥ 0, ISO countries, locked notifications, payment approver, Gmail sent id), six partial uniques, five trigram GIN indexes with the schema-qualified operator class, GIN on every `searchTsv`. | 2026-11-22 |
| `202611220001_ops_functions_triggers.sql` | Numbering (`format_number`, `allocate_number`, `release_number`, `seed_number_sequence`), the two SECURITY DEFINER legacy checks (`legacy_quote_number_exists`, `legacy_enquiry_ref_exists`), append-only guard on six audit tables, assistant-action guard and event log, Autopilot locked/max level guard, owner-only approval, tax invoices never cancelled, stage timestamps, and the command-bar index triggers on eleven tables. | 2026-11-22 |
| `202611220002_ops_catalogue_views.sql` | `catalogue_product_v`, `catalogue_variant_v`, `catalogue_cross_ref_v`: active website products only, owned by `postgres`, SELECT to `ops_app` (lint exception above). | 2026-11-22 |
| `202611220003_ops_rls_and_grants.sql` | RLS + `ops_app_all` policy on every table; table grants to `ops_app` minus UPDATE/DELETE on append-only tables and DELETE on never-deleted records; `ops_maint` purge grants on the mail and file tables; everything revoked from PUBLIC and the API roles; final assertions. | 2026-11-22 |
| `202611220004_ops_reference_seed.sql` | Structural rows: 13 currencies, 14 number sequences (all unseeded except `assistant_action`), 11 guardrails (params `{}`, disabled), 14 skeleton sending rules from board 87 (roles only, no addresses). | 2026-11-22 |
| `202611221342_ops_action_idempotency.sql` | S02-T08: `action_idempotency` (key PK, action, userId → `user`, result jsonb, createdAt, expiresAt + index) for `defineAction` replays of approve / send / pay; RLS + `ops_app_all`; ops_app SELECT, INSERT, DELETE and never UPDATE (re-revoked after migration 7 re-grants on a re-apply); nothing for PUBLIC or the API roles. | 2026-11-22 |
| `202611222313_ops_auth_hardening.sql` | S03-T01/T02: `rate_limit_counter` (key, windowStart PK, count; windowStart index for the purge) + `hit_rate_limit(key, window_seconds, max)` (atomic upsert, SECURITY INVOKER, TRUE while within the limit); `user."passwordHistory"`, `"passwordSetAt"`, `"totpLastStep"`; `user_session."deviceHash"`, `"revokedById"` (FK → `user`), `"revokeReason"` + partial index on `revokedAt IS NOT NULL`; RLS + `ops_app_all` / `ops_maint_all` and grants on the new table. | 2026-11-23 |
| `202611222314_ops_system_email_kinds.sql` | S03-T01: `OutboundKind` + `auth_password_reset`, `auth_invite`, `auth_security_notice`; `OutboundStatus` + `suppressed_preview`. No BEGIN/COMMIT (ADD VALUE ships ahead of code, C31). | 2026-11-23 |
| `202611231304_ops_settings_signoff.sql` | S03-T04 (S03 migration 3): enum `SignoffStatus` (awaiting, signed_off, not_required); `signoffStatus` (default `not_required`), `signedOffById` (FK `user`) and `signedOffAt` on `settings_entry`, `email_template`, `document_template`, `terms_clause`, `terms_preset`, `guardrail`, `sending_rule`, `autopilot_action_def`, with a CHECK that `signed_off` ⇔ both set. | 2026-11-23 |
| `202611231305_ops_settings_defaults_seed.sql` | S03-T04 (S03 migration 4): the 17 `settings_entry` defaults (product values from the architecture; 11 `awaiting` sign-off; every key ownerOnly but `setup.progress`; `company.profile` seeds empty strings) and the six `setup` `checklist_item` steps. ON CONFLICT DO NOTHING. | 2026-11-23 |
| `202611231426_ops_autopilot_catalogue_seed.sql` | S03-T06 (S03 migration 5): the Autopilot catalogue, the only catalogue seed. 66 `autopilot_action_def` rows (#1–#32 at positions 1–32, the 34 §4.6 system actions at 101–134; per-mode defaults, 8 locks, 5 Draft-and-ask caps, 4 not configurable, all `awaiting` sign-off) and 66 `autopilot_setting` rows at Careful (`chase_suppliers` rules `{"firstNeedsApproval":true}`). ON CONFLICT DO NOTHING; asserts every definition has a setting. | 2026-11-23 |
| `202611231430_ops_team_auth_event_kinds.sql` | S03-T03: `AuthEventKind` + `invite_domain_override`, `permissions_changed`, `user_removed` (Settings › Team). No BEGIN/COMMIT (ADD VALUE ships ahead of code, C31). | 2026-11-23 |
| `202611231701_ops_mail_enum_values.sql` | S04-T02: `MailboxStatus` + `token_expired`, `revoked`, `resyncing`; `OutboundStatus` + `scheduled`, `held`, `unknown`, `superseded` (`suppressed_preview` re-asserted). ADD VALUE only, no transaction; unused until the S04 deploy. | applied 2026-11-24 |
| `202611231702_ops_mail_sync_columns.sql` | S04-T02/T04/T05: table `oauth_state` (single-use mailbox OAuth state, RLS); `mailbox` token columns (`tokenKeyId` text, `accessTokenEnc`, `accessExpiresAt`, `grantedEmail`, `lastTokenError`); `mailbox_sync_state` sync/watch/backfill columns (`dlqCount` NULL); `mail_message` `origin` (live/backfill/import CHECK), `internalDate`, threading and header columns, body file FKs, index (mailboxId, internalDate). | applied 2026-11-24 |
| `202611231705_ops_mail_settings_seed.sql` | S04-T02: settings `mail.label_names` (the eight Indus/* labels) and `mailbox.consent` (data-location line, Mumbai ap-south-1 instead of the board's EU region), both awaiting sign-off. ON CONFLICT DO NOTHING. | applied 2026-11-24 |
| `202611231721_ops_mail_backfill_settings_seed.sql` | S04-T05: setting `mail.backfill_exclusions` (never-import senders, empty, awaiting sign-off). ON CONFLICT DO NOTHING. | applied 2026-11-24 |
| `202611231724_ops_holiday_calendar.sql` | S04-T06: table `holiday` (country, date, kind public_holiday/ramadan/closure, optional hours, signoffStatus) with RLS; UAE public holidays 2026–2027 and Ramadan 2027 (10:00–15:00), best known, awaiting sign-off. | applied 2026-11-24 |
| `202611231725_ops_outbound_send_queue.sql` | S04-T06: `outbound_email` send-queue columns (claimedAt, proposed/read-back RFC ids, references, basisHash, approvedById FK + approvedAt, holdReason CHECK, sendSlotAt, reconcileChecks, fromAlias); partial index (mailboxId, status) for active rows; asserts the S00 sent-has-gmailMessageId CHECK. | applied 2026-11-24 |
| `202611231726_ops_send_settings_seed.sql` | S04-T06: settings `send.timing` (client hours, 19:00 → 08:30 window, Ramadan, supplier morning, chaser Friday rule, 04:00 cap reset) and `calendar.country_weekends`, awaiting sign-off. | applied 2026-11-24 |
| `202611231751_ops_sending_page_settings_seed.sql` | S04-T07: settings `send.signatures` (empty), `send.attachment_names` (INDUS-Q{n}.pdf, IH-RFQ-{ref}.pdf, awaiting sign-off) and `mail.test_allowlist` (empty). ON CONFLICT DO NOTHING. | applied 2026-11-24 |
| `202611231809_ops_help_gmail_truth.sql` | S04-T08: help article `gmail-stays-the-truth` (board 88 explainer: intro, four principles, the side-panel note) — content in the database. ON CONFLICT DO NOTHING. | applied 2026-11-24 |
| `202611240117_ops_maint_outbound_thread_grant.sql` | S04 follow-up: `GRANT UPDATE ("threadId", "updatedAt") ON outbound_email TO ops_maint`, so the board 90 purge can clear a sent email's thread link before deleting the thread; asserts the grant is column-only. | applied 2026-11-24 |
| `202611241306_ops_ai_runtime.sql` | S05-T01: `ai_model_price` (Opus/Sonnet/Haiku 5.5 from 2026-11-01, awaiting sign-off), `ai_budget` (per Dubai month), `ai_reservation`; functions `ai_budget_reserve` (one conditional UPDATE; refuses an estimate above the month's limit in every mode), `ai_budget_settle`, `ai_budget_release_stale`, `ai_budget_ensure_month`; `ai_call` + promptVersion, stopReason, effort, cacheWrite1hTokens, reservationId; `assistant.budget` gains `mode`. RLS + grants. | applied 2026-11-24 |
| `202611241318_ops_assistant_runtime.sql` | S05-T02: `assistant_state` (single pause row, carried over from the interim `assistant.paused` setting), `live_counter`, `preference_signal`; `assistant_action` + basisHash, idempotencyKey (unique), origin, model, promptVersion, levelReasons, surface, version (guard: new columns immutable, version bumped on update); `mail_message` + assistantNote, flags. RLS + grants. | applied 2026-11-24 |
| `202611241324_ops_s05_settings_seed.sql` | S05: settings seed `assistant.internal_undo_minutes` ({\"minutes\":5}, awaiting sign-off). ON CONFLICT DO NOTHING. | applied 2026-11-24 |
| `202611241335_ops_source_span.sql` | S05-T04 (moved from S08): `source_span` (email, pdf, sheet, image, docx; exact, fuzzy, page_only, unresolved), index (sourceKind, sourceId); RLS; ops_app SELECT/INSERT/DELETE (never UPDATE); ops_maint SELECT/DELETE for the purge. | applied 2026-11-24 |
| `202611241353_ops_mail_view_indexes.sql` | S05-T05: Mail view indexes: mail_thread (lastMessageAt, id) and (mailboxId, lastMessageAt, id); mail_message (threadId, direction, origin) and (classification, confidence). | applied 2026-11-24 |
| `202611241356_ops_s05_action_defs.sql` | S05: action defs `manual_reply` (mail, Draft and ask ×3, maxLevel draft_and_ask; external) and `ooo_facts` (mail, Do quietly, not configurable) with their settings. ON CONFLICT DO NOTHING. | applied 2026-11-24 |
| `202611241457_ops_assistant_action_created_idx.sql` | S05-T08: assistant_action (createdAt DESC) for the pill popover's week count and last action. | applied 2026-11-24 |
| `202611241506_ops_s05_pipeline_settings_seed.sql` | S05-T09: settings seed `assistant.mail_pipeline_enabled` {"enabled":false} (the switch; not_required). | applied 2026-11-24 |
| `202611241507_ops_mail_message_first_labelled.sql` | S05-T09: mail_message."firstLabelledAt" (set by the first Indus label on live mail) and its partial index, for the latency metric. | applied 2026-11-24 |
| `202611241513_ops_notification_open_dedupe_idx.sql` | S05-T09: partial index on open notifications by dedupeKey (resolveNotifications on every recovery). | applied 2026-11-24 |
| `202611241639_ops_review_lifecycle.sql` | S06-T01: assistant_action lifecycle columns staleAt, staleReason, supersededById, blockedByActionId, redraftOfId, effectivePayload; partial indexes on laterUntil (state later) and redraftOfId. | applied 2026-11-25 |
| `202611241705_ops_s06_action_defs.sql` | S06: action defs `override_value` (system, Do quietly), `outbound_attention` (system, Draft and ask) and `instruction` (system, Draft and ask, maxLevel draft_and_ask) with their settings. | applied 2026-11-25 |
| `202611241711_ops_log_and_history.sql` | S06-T04/T06: activity_event.revertsEventId; index (subjectType, subjectId, field, at); view ops.assistant_log_v (actions, people's decisions, people's own changes), SELECT to ops_app. | applied 2026-11-25 |
| `202611250210_ops_autopilot_learning.sql` | S07-T01/T02/T03/T05: `guardrail_trigger` (append-only for ops_app, index guardrailKey+at), `autopilot_suggestion` (one open per action), `preference` + actionKey, createdFrom, strength, disabledAt, createdById; `preference_learn_batch`; `autopilot_setting` sign-off columns; guardrail values (value_threshold → value_threshold_quotation + value_threshold_rfq, all enabled, awaiting); minutesSaved defaults. RLS + grants. | applied 2026-11-25 |
| `202611251158_ops_uom_and_column_mapping.sql` | S08-T02/T05: `uom_unit` (EA, PR, SET, M, FT, KG, L, DRUM, BOX, ROLL, LOT, PKT) and `uom_alias` (NOS, PCS, MTR …) seeded with structure; `client_column_mapping` (per company and header signature, unique; byHeader so a reordered sheet still maps; usedCount). RLS + grants. | applied 2026-11-26 |
| `202611251200_ops_intake_batch.sql` | S08-T03: RecordType + `intake_file`; enums IntakeSource, IntakeBatchStatus, IntakeFileStatus; `intake_batch` (one open mail batch per message), `intake_file` (status, progress, failure kind), `intake_line_candidate` (staging values, code confidence, unsure question, duplicate link, decision, spans). `ops.trgm_similarity(text, text)` SECURITY DEFINER wrapper pinned to pg_trgm's schema (ops_app has no privilege on public). Nothing here writes enquiry_line. RLS + grants. | applied 2026-11-26 |
| `202611251430_ops_s08_action_defs.sql` | S08: action defs `request_original` (board 17, Draft and ask, sends to the client) and `resolve_extracted_line` (Unsure line card, always asks); email templates `client_ack` (board 93) and `request_original`, awaiting sign-off (P03). | applied 2026-11-26 |
| `202611251431_ops_s08_settings_seed.sql` | S08-T07: settings `ack.revert_by` {pricingDays 0.5, bufferDays 2, defaultSupplierReplyDays 2, defaultNoDeadlineDays 3}, awaiting sign-off (P03). | applied 2026-11-26 |
| `202611251512_ops_intake_sheet_map.sql` | S08-T05: `intake_file.sheetMap` (board 35's working mapping for one sheet: sheet, header row, header signature, columns → fields, unit overrides, remember, confirmedAt). | applied 2026-11-26 |
| `202611251548_ops_legacy_enquiry_ref.sql` | S08-T06 (C5): `ops.legacy_enquiry_max(year)` SECURITY DEFINER (owner postgres, EXECUTE to ops_app) — the highest website-admin ENQ number in a year, for the seed (legacy max + 1000) and `ops.numbering.continuity`. With `legacy_enquiry_ref_exists` it is the second and last read path from ops_app into public; both are dropped at the S21 cutover. | applied 2026-11-26 |
| `202611251549_ops_number_sequence_out_of_step.sql` | S08-T06: `number_sequence.outOfStepAt`, set by `ops.numbering.continuity` when the website admin reaches the Operations ENQ block, cleared when the check passes. | applied 2026-11-26 |
| `202611261332_ops_lead_ref_and_lines.sql` | S09-T05 (with T01): `lead` gains ref `L-{nnnn}` (unique, CHECK; existing rows numbered by allocate_number), ownerId, title, contactId, clientRef, neededBy, notes, version; `lead_line` (material specs with source document, page, spans, confirmation); `number_sequence` lead seeded ("no legacy leads", padTo 4, counter at 1); `enquiry.preallocateRequested`. RLS + grants. | applied 2026-11-27 |
| `202611261344_ops_enquiry_pipeline_views.sql` | S09-T02: views `enquiry_pipeline_v` (one row per enquiry: C7 display group — closedAt or lost/regretted/closed is `ended` — client, owner, line counts total/sent/quoted, latest live quotation number/status/client status/total, client PO, value and currency) and `enquiry_filter_counts_v` (counts by group and owner); owned by postgres, SELECT to ops_app. | applied 2026-11-27 |
| `202611261417_ops_s09_settings_seed.sql` | S09-T04/T06/T07: settings `qualify.free_mail_domains` (public webmail domains, structural), `qualify.rdap_enabled` {enabled:true}, `questions.clock` {reminderWorkingDays 2, callTaskHour "10:00", supplierLeadWorkingDays 4}; all awaiting sign-off (P05, P15). | applied 2026-11-27 |
| `202611261452_ops_enquiry_regret_and_questions.sql` | S09-T06/T07: `LineRegretReason` gains `deadline_too_short` and `client_unresponsive` (ADD VALUE outside the transaction); enum `RegretReason`; `enquiry.regretReason` and `relatedEnquiryId` (171b state 5, a reply to a regretted enquiry); `client_question` clock columns `reminderDueAt`, `callTaskAt`, `fallbackAt`, `fallbackChoice` (CHECK assume / leave_out / wait), `reminderActionId`; index (status, reminderDueAt). | applied 2026-11-27 |
| `202611261453_ops_s09_action_defs.sql` | S09-T06/T07: action defs `match_client_answers` (142, Draft and ask) and `client_question_fallback` (143, max Draft and ask, not configurable) with their settings; email templates, awaiting sign-off (P05, P15): `client_regret_whole`, `client_regret_lines`, `client_regret_glad_line`, `client_questions`, `client_question_reminder`. ON CONFLICT DO NOTHING. | applied 2026-11-27 |
| `202611271343_ops_directory_enum_values.sql` | S10-T04 (no transaction, ADD VALUE IF NOT EXISTS): `OutboundKind` supplier_document_request, supplier_bank_change_warning; `ComplianceDocKind` code_of_conduct, nda, ownership_declaration; `ScreeningKind` country_of_origin, re_export, adverse_media; `ScreeningResult` open. Unused until the deploy is live. | applied 2026-11-27 |
| `202611271344_ops_supplier_onboarding.sql` | S10-T04/T05/T06: enum `SupplierOnboardingStatus`; `supplier_profile` onboarding (NULL = never in the wizard), registry facts and switchboard, commercial terms, price list, reject/re-propose/re-screen dates, TPI per trial PO, version; `supplier_approval` (insert-only decisions); `supplier_line_card` status, coveredByDocumentIds, specNote, suspendedReason, version; `compliance_document` status, remindersSentDays, coversTradeIds, note. RLS + grants. | applied 2026-11-27 |
| `202611271345_ops_supplier_document_request.sql` | S10-T04 (board 50, C28): `supplier_document_request` (SHA-256 token hash only, kinds, expiry, reminder schedule, status) and `supplier_document_upload` (stored file, kind, compliance document, IP hash, agent class); index (status, nextReminderAt). RLS + grants. | applied 2026-11-27 |
| `202611271346_ops_screening_and_bank_verification.sql` | S10-T05/T07 (C21, C40): `screening_check` listName, scope, checkedById, evidenceUrl, note; `supplier_bank_account` callbackNumberSource, callbackOutcome, spoke-to role, verifiedAt, bank letter, match checks, ibanHash; partial index on pending accounts, unique request message. | applied 2026-11-27 |
| `202611271347_ops_directory_views.sql` | S10-T02/T03: views `client_stats_v` (per client: active, enquiries/RFQs YTD, open leads, quoted/won YTD in AED, win rate, average margin won, last RFQ) and `supplier_list_v` (profile, trades carried, contacts, soonest expiry, bank change pending); owned by postgres, SELECT to ops_app. | applied 2026-11-27 |
| `202611271348_ops_s10_action_defs.sql` | S10: action defs `request_supplier_documents` (144), `bank_change_warning` (145, locked Draft and ask), `supplier_reliability_summary` (146, locked Do quietly); #16 rule text to 60/30/7; templates `supplier_document_request`, `supplier_document_reminder`, `bank_change_warning` (awaiting). | applied 2026-11-27 |
| `202611271349_ops_contact_email_unique.sql` | S10-T01: partial unique index `contact_company_email_live_key` on (companyId, lower(email)) among non-archived contacts with an address (upsertContact, merge dedupe). | applied 2026-11-27 |
| `202611271415_ops_s10_settings_seed.sql` | S10: settings `supplier_docs.request` (link expiry 14 days, reminders every 4, 30 requests / 10 min), `suppliers.trust` (trial 3 POs ≤ USD 25,000 with TPI, re-screen 90 days or > USD 50,000, re-propose 6 months, Approved after 3 good POs, 24 h cooling-off), `documents.reminders` (60/30/7); all awaiting sign-off (P09, P23). | applied 2026-11-27 |
| `202611280133_ops_document_engine.sql` | S11: `document_template` status (draft / published / archived, one published per kind), `publishedAt`, `publishedById`, `pageSize`; `document_version.sha256` and `renderedAt`; `stored_file.bucket` default `ops-documents`; trigger `ops.issued_file_immutable()` (a file of an issued document can be neither updated nor deleted, except the ops_maint purge setting `purgedAt`). | applied 2026-11-28 |
| `202611281058_ops_s11_document_templates.sql` | S11-T05: partial unique index `document_template_one_draft` (one draft per kind); one published v1 `default` template per document kind (quotation, OA, proforma, tax invoice, credit note, supplier RFQ, supplier PO, packing list, delivery note): every block on, the S11-T01 columns, lines on page 1 automatic, pending lines "Price to follow", A4; all awaiting sign-off. | applied 2026-11-28 |
| `202611281109_ops_terms_library.sql` | S11-T06: `terms_clause` `position`, `isDefault` (one per live category), `sourceRef`, category CHECK, `approvalRule` text → jsonb with a kind CHECK; `terms_preset.position` and one live default for new clients; tables `terms_import` and `terms_import_candidate` (Import from offer: candidates until a person accepts each) with RLS and ops_app grants. | applied 2026-11-28 |
| `202611281110_ops_s11_terms_seed.sql` | S11-T06: 29 generic clauses in 11 categories (payment P1–P5 with P4 approval above 60 days and P5 approval always) and four presets (GCC standard, default for new clients; Oil & gas · TPI; Export · USD; Advance 100%) with their clause values; all awaiting sign-off; no client named. | applied 2026-11-28 |
| `202611281111_ops_s11_action_defs.sql` | S11-T06: action def `import_terms` (system position 147, locked Do quietly, internal) and its autopilot setting. | applied 2026-11-28 |
| `202611281123_ops_company_bank_block.sql` | S11-T07: `own_bank_account` `branch`, `printLines` (the exact printed lines), `source` (zoho_estimate / manual), `sourceFileId`, `signoffStatus`, `confirmedById`, `confirmedAt` (all or none, CHECK), `createdAt`, `updatedAt`; one live default per currency. No bank data seeded. | applied 2026-11-28 |
| `202611281130_ops_numbering_service.sql` | S11-T08: `number_sequence` `continuityStatus` (clear / out_of_step / not_checked / unseeded / check_failed), `lastCheckedAt`, `continuityDetail`, C6 sign-off columns; `ops.peek_number(key, scope)` (the next number without locking or writing; NULL when unseeded); `ops.legacy_quote_number_max()` (SECURITY DEFINER, public.quotes and both public.counters 'quote' rows, base 26386; dropped at the S21 cleanup). | applied 2026-11-28 |
| `202611292212_ops_s12_identifier_check.sql` | S12-T00 (ADR-13): table `identifier_check_run` (direction, subject, enquiry, exact-content sha256, check version, deterministic and model findings, verdict, passed, Owner override reason/person/time all-or-none); unique (sha256, version, direction) as the cache and gate key; RLS; ops_app SELECT and INSERT, UPDATE on the three override columns only. | applied 2026-11-30 |
| `202611292213_ops_s12_rfq_columns.sql` | S12-T00: `supplier_rfq` round, askValidityDays, showTargetPrice (never on round 1), askAlternativeMake, attachCleanedDatasheet, rfqDocumentId, releasedAt/releasedReason (both or neither); `supplier_rfq_recipient` replyBy, currencyAskedReason, language, openerGeneric, openerFetchedAt, localSendLabel, removedAt; `trade_group` replyBy, shortlistActionId; index (rfqId, status). | applied 2026-11-30 |
| `202611292214_ops_s12_settings_seed.sql` | S12 (P10): settings `rfq.reply_by` (3 working days, deadline − 2, +1 for CN/JP), `rfq.validity` (45 days), `rfq.shortlist` (5 per group), `rfq.opened_tracking` (off); all awaiting sign-off. | applied 2026-11-30 |
| `202611292255_ops_s12_rfq_templates.sql` | S12-T04 (P05): email templates `supplier_rfq` (multi-line subject and cover email), `supplier_rfq_single_line` (subject), `supplier_rfq_zh_line` (English + Chinese line), `supplier_rfq_generic_opener`; all awaiting sign-off; no company named but Indus. | applied 2026-11-30 |
| `202611301144_ops_s13_research_sweeps.sql` | S13-T00 (ADR-03, C14): table `research_sweep` (one per run × trade group × region; status, sub-cap, cost, turns, executed queries, candidates found, signature; unique (run, group, region)); table `research_cache` (candidates per item signature × region until expiresAt; ops_maint may purge); `research_run` extraAllowanceUsd, stop flag, groupIds, resumeFromRegion; `research_candidate` evidence, sweepId, dedupeCompanyId, notSuitableReason (required when not suitable), unique (sweep, lower(name)); `enquiry_line` doNotOfferPartNos and who decided equivalents, when; `supplier_profile` foundByRunId, foundPriority (a/b/c), typeConfirmedById; RLS + `ops_app_all` on both tables, ops_app SELECT/INSERT/UPDATE. | applied 2026-11-30 |
| `202611301145_ops_s13_research_settings_seed.sql` | S13 (P08): settings `research.regions` (UAE → GCC → India → OEM/authorised → China), `research.limits` (8 searches and 4 fetches per request, 6 turns, 10 candidates per sweep, 4 contact pages, 180-day cache, USD 0.30 smallest sweep, fetch user agent), `research.priority_rules` (A/B/C text), `research.risk_wording` (five flags), `research.grey_market` (empty); all awaiting sign-off. The cap stays `research.cap`. | applied 2026-11-30 |
| `202611302230_ops_s14_chasers_questions.sql` | S14-T00 (ADR-07, ADR-10, ADR-13): table `rfq_chaser` (one per recipient × chaser n, n 1–3, status planned/proposed/scheduled/sent/skipped/cancelled with a skip reason; unique (recipient, n); RLS, ops_app SELECT/INSERT/UPDATE); `supplier_rfq_recipient` replyByPausedAt/replyByBeforePause (both or neither), escalationTaskId, proposedCcContactId; `supplier_rfq` withdrawMode (note, quiet); `rfq_change` status, deferredRecipientIds, outboundIds; `supplier_question` answerText/answerSource (client, enquiry, indus), relayActionId, shareActionId, requoteRequested, quoteSpan; `client_question` printOnQuotation; `enquiry` questionRouting (three booleans); sending rules: `supplier_question_relay` client-bound (seeded row only), `supplier_rfq_change`, `supplier_rfq_withdrawal`, `client_answer_share` from purchase@ in the RFQ thread. | applied 2026-12-01 |
| `202611302232_ops_s14_templates_settings_seed.sql` | S14 (P04, P05, P10): email templates `supplier_chaser_2`, `supplier_chaser_3`, `supplier_rfq_change`, `supplier_rfq_withdrawal`, `supplier_question_relay`, `client_answer_share`; setting `rfq.reply_by_resume` (2 working days); all awaiting sign-off; no company named but Indus. Chaser timing stays in the chase_suppliers Autopilot rules. | applied 2026-12-01 |
| `202612011727_ops_s15_enum_values.sql` | S15-T00 (C31, no transaction): `QuoteExceptionKind` + price_basis_conversion, uom_conversion, kit_covers_lines, unmatched_line, fx_stale; `FxSource` + cbuae_monthly. No row uses them until the deploy with the regenerated client. Apply first. | applied 2026-12-01 |
| `202612011728_ops_s15_capture_fx.sql` | S15-T00 (ADR-18): `fx_rate` quoteUnit (1/100/1000), printedRate, rawSha256, sourceUrl, checks, stale, enteredById, note, positive CHECK, index (currency, rateDate desc); ops_app INSERT and UPDATE (stale) only; table `fx_fetch_attempt` (slot 06/08/10/manual/backfill, status stored/unchanged/failed/sanity_failed/skipped_holiday) with RLS and ops_app SELECT/INSERT; `supplier_quote` fxRateDate, autoConfirmed, captureVersion, contentSha256 (+ indexes); `supplier_quote_line` weightKg, volumeM3, hsCode, priceBasis (CHECK), basisQty, printedQty, printedLineTotal, mappingMethod (CHECK), mappingConfidence, sourceSpanIds, isAlternativeMake; `quote_exception` options, chosenOption, createdAt; "supplier revised" flags `quotation_line.sourceRevisedAt`, `quotation.supplierRevisedAt`, `line_selection.sourceSupersededAt`; sending rule `supplier_query` (purchase@, RFQ thread). | applied 2026-12-01 |
| `202612011729_ops_s15_settings_templates_seed.sql` | S15 (P11): settings `fx.cbuae` (the public CBUAE rates page, user agent, timeout), `fx.sanity` (USD peg 3.6725 ± 0.01, 10 % day move, lock age 5 working days), `capture.rules` (auto-confirm only all Sure; escalate above 15 pages or 20 % Unsure); templates `supplier_query_open_copy`, `supplier_query_currency`, `supplier_query_clearer_copy`, `supplier_query_question` (board 143 asks); all awaiting sign-off; no company named but Indus. Fetch times stay in `fx`. | applied 2026-12-01 |
| `202612012007_ops_s16_landed_compare.sql` | S16 (C38, boards 148–153, 169): `enquiry.requiredBy` (the delivery date lead times are compared with); `landed_cost` qty, volumeCbmPerUnit, moqWasteAed, fxRateId, fxRateDate, quotationCurrency, landedUnitQuote, freightMode, warnings, inputsHash (an unchanged recompute writes nothing) and a partial index on current rows per enquiry line; `landed_cost_component` overriddenAt, lessonId; `enquiry_line` hsCode and "Accept (market moved)" (marketAcceptedAt/ById/Reason); `supplier_quote` priceAskedAt, priceAskOutcome (CHECK pending/revised/no_change); No enum value: the price ask is OutboundKind supplier_query. | applied 2026-12-01 |
| `202612012012_ops_s16_settings_templates_seed.sql` | S16: setting `compare.staleness` (FX locked over 24 h warns, quotes over 30 days are stale) and template `supplier_price_ask` (the better-price ask in the supplier's RFQ thread, only our RFQ ref and the supplier's item numbers); both awaiting sign-off. | applied 2026-12-01 |
| `202612021109_ops_s17_enum_values.sql` | S17-T01 (C31, no transaction): `NotificationEvent` + fx_moved (board 161, ops.fx.reprice.check). No row uses it until the deploy with the regenerated client. Apply first. | applied 2026-12-02 |
| `202612021110_ops_s17_pricing_quotation.sql` | S17 (C12, C13, C38; boards 106, 107, 154–157, 161): `quotation` fxSnapshot, roundingRule, globalMarginPct, stampMode (CHECK stamp/no_stamp), credit-hold, validity-risk and approve-with-warnings acknowledgements (by/at), basisHash, termsDiffer, priceGuardRunAt; `quotation_line` floorException + floorReason + floorApprovedById (CHECK: an exception has both), marginManual, costUnitQuote, roundedFrom, lastPriceToClient, suggestionEvidence; partial index on open quotations by status. | applied 2026-12-02 |
| `202612021111_ops_s17_settings_templates_seed.sql` | S17: settings `quotation.defaults` (validity 30 days) and `pricing.guard` (last-price band 2%); template `quotation_cover` (the cover email from sales@ in the client's thread); all awaiting sign-off. `pricing.defaults` and `fx.repriceThresholdPct` are reused from the S00 defaults. | applied 2026-12-02 |
| `202612021402_ops_s18_enum_values.sql` | S18-T01 (C31, no transaction): `NotificationEvent` + quotation_viewed (first online open, C39), payment_advice_uploaded (an unverified payment advice from a proforma page, ADR-17). No row uses them until the deploy with the regenerated client. Apply first. | not applied |
| `202612021403_ops_s18_document_links.sql` | S18 (ADR-16, C20, C39; boards 228–232): enum `ShareLinkStatus`; `share_link` lid (unique, shape CHECK; tokenHash = sha256 of it), status, documentKind, replacedByDocumentId, withdrawn by/at/reason (CHECK all or none), openCount, downloadCount, lastOpenedAt, prefix CHECK (/q /d /s), one subject CHECK, index (status, expiresAt); `share_link_event` uaFamily, deviceLabel; `client_portal_submission` contactRole, poFileId, documentId, ipHash, poToFollow, index (shareLinkId, createdAt); `order` clientStatusNote and its time (the /s page's "Latest" line). Refuses to run if share_link already has rows. | not applied |
| `202612021404_ops_s18_settings_templates_seed.sql` | S18: settings `links.share_defaults` (on for quotation, OA, PI; off for invoice, DN, order status), `links.public_host` (D14: operations.indushydraulics.com), `links.rate_limits` (10 / link / h, 20 / address / h, 12 upload URLs / link / h, 3 fresh-link requests / link / day); `quotation_cover` gains `{online_link_sentence}` while still awaiting sign-off; all awaiting. Expiry stays `links`, the upload cap `intake.maxUploadMb`. | not applied |
