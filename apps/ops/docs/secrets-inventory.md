# Secrets and configuration inventory (Indus Operations)

S37-T01. **Names only.** No value, host or account identifier belongs in this file. Values live in Vercel
(project `indus-operations`) and, for local work, in `apps/ops/.env.local` (git-ignored). `src/lib/env.ts` is the
only reader; production fails to boot when a required one is missing.

Scope: **P** production, **V** preview, **L** local, **S** shell only (scripts, never a deployment).
Last rotated: filled in by Ayush when a rotation happens; "—" means never rotated since it was generated.

| Variable | Purpose | Scope | Generated | Rotation | Last rotated |
|---|---|---|---|---|---|
| `DATABASE_URL` | `ops_app` through the transaction pooler (`connection_limit=1`) | P V L | Supabase role password (Ayush) | yearly, on staff change | — |
| `DIRECT_URL` | Direct connection for scripts | P V L | Supabase | with `DATABASE_URL` | — |
| `OPS_MAINT_DATABASE_URL` | `ops_maint` (retention purge, re-key) | P L | Supabase role password (Ayush) | yearly | — |
| `OPS_IMPORT_DATABASE_URL` | History import role | L S | Supabase | per import | — |
| `OPS_MIGRATION_URL` | postgres role for migrations | S | Supabase | yearly | — |
| `APP_ENV` | production / preview / local / test | P V L | — | — | — |
| `NEXT_PUBLIC_OPS_BASE_URL` | Console origin for links | P L | — | — | — |
| `AUTH_TRUST_HOST` | Auth.js behind Vercel | P V | — | — | — |
| `OPS_AUTH_SECRET` | Auth.js JWT encryption | P V L | `openssl rand` | yearly | — |
| `OPS_STATE_SECRET` | OAuth `state` HMAC (Gmail, Zoho) | P L | `openssl rand` | yearly | — |
| `OPS_TOKEN_KEYS` | AES-256-GCM keys by id (mail and Zoho tokens, TOTP, IBANs) | P V L | `openssl rand` | yearly and on suspicion; re-key job after | — |
| `OPS_TOKEN_KEY_ACTIVE` | Id of the key new seals use | P V L | — | with `OPS_TOKEN_KEYS` | — |
| `OPS_DOC_TOKEN_SECRET` | Client document link HMAC | P V L | `openssl rand` | yearly | — |
| `OPS_DOC_TOKEN_SECRET_PREVIOUS` | Verifies old links during a rotation | P (during rotation) | the old current value | removed when old links expire | — |
| `QUOTE_TOKEN_SECRET` | Verifies legacy website quote links (`/q/legacy`) | P L | website's value | with the website | — |
| `OPS_WEBSITE_SIGNING_SECRET` | Catalogue suggestion calls to the website | P L | `openssl rand` | yearly | — |
| `OPS_WEBSITE_SUGGEST_URL` | Website endpoint for catalogue suggestions | P L | — | — | — |
| `GOOGLE_OPS_CLIENT_ID` | Google OAuth (sign-in, Gmail) | P L | Google Cloud (Ayush) | on staff change | — |
| `GOOGLE_OPS_CLIENT_SECRET` | Google OAuth | P L | Google Cloud (Ayush) | on staff change | — |
| `GOOGLE_WORKSPACE_DOMAIN` | `hd` restriction | P V L | — | — | — |
| `GMAIL_PUBSUB_TOPIC` | Gmail watch topic | P L | Google Cloud | — | — |
| `GMAIL_PUSH_AUDIENCE` | Pub/Sub OIDC audience check | P L | — | — | — |
| `GMAIL_PUSH_SA_EMAIL` | Pub/Sub push service account check | P L | Google Cloud | — | — |
| `ZOHO_CLIENT_ID` | Zoho Books OAuth | P L | Zoho API console (Ayush) | on staff change | — |
| `ZOHO_CLIENT_SECRET` | Zoho Books OAuth | P L | Zoho API console (Ayush) | on staff change | — |
| `ZOHO_API_BASE_OVERRIDE` | Drill fault proxy (refused in production) | L | — | — | — |
| `OPS_ANTHROPIC_API_KEY` | Messages API (own workspace, spend limit) | P L | Anthropic console (Ayush) | yearly | — |
| `OPS_ANTHROPIC_BASE_URL` | Drill fault proxy (refused in production) | L | — | — | — |
| `INNGEST_SIGNING_KEY` | Inngest request signing (fallback key during rotation) | P V L | Inngest | yearly, with fallback | — |
| `INNGEST_EVENT_KEY` | Sending events | P V L | Inngest | yearly | — |
| `INNGEST_DEV` | Local dev server | L | — | — | — |
| `RESEND_OPS_API_KEY` | System mail | P L | Resend | on suspicion | — |
| `RESEND_OPS_WEBHOOK_SECRET` | Resend webhook signature | P L | Resend | on suspicion | — |
| `ZOHO_WEBHOOK_SECRET` | Zoho Books workflow webhook key (S27; optional, polling still syncs without it) | P L | Ayush (`vercel env add`), same value in the Zoho workflow header | on suspicion | — |
| `SUPABASE_URL` | Storage | P L | — | — | — |
| `SUPABASE_SECRET_KEY` | Storage (server only) | P L | Supabase | yearly | — |
| `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` | Error reporting (server / browser through the tunnel) | P | Sentry project `indus-operations` | on suspicion | **not set in production (SR-09)** |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` | Source-map upload at build | P (build) | Sentry | on suspicion | not set |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push | P L | `web-push generate-vapid-keys` | on suspicion | not set (held, S30) |
| `OPS_DOCS_HOST` | D14 neutral client host | P (when used) | — | — | not set |
| `OPS_READ_ONLY` | Preview read-only switch | V | — | — | — |
| `OPS_SEND_ALLOWLIST`, `OPS_TEST_RECIPIENTS` | Non-production send allow-list | V L | — | — | — |
| `OPS_KIT`, `OPS_DRILL_MODE`, `OPS_SESSION_REVOCATION_TTL_MS` | Kit, drills, tests | L | — | — | — |
| `OPS_E2E_AUTH`, `OPS_E2E_GOOGLE_ISSUER`, `OPS_E2E_MAIL_SINK` | e2e only (refused in production) | L | — | — | — |

## Vercel comparison (2026-12-04, names only)

- **Production (24):** every required variable above is present. Missing and expected: Zoho (not connected yet),
  VAPID (held), website signing pair (catalogue suggestions not live), `OPS_DOC_TOKEN_SECRET_PREVIOUS` (no rotation
  under way). **Missing and not expected: `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN`** (SR-09).
- **Preview (12):** `INNGEST_*`, `OPS_AUTH_SECRET`, `OPS_DOC_TOKEN_SECRET` and `OPS_TOKEN_KEYS` are records of
  their own (not shared with production). No Google, Zoho or Anthropic credential. `DATABASE_URL`, `DIRECT_URL`,
  `AUTH_TRUST_HOST`, `GOOGLE_WORKSPACE_DOMAIN` and `OPS_TOKEN_KEY_ACTIVE` are shared records with production: the
  preview runs against the production database as `ops_app` with `OPS_READ_ONLY` and sends suppressed (SR-10).
- Nothing unexpected in production.
