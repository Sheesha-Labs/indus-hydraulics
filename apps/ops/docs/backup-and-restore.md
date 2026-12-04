# Backup and restore (S37-T04, ADR-32)

Mechanisms only: no hosts, no keys, no account names.

## What is backed up, where

| What | How | Where | Kept |
|---|---|---|---|
| The whole database (website and `ops`) | Supabase daily backups (and PITR when the plan has it; check Dashboard › Database › Backups) | Supabase | the plan's window |
| Storage objects in `ops-mail`, `ops-documents`, `ops-uploads`, `ops-company`, `ops-imports` | `ops.backup.storage`, Sundays 03:00 GST: each new object (by bucket, path and ETag) copied to `ops-backup/<bucket>/<path>`; a source object that disappears is kept `backup.deleted_object_retention_days` (35) more, then pruned | `ops-backup` bucket, same project | while the source exists, then 35 days |
| The `ops` schema | `scripts/ops-backup/monthly-dump.sh`, first working day of the month (a Today task for AB): `pg_dump --schema=ops --format=custom` piped straight into `age` | off-project folder on the backup Mac | 12 months |

`ops-evals` is not copied (the golden set has its own copy outside the project) and `ops-backup` is not copied into
itself. Supabase's own backups do not include Storage, which is why the weekly copy exists.

## The age key

The dump is encrypted to an age **public recipient** (`OPS_BACKUP_AGE_RECIPIENT`, safe to keep in a shell profile).
The **private key** is held offline by KB and AB only: never in the repository, Vercel, a shared password-manager
note or the backup folder. Losing both copies makes every dump unreadable; generate a new pair (`age-keygen`) and
take a fresh dump the same day if that ever happens.

## Monthly dump (AB, ~5 minutes)

1. No hosted build in flight and no storefront production deploy in the last hour (the script checks both).
2. ```bash
   OPS_MIGRATION_URL=<postgres role, session pooler> \
   OPS_BACKUP_AGE_RECIPIENT=<age public recipient> \
   OPS_BACKUP_DIR=<off-project folder> \
   scripts/ops-backup/monthly-dump.sh
   ```
3. The script prints the file name, size and sha256 and records a `backup_run` row (`db_monthly`) with the row counts
   of the key tables; Settings › Data and privacy › Backups shows it. Mark the Today task done.

## Quarterly restore drill (AB, ~20 minutes)

1. ```bash
   OPS_MIGRATION_URL=<postgres role> OPS_BACKUP_AGE_IDENTITY=<path to your age key file> \
   scripts/ops-backup/restore-drill.sh "<off-project folder>/ops-YYYYMMDD.dump.age"
   ```
2. The script restores into a throwaway local Docker Postgres of the server's major version and runs
   `apps/ops/scripts/verify-restore.ts`: row counts against the dump's record, one read from each key table through
   the generated client, and three random Storage objects from `ops-backup` checked against `stored_file.sha256`.
   It records a `backup_run` row (`restore_drill`) and a `drill_run` row (`restore`).
3. Optional, to open records: start Ops against the restored database read-only
   (`DATABASE_URL=<restored URL> OPS_READ_ONLY=1 bun run --filter @indus/ops dev`) and open an enquiry, a
   quotation, an order, a supplier and a mail thread.
4. `docker rm -f ops-restore-drill`.

A drill older than `backup.restore_drill_interval_days` (90) puts a task on AB's Today.

## Recovering

| Lost | Do |
|---|---|
| One record (deleted or overwritten) | Restore the latest dump locally (the drill script), read the row, and re-enter it through the app (or, for many fields, an `INSERT … SELECT` reviewed by KB). Never restore a whole table over production. |
| One file | Copy it back from `ops-backup/<bucket>/<path>` to its bucket under a new key and repoint `stored_file.path` (never overwrite a live object). |
| The whole `ops` schema | Supabase point-in-time or daily restore first (it restores the website too: KB decides). If that is not available: restore the latest dump into a new project's database, re-create the roles and grants from `packages/ops-db/migrations` (the `ops_roles_and_schema`, `rls_and_grants` and `s37_security` files), point `DATABASE_URL` at it, and accept that mail since the dump re-syncs from Gmail and money since the dump re-syncs from Zoho. |
