# Indus Operations — rules for `apps/ops` and `packages/ops-*`

Read this file in full before changing anything under `apps/ops`, `packages/ops-core`, `packages/ops-db`,
`packages/ops-ai`, `packages/ops-pdf`, `packages/ops-ui` or `packages/intake`. The root `CLAUDE.md` still applies;
where the two differ for Ops code, this file wins. Every rule has a reason; do not break a rule because the reason
seems not to apply.

Toolchain (since the CI batch #654–#668): Bun workspaces with the exact canary pinned in `package.json`
`packageManager`; `bun check` (TypeScript 7) for types; `bun lint --type-aware` with the root `.oxlintrc.json`;
`bun fmt`; `bun test --parallel --isolate=modules --randomize`. Lint runs once from the repo root, so packages have
no lint script. Git hooks (`hk install`, `hk.pkl`) run format and lint on commit and the CI checks on push.

## 1. What Ops is

Indus Operations is a private, desktop-first console at `operations.indushydraulics.com` that runs the trading cycle
of Indus Hydraulic Power Trading LLC: client enquiry → supplier RFQs → supplier quotes → compare on landed cost →
priced INDUS/Q quotation → client PO → order documents, inspection, freight, delivery, tax invoice → money. Users are
the Owner (KB) and the Helper (AB). The Assistant is an actor that runs server-side on the Anthropic API.

It is separate from the website and its `/admin`: its own app (`apps/ops`, `@indus/ops`), Vercel project
(`indus-operations`, region bom1), Auth.js instance and cookies, Postgres schema (`ops`) and role (`ops_app`),
Inngest app (`indus-operations`), Sentry project and Storage buckets. It shares the public GitHub repository, the
Supabase project and the Vercel team. Gmail is the record of correspondence; Zoho Books is the ledger.

## 2. Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 App Router, React 19, TypeScript strict (`tsconfig.base.json`), `typedRoutes: true` |
| Styling | Tailwind CSS v4 with generated `@theme inline` tokens from `packages/ops-ui/tokens/tokens.json` |
| Components | `@indus/ops-ui` (13 kits, templates T1–T12 + X1, shell). Radix only for Dialog, AlertDialog, Popover, DropdownMenu, Tooltip, Tabs, Slot |
| Data | Prisma 6 client generated to `packages/ops-db/generated/client`, schema `ops`, Supabase Postgres through the Supavisor transaction pooler |
| Auth | Auth.js v5, own instance in `src/lib/auth.ts`: Google (Internal OAuth app, `hd=indushydraulics.me`) or password + TOTP |
| Jobs | Inngest app `indus-operations`, served at `/api/inngest`, function ids `ops.*`, events `ops/*` |
| AI | Anthropic Messages API through `@indus/ops-ai` (server-only). Models: `claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5` |
| Mail | Gmail API for all business mail (sales@, purchase@); Resend for system mail only (visitor acknowledgements, brief, sign-in notices) |
| Files | Supabase Storage, private buckets `ops-mail`, `ops-documents`, `ops-uploads`, `ops-company`, `ops-imports`, `ops-evals`, `ops-backup` |
| PDF | `@react-pdf/renderer` in `@indus/ops-pdf`, from the same `DocumentData` as the HTML `DocumentPage` |
| Tests | `bun test` (unit, guards; files import from `vitest`, which bun test provides), Playwright (e2e, visual regression, local design parity), axe, evals |

## 3. Packages and the dependency rule

1. `apps/ops` may import `@indus/ops-core`, `@indus/ops-db`, `@indus/ops-ai`, `@indus/ops-pdf`, `@indus/ops-ui`,
   `@indus/intake`. Nothing else from the workspace. *Reason: anything shared with the website rebuilds the
   storefront and wipes its ISR cache.*
2. `apps/ops` never imports `@indus/db`, `@indus/ui`, `@indus/email`, `@indus/pdf`, `@indus/domain`, `apps/web/**`
   or `next-auth/react` (enforced by `no-restricted-imports` in the root `.oxlintrc.json`). *Reason: deploy coupling and the wrong auth instance.*
3. `@indus/ops-core` is pure TypeScript + Zod: no I/O, no `node:` imports, no React, no Prisma. Every business rule
   (money, pricing, landed cost, FX, VAT, numbering formats, calendars, send slots, Autopilot levels, identity scan,
   state machines, reference parsing) is written down here and only here. *Reason: one tested home per rule.*
4. `ops-ai → ops-core`; `ops-pdf → ops-core`; `ops-ui → ops-core` (types and format only). `package-deps.test.ts`
   asserts these edges.
5. `apps/web` may import only `@indus/intake` from the Ops side.
6. Lifted website engines are **copied** into `ops-core`, `ops-ai` or `ops-pdf` and adapted there with their tests;
   the originals are not imported and are deleted at cutover cleanup.
7. `@indus/ops-crosscheck` (`packages/ops-crosscheck`, S18-T01) is a private, test-only package: devDependencies
   `@indus/ops-core` and `@indus/domain`, a `test` script and nothing else. No app and no package imports it, so a
   change to it affects neither Vercel project (the S00-T03 ignore-script test has the case). It is the only Ops
   package allowed to see `@indus/domain`, and only to prove the two token formats never verify each other.

## 4. Styling, tokens and type

1. **Tokens only.** Colours, radii, shadows, sizes and z-order come from `packages/ops-ui/tokens/tokens.json`
   (+ the named `ext` block), generated by `bun run --filter @indus/ops-ui tokens` into `src/styles/tokens.css`,
   `theme.css`, `tokens.pdf.ts`. Never edit generated files; `tokens.drift.test.ts` fails if you do.
2. **Bare `io-` utilities**: `bg-io-card`, `text-io-ink-3`, `border-io-line`, `rounded-io-card`, `shadow-io-e2`,
   `w-io-sidebar`. Tailwind's default palette, fonts, radii and shadows are wiped, so `bg-blue-500` or `rounded-lg`
   compiles to nothing, and `token-usage.test.ts` fails on any `io-` class that does not resolve. *Reason: an
   undefined token renders a wrong colour silently.* (Ops does not use the website's `bg-[var(--color-x)]` form.)
3. **No colour literals** (`#hex`, `rgb(`, `hsl(`, `oklch(`) in `className` or `cva` strings.
4. **No inline `style=`** anywhere in `apps/ops/src` or `packages/ops-ui/src`. Data-driven geometry (bars, Gantt,
   progress) is SVG presentation attributes. `packages/ops-pdf` is exempt because `style` is react-pdf's API.
5. **No monospace anywhere.** Never write `font-mono`, `monospace`, `ui-monospace`, `JetBrains`, or a `mono` class.
   `--font-mono` maps to Geist. Part numbers, SKUs, quantities, dates, money and refs are Geist with tabular
   numerals (set globally on `body`). `ops-no-mono.test.ts` fails the build; it scans `apps/ops/src` (every route
   group, `(client)` included), `packages/ops-ui/src` and `packages/ops-pdf/src` (font registration may register only
   Geist and Instrument Serif; `Courier` is banned). The only non-Geist face is the Mail
   kit `Email` part, which renders an outbound email in Arial as the recipient sees it.
6. **Two families.** Geist 400/500/600 for all UI and data; Instrument Serif 400 only for section (40), greeting
   (32), record (30) and document (54) titles. Never put a weight class on a serif element. KPI numerals are
   Geist 500 24.
   *(decision, S02-T09)* next/font's Geist ships only the Google subsets (latin, latin-ext, cyrillic, plus
   vietnamese/cyrillic-ext faces), and none of them carries → (U+2192) or ↗ (U+2197); `latin` has only ↑ and ↓.
   Those two arrows therefore render in the system fallback face. Accepted: they are decorative link affordances
   and their metrics stay within the line box. Do not switch to `next/font/local` or a lucide icon just for them
   without a design decision.
7. **Radius ladder**: `rounded-io-paper` 2 (A4), `-tag` 4, `-ctl` 6 (buttons, fields), `-card` 10 (cards, tables,
   banners, toasts, menus), `-dialog` 14, `-pill` 999. Cards at rest have a 1px `io-line` border and no shadow.
8. **Focus is never removed.** Use the `io-focus` and `io-focus-field` utilities. Reduced motion drops transforms
   and keeps 100 ms fades.
9. **One primary action per view.** If a screen seems to need two, one is secondary. An e2e assertion checks it.
10. **Component conventions**: one file per kit part named after the part; cva variants named after the kit props;
    every variant sets its own border colour; real states are props reflected to `data-state` / `aria-*`, hover
    and focus are CSS; RSC by default, `'use client'` only for state, effects, refs or handlers; no shadcn, cmdk or
    chart libraries (charts and Gantt are SVG); icons are `OpsIcon` (the 13 sidebar paths) and `lucide-react` at
    `strokeWidth={1.75}`.
11. Desktop only (boards are 1440 × 940, minimum 1280; the sidebar collapses to 64 below 1440; below 1024 a
    "built for a desktop browser" notice). Client pages under `(client)` are the one responsive surface, with
    44 px buttons.

## 5. Routes and authorization

1. Route groups: `(auth)` (`/sign-in`, invite, reset, two-factor), `(console)` (everything signed-in inside
   AppShell), `(setup)` (`/welcome`, `/setup/[step]`: the Owner's first run, signed in but drawn without AppShell
   because T11/T9 own the page's `<main>`; each page still calls `requireOpsUser()` and the proxy protects both
   paths), `(client)` (`/q/[token]`, `/d/[token]`, `/s/[token]`, `/u/[token]`, `/q/legacy/[code]`), `(kit)`
   (`/_kit`, `OPS_KIT`-gated, never in production), `api/*`. Every route renders per request: the root layout
   awaits `connection()`, because a prerendered page carries no CSP nonce and the browser refuses its scripts.
   A `loading.tsx` or `template.tsx` must not reach a `'use client'` module, not even through a kit barrel: Next
   renders those boundaries' chunks as `<script>` tags without the nonce (`loading-client-free.test.ts`,
   `tests/e2e/csp.spec.ts`).
2. `src/proxy.ts` is **default-deny**: an explicit allow-list of public paths, each of which verifies itself
   (Auth.js, signed document tokens, Inngest signature, Pub/Sub OIDC JWT, Zoho and Resend signatures, health/live).
   Every response carries `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`, CSP with nonces, HSTS,
   `X-Frame-Options: DENY`. `robots.txt` disallows everything.
3. Authorization never lives in a layout. Every page and every action calls `requireOpsUser()` (or
   `requireOwner()`); the proxy also verifies the session token (`kind === 'ops'`, `sid` not revoked). Never
   default `kind`.
4. Owner-only operations (approve and send a client quotation, approve supplier POs, approve supplier payments,
   bank call-backs, Autopilot and guardrails, numbering, bank accounts, data deletion, pause/resume, export) are
   checked in `defineAction` and, for quotation, PO and payment approvals, again by database triggers.
5. Helper flags (`canSeeMargins`, `canSendSupplierMail`, `canEditChaserRules`) are read from the session's user row
   on the server. Margins are masked in data mappers and in search, not only in the UI.
6. Every data segment has `loading.tsx`, `error.tsx` and `not-found.tsx`. A known-format reference that is missing
   renders the "not imported" state (board 211).
7. Why? is an intercepting route in the `@drawer` slot; record-local drawers use search params.
8. Client pages never read a console session, set `Cache-Control: private, no-store` and
   `Referrer-Policy: no-referrer`, and render only `ClientSafe*` DTOs.

### Client pages (S18, ADR-16)

- **D14, client-page domain: `operations.indushydraulics.com`** (the plan's default, taken on 2026-12-02 in S18;
  awaiting KB's sign-off as the setting `links.public_host`). The routes are host-independent: nothing under
  `(client)` reads the host. Moving to `docs.indushydraulics.com` later needs DNS (Ayush), a Vercel domain and
  alias, `OPS_DOCS_HOST`, and the setting changed; the proxy then serves only client paths and assets on that host
  and 404s everything else (no sign-in redirect there).
- **Token:** `b64url(JSON {typ:'ops-doc', v:1, lid, exp})` `.` `b64url(HMAC-SHA256(OPS_DOC_TOKEN_SECRET,
  'ops-doc.v1.' + payload))` (`ops-core/links/doc-token.ts`; the HMAC is injected, so ops-core stays pure). The
  `ops-doc.v1.` prefix is the domain separator against the website's quote tokens (`@indus/ops-crosscheck`
  proves both directions). The token carries no name, number or email. `OPS_DOC_TOKEN_SECRET_PREVIOUS` verifies
  during a rotation.
- **The row decides.** `ops.share_link` (lid, status active / regenerated / replaced / withdrawn, expiresAt) is
  read on every request (`server/documents/links.ts resolveToken`): regenerate, withdraw, replace and a changed
  expiry act on the next request. A signature failure, unknown lid or wrong prefix is "This link is not valid"
  and nothing else.
- Client pages **never read a session** (no `requireOpsUser`, no `auth()`), never fetch from the browser to
  Supabase, render only from the issued `DocumentVersion.dataSnapshot` and serve the issued PDF bytes.
- Opens are recorded server-side in `after()` (no pixel, no client script): bots and prefetches skipped, no raw IP
  or full user agent stored, device hash salted per day.

## 6. Data access

1. Page reads: RSC → `src/data/*` (`import 'server-only'`) → Prisma. At most two queries per request (or one with
   `include`); keyset pagination at 50 rows; table state in URL search params validated by a Zod schema per index.
2. Mutations: only through `defineAction({ name, schema, roles, handler, audit })` in `src/lib/define-action.ts`,
   returning `Result<T> = { success: true; data: T } | { success: false; error: string; fieldErrors? }`. Zod
   validation, roles from the session, an idempotency key for approve / send / pay, an audit row, then
   `revalidatePath` for the segment and a bump of the affected live-count keys.
3. Segment actions live in `src/app/(console)/<segment>/actions/`; cross-cutting ones in `src/actions/`.
4. No client-side `fetch()` to internal routes. Client panels read through read actions.
5. Prisma is imported only in `src/data/**`, `src/server/**`, `src/inngest/**` and `packages/ops-db`. Domain
   services live in `src/server/<domain>/` and call pure rules in `@indus/ops-core`.
6. Never expose a Prisma error, stack trace, model output or provider error to the browser. Log it to Sentry with
   the request id; return a safe message.
7. Every Assistant mutation of business data goes through `writeTracked()` (field before/after, `actionId`).
8. Money is `numeric(18,4)` + currency, FX `numeric(20,10)` AED per unit; parse and compute money only with the
   `ops-core/money` helpers, never with floats in components.
9. Ids are UUIDv7; human refs (ENQ-, IH-RFQ-, INDUS/…, SO-) are separate unique columns. No generic soft delete.
10. Content and configuration are database rows (`settings_entry`, templates, terms, guardrails, cadences, help,
    numbering patterns, email copy), read through `getSetting(key)`. Never hard-code a threshold, wording or
    pattern that the handoff marks *default*: seed it with `signoffStatus = 'awaiting'`.
11. Environment variables are read only through `src/lib/env.ts` (Zod-parsed at boot; production fails to boot if a
    required one is missing). Never read `process.env` elsewhere.

## 7. Connection budget (ADR-04)

The Supavisor pooler is shared with the storefront and has failed three times. Ops stays at or below 15 clients.

1. `DATABASE_URL` is role `ops_app` through the transaction pooler with
   `pgbouncer=true&connection_limit=1&pool_timeout=20`. Do not raise it.
2. **No database access at build time.** Every route is dynamic; no `generateStaticParams`; CI builds with a dead
   database URL.
3. `/api/gmail/push`, `/api/zoho/webhook`, `/api/webhooks/resend` and `/api/inngest`'s serve handler verify and
   `inngest.send` only; they never touch Prisma.
4. **Never hold a connection across a model call.** Inngest functions do `load → step.run(ai) → step.run(write)`;
   the AI step takes and returns plain data.
5. Every Inngest function is defined with `defineOpsFunction()`, which requires a `lane` (live / bulk / house,
   `src/inngest/plan.ts`) and a `pause` behaviour, and may add one `perKey` limit inside the lane. The plan is
   Inngest Pro since 2026-12-05 (100 concurrent steps and 1M executions a month, account-wide, shared with the
   website); the lanes (3 + 6 + 2) are capped by the `ops_app` connection budget (`OPS_JOB_CONNECTION_BUDGET`, 11 of
   15), not the plan (`docs/infra-decisions.md` §1). `src/inngest/concurrency.test.ts` checks every
   function sits in one lane. A new function picks its lane and adds its row to §16 below; never a slot of its own.
6. Bulk work runs in transactions of at most 500 rows with `step.sleep` between batches, and never within an hour of
   a storefront deploy or an IndexNow burst.
7. `statement_timeout` 15 s on `ops_app`. Every list screen's `WHERE` / `ORDER BY` has an index in the migration
   that creates the table.
8. `/api/health` reports `ops_app` connections and alerts above 12.

## 8. Sending email (ADR-07, ADR-11)

1. **Every email goes through one queue**: an `outbound_email` row (`channel = gmail | system`) with an idempotency
   key, sent by `ops.mail.send`. Nothing else calls `users.messages.send` or Resend.
2. Status is forward-only: `draft → scheduled → (held) → sending → sent | failed | unknown | cancelled | superseded`.
3. The server owns a **5-minute undo** (`undoUntil`); the UI shows the server's remaining milliseconds. Undo returns
   the proposal as it was, with the person's edits kept, and releases any number it consumed.
4. `ops.mail.send` has `retries: 0`. It sleeps to `undoUntil`, computes the send slot (working hours, supplier local
   morning, Ramadan, caps), re-runs `sendGate` (pause, mailbox live, caps, guardrails, `basis_hash`, credit hold,
   identifier check on the exact bytes, attachments present), then claims `scheduled → sending` and sends once.
   An ambiguous result is reconciled by searching Sent for `X-Indus-Outbound`. **Never resend automatically.**
5. Client mail goes from sales@ in the client's thread; supplier mail from purchase@ in the supplier's thread.
   Never switch mailbox for a thread.
6. Outside production every send is recorded as `suppressed_preview` unless the recipient is in
   `OPS_SEND_ALLOWLIST`.
7. The Gmail client wrapper exports an allow-list of methods. Never call delete, trash, untrash, import, insert,
   filters, forwarding, or remove a system label; `gmail-allowlist.test.ts` fails the build. Ops writes only
   `Indus/*` labels.
8. Pause holds queued sends; on resume every held send is re-gated and stale ones become redrafts.

## 9. The Assistant (ADR-08 – ADR-13)

1. The Assistant runs on the Messages API via `@indus/ops-ai` with `OPS_ANTHROPIC_API_KEY`. No Agent SDK, no
   Managed Agents, no dependency on a Claude Code subscription. The SDK Tool Runner is used only for supplier
   research (web search and fetch server tools, per-turn cost check).
2. **Fixed rules (constants in `ops-core/autopilot/levels.ts`, never data):** #20 `send_quotation` and #28
   `supplier_pos` are locked Draft and ask; #32 `supplier_payments` is Never; imported or backfilled mail never
   causes an external effect. `resolveLevel()` can only lower autonomy (property-tested).
3. The Assistant never: sends a client price without the Owner; raises a supplier PO without a person; moves money
   (it prepares a checked payment instruction); deletes, archives or trashes mail; writes an **Unsure** value into
   a record; acts while paused; emails anyone during history import; chases a client about quotation validity.
4. **Numbers are computed in code**, never by the model: money parsing, landed cost, margins, FX, totals, VAT,
   dates. A model may cite a figure only through a placeholder that code fills, and its output is checked for
   stray digits.
5. Every action is one `assistant_action` row with an immutable proposal (headline, reasons with source span ids,
   preview, checks, confidence, unsure items, options, on-approve sentence) and an append-only event trail. One
   `ProposalCard` renders every type. `basis_hash` makes a stale proposal unapprovable.
6. **Why?**: models return verbatim quotes; the server resolves each into a `source_span`. Unresolved means Unsure.
   Confidence (Sure / Likely / Unsure) is computed by code checks, not the model's self-report.
7. Structured output via `output_config.format` (JSON schema) validated with Zod; check `stop_reason` before
   content; one retry with the validation error; refusal → fallback model → Unsure card. No `temperature`; explicit
   `effort`.
8. Model routing lives in the model registry (DB-priced), not in action code: Haiku for classification and
   tie-breaks; Sonnet for extraction, capture, drafting, identifier model check; Opus for research and Compare
   narratives, and as escalation (> 15 pages or > 20% Unsure).
9. Prompts are versioned code: `src/server/assistant/prompts/<action-key>.v<N>.ts`; every `ai_call` row records
   `promptVersion` and cost. Byte-stable system prefixes for prompt caching. Prompts describe mechanisms, never
   counterparties.
10. Every call **reserves budget first** (`ai_budget_reserve`); a refused reservation fails the action with reason
    `budget`. Research has a per-enquiry cap.
11. A prompt or model change runs the eval suite by hand first (`bun run --filter @indus/ops eval …`); scores and cost
    go in the PR. The golden set lives only in the private `ops-evals` bucket.
12. Learned preferences shape wording and choices; they can never override a fixed rule or a deterministic check.

## 10. Identities never cross (ADR-13)

1. A client's identity (names, aliases, domains, emails, contacts, phones, client refs, client part numbers, sites,
   vessels, projects, the ENQ ref) **never reaches a supplier**: not in a body, subject, attachment, file name,
   PDF/XLSX/DOCX metadata or research query.
2. A supplier's identity, supplier refs, costs, margins and internal notes **never reach a client**: not in a
   quotation, relay, regret, client pack or client page.
3. The identifier check (`ops-core/identity` deterministic scan + `src/server/identity/check.ts` model check) runs
   at proposal build, at approval and in `sendGate` for every supplier-bound message and file, and in reverse for
   client-bound output. A deterministic hit hard-blocks. A model finding blocks unless the Owner overrides with a
   logged reason.
4. Builders for client output take only `ClientSafe*` types; builders for supplier output take only
   `SupplierSafe*` types. Do not add a supplier field to a `ClientSafe*` type, ever.
5. The adversarial identifier eval must keep 100% recall.

## 11. Migrations and the database

1. Ops migrations live in `packages/ops-db/migrations/`, named `YYYYMMDDHHMM_ops_<snake_case>.sql`. Get the name
   from `packages/ops-db/scripts/new-migration.sh <snake_name>`; never type a timestamp. Every file is listed in
   `migrations/README.md`. `migration-filenames.test.ts` checks both migration folders and prefix uniqueness across
   them.
2. Write idempotent SQL (`IF NOT EXISTS`, `CREATE OR REPLACE`, `ON CONFLICT DO NOTHING`). Forward-only: never edit
   a file that has been applied anywhere; write a new one.
3. Apply locally with `bun run --filter @indus/ops-db db:apply:local` (refuses non-local hosts). Apply to production
   **before the PR merges**, only after the "no hosted build in flight" check, with
   `(cd packages/ops-db && bunx prisma) db execute --url "$OPS_MIGRATION_URL" --file migrations/<file>.sql`,
   then `bun run --filter @indus/ops-db db:generate`, then the sprint's verification SQL.
4. **Never** `prisma db push`, never `prisma migrate dev` against the shared database. `db:push` is disabled.
5. Lifecycle states are Prisma enums. `ALTER TYPE … ADD VALUE` ships ahead of code; no row may use the new value
   until the deploy with the regenerated client is live. Open vocabularies are text + CHECK or lookup rows.
6. RLS is on for every `ops` table with explicit `ops_app` policies; the schema is not exposed to PostgREST.
   `ops_app` has no privilege on `public`; website data is read only through views owned by `postgres` in `ops`
   and the SECURITY DEFINER functions the architecture names.
7. Append-only tables (`assistant_action_event`, `activity_event`, `auth_event`, `ai_call`, `share_link_event`,
   `zoho_sync_log`) are enforced by grants and triggers. Retention purges run as `ops_maint`.
8. Numbers come only from `ops.allocate_number()` inside the transaction that commits the approval;
   `release_number()` only from undo paths where nothing left the building.
9. Large indexes: `CREATE INDEX CONCURRENTLY` over the direct URL, then check `indisvalid`.

## 12. The public repository

1. **No supplier or principal name, client name, bank detail, IBAN, TRN, address, mail content or real figure** in
   any file, fixture, snapshot, test name, branch name, commit message or PR text. Supplier SKUs and storage keys
   carry no supplier initials.
2. Fixtures use only neutral names: "Example Valve Co", "Sample Client LLC", "TEST BANK", TRN `000000000000000`.
3. The handoff and the plan live outside the repo (`$OPS_DESIGN_REF_DIR`, `$OPS_PLAN_DIR`). Nothing is copied from
   the handoff except token values (via `tokens.json`) and the 13 sidebar icon paths.
4. Before every commit and push run the leak check:
   `git diff origin/main... | grep -qiEf ~/.config/indus/supplier-denylist.txt && echo STOP || echo clean`
   (also on `git diff --cached` and `git log origin/main..HEAD --format=%B`). CI's `repo-leak-guard` repeats it
   with the `SUPPLIER_DENYLIST` secret, and `public-repo-secrets.test.ts` scans for IBAN and TRN patterns.
5. Design-parity screenshots and diffs go to `$OPS_EVIDENCE_DIR` / `$OPS_SCRATCH`, never to the repo. Committed
   visual baselines use neutral fixtures only.

## 13. Testing

1. Vitest everywhere. Tests sit next to the code (`thing.ts` + `thing.test.ts`).
2. Every state machine in `ops-core/state/` has 100% transition coverage. Table-driven tests for send slots,
   calendars, pricing, landed cost, numbering formats, `parseReference`, the identifier scan. Property tests
   (fast-check) for `resolveLevel`.
3. Guard tests that fail the build — never edit one to make a change pass: `ops-no-mono`, `tokens.drift`,
   `token-usage`, `no-colour-literals`, `no-inline-style`, `gmail-allowlist`, `package-deps`, `ops-core-purity`,
   `inngest concurrency`, `migration-filenames`, `public-repo-secrets`, `no-restricted-imports` (root `.oxlintrc.json`),
   `no-payment-without-person`.
4. Playwright projects: `ops-e2e` (disposable Postgres, mocked Google, TOTP path, proxy default-deny, approve/undo,
   `/q` tokens, intake), `ops-visual` (committed baselines on neutral fixtures: `/_kit` and one screen per template),
   `ops-visual-design` (local only: parity with `screens/png/<board>.png` at 1440 × 940, DPR 1, clock frozen,
   `maxDiffPixelRatio 0.02`), `client-mobile` (390 × 844, DOM scan proving no supplier name or cost).
5. axe runs on every route; critical and serious findings fail. Keyboard-only journeys are part of e2e.
6. Evals: synthetic fixtures in `apps/ops/evals/`; the golden set in the private `ops-evals` bucket
   (`OPS_EVALS_BUCKET_READ=1`, local only). Bars: classification ≥ 97% on non-Unsure with Unsure ≤ 8%; extraction
   quantity exact 100%, price exact ≥ 99%; identifier recall 100%.

## 14. Session protocol (every task)

Every task prompt starts from this frame:

```text
Context: Indus Operations, sprint SNN, task SNN-Tnn. Worktree: <path>. Branch: feat/ops-sNN-<slug>.
Read first: apps/ops/CLAUDE.md; 10-architecture.md ADR-<ids>; handoff screens/<section>.md for boards <n…>;
            handoff components/<kit>.md for parts used; the board PNGs in $OPS_DESIGN_REF_DIR/screens/png.
Do: <the task detail>.
Rules: no monospace, no inline style, tokens only; server actions via defineAction; pure rules in ops-core;
       Prisma only in src/data and src/server; no supplier or client names in code, fixtures, commits;
       migrations named $(date +%Y%m%d%H%M)_ops_<name>.sql and listed in the README table.
Verify: bun run typecheck && bun run lint && bun run format:check && bun run test
        bun run --filter @indus/ops test:e2e -- --grep "<board>"          (when the task has a route)
        bun run --filter @indus/ops test:visual:design -- --grep "<board>" (local parity vs PNG)
        git diff origin/main... | grep -iEf ~/.config/indus/supplier-denylist.txt   (must be empty)
Commit: <type>(ops): <summary> (SNN-Tnn) with the attribution trailer.
```

Inside a task: do not commit or push (the builder commits after review); stay inside the task's files; when the
task text and `10-architecture.md` disagree, follow the architecture and say so in the report as a "(decision)";
end with "Stop and report" (files changed, tests and counts, verify output, decisions, anything not done).

## 15. Git, commits and deploys

1. Branch per sprint: `feat/ops-sNN-<slug>`; hotfixes `fix/ops-<slug>`. Never push to `main`. Squash merge only.
2. Conventional Commits. Scopes: `ops` (cross-cutting) or `ops-<area>`: `ops-infra`, `ops-ci`, `ops-db`, `ops-ui`,
   `ops-shell`, `ops-auth`, `ops-settings`, `ops-mail`, `ops-assistant`, `ops-review`, `ops-autopilot`, `ops-today`,
   `ops-intake`, `ops-enquiry`, `ops-directory`, `ops-docs`, `ops-numbering`, `ops-sourcing`, `ops-research`,
   `ops-quotes`, `ops-compare`, `ops-pricing`, `ops-quotation`, `ops-client`, `ops-import`, `ops-zoho`, `ops-cutover`,
   `ops-orders`, `ops-freight`, `ops-money`, `ops-parts`, `ops-notify`, `ops-search`, `ops-tenders`, `ops-reports`,
   `ops-help`, `ops-states`, `ops-security`. Subject ends with the task id, e.g.
   `feat(ops-sourcing): reserve one IH-RFQ ref per trade group (S12-T01)`.
3. Every commit ends with the attribution trailer the session provides.
4. One sprint = one batch PR = one production deploy. Previews are opt-in with `[preview]` in a commit message.
   Content and configuration edits are Settings changes on production, not deploys.
5. Only S00, S19 and S21 change `apps/web` or shared root config. Anything else that would is a plan change.

## 16. Background jobs

Register every function in `src/inngest/functions.ts` through `defineOpsFunction`. Ids `ops.<area>.<verb>`, events
`ops/<area>.<event>` (never `procurement/*`). Crons carry an explicit zone (`TZ=Asia/Dubai …`) unless they run every
few minutes. Every function declares concurrency, retries, idempotency and pause behaviour (`wait`, `skip`,
`record_only`, `exempt`). The full planned catalogue is Appendix E of the prompt book; add a row here when a
function ships.

| Function | Trigger | Lane (+ per key) | Retries | Pause | Sprint |
|---|---|---|---|---|---|
| `ops.system.heartbeat` | cron `*/10 * * * *` | house | 0 | exempt | S00 |
| `ops.mailbox.on-connected` | `ops/mailbox.connected`, `ops/mailbox.reconnected` | live + mailbox · 1 | 3 | exempt | S04 |
| `ops.gmail.sync` | `ops/gmail.notified`, `ops/gmail.poll.tick` (debounce 3 s) | live + address · 1 | 3 | record_only | S04 |
| `ops.gmail.poll` | cron `*/10 * * * *` | house | 1 | skip | S04 |
| `ops.gmail.watch.renew` | cron `TZ=Asia/Dubai 10 3 * * *` | house | 3 | exempt | S04 |
| `ops.gmail.message.fetch` | `ops/gmail.message.fetch` | live | 4 | wait | S04 |
| `ops.gmail.message.fetch.backfill` | `ops/gmail.message.fetch.backfill` | bulk | 4 | wait | S04 |
| `ops.gmail.backfill` | `ops/gmail.backfill.requested`, `ops/gmail.backfill.continue` | bulk | 5 | wait | S04 |
| `ops.mail.send` | `ops/mail.send.requested`; cancelOn `ops/mail.send.cancelled` | live + mailbox · 1 | **0** | exempt (the gate holds) | S04 |
| `ops.mail.send.reconcile` | cron `*/15 * * * *` | house | 2 | exempt | S04 |
| `ops.gmail.health` | cron `*/5 * * * *` | house | 0 | exempt | S04 |
| `ops.mailbox.purge` | `ops/mailbox.purge.requested` (continues itself past 400 batches) | bulk | 2 | exempt | S04 |
| `ops.assistant.run` | `ops/action.requested` (idempotency `event.data.idempotencyKey`) | live + recordKey · 1 | 2 | wait | S05 |
| `ops.mail.route` | `ops/mail.received`, `ops/mail.classified` | live | 3 | wait | S05 |
| `ops.gmail.labels.apply` | `ops/mail.classified`, `ops/mail.linked`, `ops/review.changed` | live + messageId · 1 | 4 | wait | S05 |
| `ops.mail.bounce.soft` | `ops/mail.bounce.soft` (sleeps 24 h) | house | 2 | wait | S05 |
| `ops.assistant.on-resumed` | `ops/assistant.resumed` | house | 2 | exempt | S05 |
| `ops.assistant.backlog` | `ops/assistant.pipeline.enabled` (200 a batch, 2 s apart) | bulk | 2 | wait | S05 |
| `ops.clocks.tick` | cron `*/15 * * * *` (each registered clock, ≤ 200 items) | house | 2 | skip | S06 |
| `ops.autopilot.suggestions` | cron `TZ=Asia/Dubai 30 1 * * *` (earned suggestions; never changes a level) | house | 2 | skip | S07 |
| `ops.budget.rollover` | cron `TZ=Asia/Dubai 5 0 1 * *` (the month's ai_budget row) | house | 2 | exempt | S07 |
| `ops.budget.reservation.sweep` | cron `*/30 * * * *` (settles reservations open 30 min; moved from the heartbeat) | house | 2 | exempt | S07 |
| `ops.budget.thresholds` | `ops/ai.spent` (debounce 60 s; 80 % and 100 % notices once a month) | house | 2 | exempt | S07 |
| `ops.preferences.learn` | cron `TZ=Asia/Dubai 0 1 * * *` (signals → groups ≥ 3 → one Message Batch) | house | 2 | skip | S07 |
| `ops.preferences.batch.poll` | cron `*/10 * * * *` (ended batch → linted Preference rows) | house | 2 | skip | S07 |
| `ops.capture.document` | `ops/document.capture.requested` (cancelOn `ops/document.capture.cancelled`; invokes `ops.assistant.run` for extract_lines) | live + intakeFileId · 1 | 2 | wait | S08 |
| `ops.numbering.continuity` | cron `TZ=Asia/Dubai 45 2 * * *` (website-admin ENQ refs vs the Ops block; notification within 200, out-of-step flag), and `ops/numbering.check.requested` (S11: Check now for one key); S11 adds every seeded sequence's evidence run (Sent mail, website admin) and continuity status | house | 1 | exempt | S08, S11 |
| `ops.supplier.stats` | cron `TZ=Asia/Dubai 30 1 * * *` (supplier figures in pages of 200; reliability paragraph requested on a material change) | house | 2 | skip | S10 |
| `ops.reminders.documents` | cron `TZ=Asia/Dubai 0 8 * * *` (mark expired, suspend lapsed line cards, #16 reminders at 60/30/7, Indus's own documents, re-screen due) | house | 2 | skip | S10 |
| `ops.rfq.ref.sweep` | cron `TZ=Asia/Dubai 50 2 * * *` (IH-RFQ refs reserved 30 days with nothing sent, or on an ended enquiry, released with the reason; 100 a night) | house | 2 | skip | S12 |
| `ops.rfq.draft` | `ops/rfq.draft.requested` (Draft N RFQs on board 134: one email per supplier with opener, reply-by, RFQ PDF and identifier check; then the send_supplier_rfqs card) | live + rfqId · 1 | 1 | wait | S12 |
| `ops.rfq.sent` | `ops/rfq.sent` (a supplier RFQ left: its Gmail message gets Indus/RFQ, created on first use); S14: `ops/rfq.withdrawn` (a supplier closed quietly: its RFQ message gets Indus/Withdrawn); S17: `ops/quotation.sent` (a client quotation left: Indus/Quotation) | house | 3 | exempt | S12, S14, S17 |
| `ops.research.run` | `ops/research.requested` (one run's queued sweeps, regions in order; each sweep, candidate verification and cache write its own step; stop and cap checked before every sweep; a query naming the client fails the run) | bulk + enquiryId · 1 | 1 | wait | S13 |
| `ops.chase.schedule` | cron `TZ=Asia/Dubai 0 9 * * 1-5` (UAE holidays skipped), `ops/rfq.recipient.changed`, `ops/contact.out_of_office` (recipients on that contact wait and reply-by moves past the return; then every sent recipient re-planned: No reply after reply-by, the next chaser drafted and checked, one chase_suppliers card per (rfq, n), the escalation after the last; cron only: a withdraw_rfq card for each enquiry closed with RFQs still open, supplier research for an RFQ every supplier regretted) | house | 2 | skip | S14 |
| `ops.follow_up.tick` | cron `TZ=Asia/Dubai 30 8 * * 1-5` (UAE holidays skipped): every sent Operations quotation not paused, decided or superseded planned on its client's cadence; each touch due today becomes `follow_up_reminders` (#21, a task) or `follow_up_emails` (#22, a draft), sourceVersion `<anchor>:<step>` | house | 2 | skip | S22 |
| `ops.po.received` | `ops/po.received` (#24 opened a PO check): one `po_received` notification to everyone, linking the PO check | house | 1 | exempt | S22 |
| `ops.reminders.advance` | cron `TZ=Asia/Dubai 0 9 * * 1-5` (each due advance reminder on an unpaid proforma of an order in Advance asks #27, Draft and ask; a paid one is skipped), `ops/order.advance.requested` (the OA and PI left: the reminder steps planned on UAE working days 0/7/14), `ops/order.advance.received` (the advance matched at the release percentage: the order's held supplier PO emails get their undo window and go) | house | 2 | skip | S24 |
| `ops.production.status` | cron `TZ=Asia/Dubai 0 9 * * 2`: each supplier PO acknowledged or in production with no status reply or new ready date in 7 days asks #29 production_chasing (the weekly status request, once per ISO week); a chase sent after N unanswered ones makes one call task for the Owner | house | 2 | skip | S25 |
| `ops.shipping.checklist` | cron `TZ=Asia/Dubai 30 8 * * 1-5`: #30 document_checklist_reminders, Do quietly: each shipping document still missing on an order in freight or shipped, past its collection date (supplier) or ETA (freight), becomes one Today task a day for the Helper (the Owner for Indus-issued ones); never emails anyone | house | 2 | skip | S26 |
| `ops.reminders.payments` | cron `TZ=Asia/Dubai 0 9 * * 1-5`: unpaid tax invoices past due become overdue and each client's credit hold is set or cleared (money.creditHoldOverdueDays); then each due #31 payment_reminders step of an unpaid, undisputed invoice asks #31 (Draft and ask; −7, due, +7, +14 on working days) and the call step makes one task for the Owner | house | 2 | skip | S27 |
| `ops.exceptions.detect` | cron `TZ=Asia/Dubai 45 8 * * 1-5`: each damage or shortage remark on a delivery accepted with remarks (last 30 days) not claimed yet asks `claim_draft` (Draft and ask, sourceVersion `<orderLineId>:<kind>`); a supplier PO past its ready date by `exceptions.supplierSilentWorkingDays` with three chases unanswered and no live supplier issue opens one (silent). Never emails anyone | house | 2 | skip | S28 |
| `ops.parts.stats.refresh` | cron `TZ=Asia/Dubai 30 1 * * *`: every part's `ops.part_stat` row rewritten in batches of at most 500 (one step each, 2 s apart): asks and clients in 6 and 12 months, suppliers quoted, last supplier and Indus price, win rate by value, price trend, on the website. Never emails anyone | house + "parts-stats" · 1 | 2 | skip | S29 |
| `ops.catalogue.suggest.scan` | cron `TZ=Asia/Dubai 0 2 * * 1-5`: part_stat sets each part's catalogue suggestion status against `parts.catalogue_suggest` (sent, drafted, published and declined never move back); suggestions the website failed on (5xx, network) are retried, at most 3 attempts. New sends are the Owner's | house + "catalogue-suggest" · 1 | 2 | skip | S29 |
| `ops.catalogue.status.sync` | cron `TZ=Asia/Dubai 15 2 * * *`: a sent or drafted suggestion whose product is now in `ops.catalogue_product_v` becomes published; the part gets its catalogue link and website URL | house + "catalogue-sync" · 1 | 2 | skip | S29 |
| `ops.notify.resolve.sweep` | cron `TZ=Asia/Dubai */30 7-21 * * *`: distinct keys of open notifications older than 30 minutes in a resolver family (server/notify/resolvers.ts), newest first, 500 a run; a done one is closed for every user (resolvedReason 'sweep'). Never emails anyone | house + "notify-sweep" · 1 | 1 | skip | S30 |
| `ops.notify.dispatch` | `ops/notification.created` (one per created or bumped row, event id `notif:<id>:<ms>`): routed by ops-core `routeNotification` (the person's channels, quiet hours, weekend mode, travel mode; the locked safety alerts always at once); push to every live subscription (a bump within 10 minutes does not push again) and one system email (`notification_email`, key `notif-email:<id>`) now, or held to the quiet end and delivered then unless resolved or read | live + userId · 1 | 3 | exempt | S30 |
| `ops.brief.morning` | cron `TZ=Asia/Dubai 30 7 * * 1-5` (UAE holidays skipped): each active person with the brief on gets it at their brief time (none before 07:30), built from their Today (refs, fixed kind labels and counts only) and the `morning_brief` template; one system email a day (key `brief:<userId>:<date>`) | house + "brief-morning" · 1 | 2 | skip | S30 |
| `ops.brief.evening` | cron `TZ=Asia/Dubai 30 18 * * 1-5` (UAE holidays skipped): the evening summary for people who turned it on (off by default), template `evening_summary`, key `evening:<userId>:<date>` | house + "brief-evening" · 1 | 2 | skip | S30 |
| `ops.search.reindex` | `ops/search.reindex.requested` (`{ kind? }`; Settings › Data "Rebuild search index", never scheduled): every indexed kind (or the one asked) through `ops.reindex_search_documents` in batches of 500, a step each, 1 s apart; the first batch of a kind drops orphan rows | bulk + "search-reindex" · 1 | 2 | exempt | S31 |
| `ops.record_operation.expire` | cron `TZ=Asia/Dubai */15 * * * *`: link, move and merge operations past their 5-minute undo become expired; snapshots older than 30 days are stripped (ids kept) | house + "record-op-expire" · 1 | 1 | exempt | S31 |
| `ops.tender.plan.watch` | cron `TZ=Asia/Dubai 15 * * * *`, `ops/tender.flagged`, `ops/tender.dates.changed`: each tender being prepared (or closed within two days) has its working-back plan recomputed (date maths, so it runs while paused; the tender_plan log row waits); a step late for the first time notifies the enquiry's owner once (`tender-step-late:<tenderId>:<step>`); closing passed unsubmitted → missed; a reply-by move drafts one RFQ update per RFQ and asks rfq_change_followup (Draft and ask). Never emails anyone | house + "tender-plan" · 1 | 2 | exempt | S32 |
| `ops.tender.makes.check` | `ops/quote.confirmed`, `ops/tender.requirements.extracted`: on a tender enquiry, asks approved_makes_check for the tender (each confirmed offer against the buyer's approved makes for its commodity; remembered lists; Haiku only for lines no list's words place). Never emails anyone | house + enquiryId · 1 | 2 | wait | S32 |
| `ops.tender.bidpack.build` | `ops/tender.bidpack.build.requested` { tenderId, requestedById? } ("Build" on board 176): items refreshed and build v<n> opened; compliance statement and deviation list rendered (client-safe data, ops-pdf), priced schedule filled from an Owner-approved quotation; every file's name, metadata and text through the reverse identifier check (a supplier identifier fails the build with the finding); merged PDF (empty Author and Producer) and ZIP (fflate) stored under ops-documents/tenders/<tenderId>/v<n>/. Never submits | bulk + tenderId · 1 | 1 | exempt | S32 |
| `ops.reports.insights` | `ops/report.insights.requested` { report, periodKey, scopeKey } (a report page whose stored note does not match the current facts; event id per report, period, scope, data hash and day): facts loaded from the report views; one Sonnet call (low effort, report_insights@1, purpose summarise) over the facts only; each insight kept only when verifyInsight passes (numbers from cited facts, no stock words, ≤ 220 characters, no company names for a masked scope); stored in `report_insight` with the facts and prompt version. Never called from a request | bulk + global key · 1 | 1 | skip | S33 |
| `ops.export.all` | `ops/export.requested` { exportId } (Owner's Export everything on board 217; event id export:<id>): one CSV per record type from an explicit column list (no secrets, tokens, full bank numbers or mail bodies; threads as Gmail links) in pages of 500 rows to ops-backup/exports/<id>/csv; ZIP parts of at most 1 GB with manifest.json (SHA-256 per part) as stored files; a random link token stored hashed with export.link_hours expiry, generated and emailed to the requester in one step; an in-app notification. Failure removes partial objects and tells the Owner | bulk + global key · 1 | 2 | exempt | S34 |
| `ops.retention.purge` | cron Sun 02:00 GST + `ops/retention.purge.requested` (Owner's Run purge now): as ops_maint only, past retention.years (Dubai calendar) clears message bodies and raw/HTML copies and purges mail files (Storage object removed, file marked purged), never generated documents, extracted data or Gmail; old export objects 7 days after their link expired; batches of 500 with 2 s gaps; waits 1 h when ops_app has more than 10 connections; dry run (default) only counts; one receipt (activity_event retention_purge, counts only) | bulk + global key · 1 | 2 | skip | S34 |
| `ops.token.rekey` | `ops/security.rekey.requested` { requestedById } (Owner, only with two keys and the newest active): every sealed column in lib/crypto-registry.ts re-sealed with the active key and the same additional data, 500 rows a page, each update conditional on the old value; receipt with counts per column (key_rotation) | bulk + global key · 1 | 2 | exempt | S34 |
| `ops.revision.ready` | `ops/enquiry.revision.applied`, `ops/quote.confirmed`: when every line a client revision sent back has a price again (at once with no supplier impact), the revision quotation R<n> is drafted (kind revision, base number kept) and priced by the S17 engine; one open revision per quotation | house + enquiryId · 1 | 2 | wait | S23 |
| `ops.supplier.validity.watch` | cron `TZ=Asia/Dubai 0 9 * * 1-5`: sent Operations quotations (at most 200) whose supplier prices lapse within `supplier_hold.watchDaysAfterSend` and before the client's decision date get one `ask_price_hold` (#23, Draft and ask) per short supplier; never drafts to a client. The one reminder after N working days is the `supplier.hold_reply` clock in ops.clocks.tick | house | 2 | skip | S23 |
| `ops.rfq.change` | `ops/enquiry.lines.changed` (lines changed after sending: per touched RFQ an rfq_change, lines as sent updated, captured quote lines on a changed line marked stale; one checked update per affected supplier, a supplier on leave dated to their return; one rfq_change_followup card per change; an RFQ left empty asks withdraw_rfq) | house | 2 | wait | S14 |
| `ops.rfq.question` | `ops/rfq.question.received` (a supplier's question on an RFQ: read with verbatim quotes, reply-by paused, routed by the enquiry's toggles: an answer the enquiry holds shared back (#15), the rest bundled for the client (#14)) | live + messageId · 1 | 2 | wait | S14 |
| `ops.fx.fetch` | cron `TZ=Asia/Dubai 0 6,8,10 * * 1-5` (the Central Bank daily rates: 06:00, retried at 08:00 and 10:00 only while today is not stored; UAE holidays skipped; sanity-checked, a failing row keeps yesterday's marked stale; a stored day logs update_fx_rates and emits `ops/fx.rates.stored`) | (S34: also `ops/fx.fetch.requested` from "Fetch now" on board 218, one per hour) | house | 2 | exempt | S15 |
| `ops.quote.capture` | `ops/quote.capture.requested` (a reply classified supplier_quote, or a manual drop: load → capture with no connection held (capture_supplier_quote@1, spans, code-parsed money, mapping) → persist per message (duplicate / fragment / v2 / new, exceptions, FX lock, recipient outcome) → #17 card or automatic confirm, ask_open_copy for an unclear currency or unreadable copy, a portal task; labels re-planned) | live + messageId · 1 | 2 | wait | S15 |
| `ops.landed.compute` | `ops/quote.confirmed` (a quote the Assistant confirmed on its own; a person's confirm lands in the request after its commit): every mapped line landed in AED from the FX locked at capture, rate cards, HS duty, lessons and people's overrides; an unchanged inputs hash writes nothing | house + enquiryId · 1 | 2 | exempt | S16 |
| `ops.fx.reprice.check` | `ops/fx.rates.stored` (every open quotation, at most 500, compared with the FX snapshot it was priced on; a cost currency moved past `fx.repriceThresholdPct` raises one #19 "FX moved" card per quotation and rate date, and an in-app fx_moved notification) | house | 2 | skip | S17 |
| `ops.intake.consume` | `ops/intake.received` (the website's fast path after its transaction, event id `intake:<outbox id>`): the outbox row → submission, client, enquiry or call-back in one transaction with the claim; then the message and files into a website intake batch, ops/enquiry.created, ack_website, #7 or the quick read, each its own step | live | 4 | exempt | S19 |
| `ops.intake.sweep` | cron `*/2 * * * *` (outbox rows older than 2 minutes and not consumed, 50 a run, oldest first, each through the same steps; the claim makes a race with consume harmless) | house | 1 | exempt | S19 |
| `ops.intake.health` | cron `*/5 * * * *` (oldest unconsumed row past `intake.alerts.silenceMinutes`: one intake_not_reaching notification and the monitor not reaching; resolved when it clears) | house | 0 | exempt | S19 |
| `ops.visitor.mail.send` | `ops/visitor.mail.requested` (ack_website's effect; cancelOn `ops/visitor.mail.cancelled`): sleeps the 5-minute window, re-checks the action and the route, sends once through Resend with key `visitor:<actionId>` | live | **0** | wait | S19 |
| `ops.callback.alert` | `ops/callback.created` (cancelOn `ops/callback.called` by `data.id`): sleeps to the reminder (promise less 15 working minutes) and to the promise; each raises callback_overdue in-app and emails the Owner until Web Push (S30), only while the call-back is open | house + id · 1 | 2 | exempt | S19 |
| `ops.resend.event` | `ops/resend.event` (the Resend webhook, verified, enqueues `{ type, emailId }` only): the outbound_email row's deliveryStatus, forward only; a bounce or complaint marks the contact (bouncedAt, tracked) | house | 3 | exempt | S19 |
| `ops.zoho.poll` | cron `TZ=Asia/Dubai */15 8-17 * * 1-5`, hourly outside working hours and at weekends (two more crons); the handler checks the work calendar (contacts, estimates, invoices, customer payments newest change first to the cursor less 10 min; zoho_object_map upserts and INDUS/Q observations; never creates a company, quotation or payment) | house + "zoho-org" · 1 | 3 | exempt | S20 |
| `ops.zoho.push` | `ops/zoho.push.requested` (idempotency type:id:version): check before create, then dry_run (log the payload, call nothing that writes) or live (refused while read-only) | house + "zoho-org" · 1 | 3 | wait | S20 |
| `ops.import.history` | `ops/import.requested` (cancelOn `ops/import.paused` by jobId): the job's stages in order, one page a step; cursor, counts and a progress sample written inside each page's step; a busy pooler (ops_app > 10 or > 45 backends) sleeps 5 min; a submitted Message Batch waits for `ops/import.batch.ended`; never emails anyone | bulk + jobId · 1 | 5 | exempt | S20 |
| `ops.import.batch.poll` | `ops/import.batch.submitted` (one run per batch, idempotency batchId): sleeps 5 min between status checks up to a day (no standing cron), hands the ended batch's results to its stage, emits `ops/import.batch.ended` | bulk + batchId · 1 | 3 | exempt | S20 |
| `ops.import.undo` | `ops/import.undo.requested` (idempotency jobId): untouched imported records removed children first, 500 a step, 2 s apart; touched or in-use records kept and listed; never calls Gmail or Zoho | bulk + "import-undo" · 1 | 3 | exempt | S20 |
| `ops.import.accept` | `ops/import.accept.requested`: "Accept n Sure" for long lists, Sure candidates only, 500 a transaction | bulk + jobId · 1 | 2 | exempt | S20 |

## 17. Assistant actions

Action keys are the constants in `packages/ops-core/src/autopilot/keys.ts`, seeded into `ops.autopilot_action_def`
by S03-T06. A later sprint adds a key with one `INSERT … ON CONFLICT DO NOTHING` in its `<ts>_ops_sNN_action_defs.sql`,
the key in `ACTION_KEYS`, and (if it emails anyone outside Indus) the key in `SENDS_EXTERNALLY`, in one commit;
`autopilot-catalogue.guard.test.ts` parses every such migration and fails on a mismatch. Priced client sends
(`PRICED_CLIENT_SENDS`: #20, #26, #27, #31) are locked or capped at Draft and ask, and the send gate refuses a
priced client email without a person's `approvedById`. Each action is a module
`src/server/assistant/actions/<kebab-key>.ts` (gather → propose → verify → decide by level → effect → record),
with its prompt in `src/server/assistant/prompts/<kebab-key>.v<N>.ts` when it calls a model. The full mapping is
Appendix F of the prompt book.

## 18. Website intake and the intake route runbook (S19)

The website's forms and call-back popup reach Ops through the outbox `public.ops_intake_event`, written in the
storefront's own transaction (ADR-23, C25). Ops reads it only through `ops.intake_event_inbox`
(`src/server/intake/inbox.ts` is the one module that touches it). `public.store_settings."intakeRoute"` decides
what the website does; the view `ops.intake_route_status` shows it read-only.

| Route | Website | Ops | Visitor acknowledgement |
|---|---|---|---|
| `admin` | records and emails as before; writes no outbox row | nothing arrives | the website's email (visitor in CC) |
| `both` (dark run) | also writes one outbox row per submission | records everything; links the website's alert email by `X-Indus-Intake` (S19-T07) | still the website's email; `ack_website` records "skipped" |
| `ops` (S21 cutover) | writes the row; drops the visitor from CC | records everything | Ops, through the system sender (`ack_website`) |

"We tried to call you" is sent by Ops on `both` and `ops`: the website has no such email.

**Flip to `both`** (production, after the S19 deploy is Ready and its migrations are applied):

```bash
# 1. nothing building on either Vercel project (vercel api "/v6/deployments?state=BUILDING,QUEUED,INITIALIZING")
# 2. from apps/ops, as the postgres role (ops_app has no right on public):
OPS_MIGRATION_URL=<postgres URL> bun scripts/record-intake-route-change.ts --to both --reason "Start the S19 dark run"
# 3. Settings › Intake › Send a test submission → "Test received at hh:mm"
```

The script reads the route, sets it and writes one activity row ("Intake route changed admin → both · …") in one
transaction; it refuses without `--reason`, on a no-op, and from `admin` straight to `ops`. A flip done by SQL is
recorded afterwards with `--record-only`.

**Monitor** (daily during the dark run): the "Dark run" card on Settings › Intake (written by the website vs
recorded by Ops vs waiting, slowest consume) and, as postgres, `psql "$OPS_MIGRATION_URL" -f
scripts/intake-dark-run-report.sql` (read-only; the second result must be empty). `ops.intake.health` raises
"Website forms are not reaching Operations" after `intake.alerts.silenceMinutes` of unconsumed rows; a failed test
submission raises the same banner.

**Roll back to `admin`** (forms not reaching Ops and not fixed):

```bash
OPS_MIGRATION_URL=<postgres URL> bun scripts/record-intake-route-change.ts --to admin --reason "Roll back: <why>"
```

Nothing is lost: the website kept recording and emailing every form, and rows already in the outbox stay there.
When Ops is fixed, the sweep (`ops.intake.sweep`, every two minutes) replays every unconsumed row exactly once
(the claim and the records commit together); then flip back to `both` with the script. From S21 the switch is
Settings › Data › Cutover and this runbook is its fallback.

## 19. The cutover from the website admin (S21)

Run once, from Settings › Data › Cutover (board 237), in order; every step records who, when and its evidence, and
steps 2 and 7 need the Owner's sign-off. Part 1 (merged, #708) is the tooling in Ops; part 2 is the storefront batch,
held until the preconditions hold (history import reviewed, five working days of dark run with no sweep alert, the
Inngest plan, KB's step-7 sign-off). Part 2 ships, in one storefront deploy:

- the website migration `freeze_legacy_quote_and_enquiry_numbering` (applied by hand after the final legacy delta is
  reviewed, before INDUS/Q is seeded; rollback SQL in its header and on step 2; rehearsed by
  `scripts/cutover/rehearse-rollback.sh`, localhost only);
- the admin Operations group removed and its screens replaced by "Enquiries have moved to Indus Operations →";
- the website Inngest app without `quote.expiry-reminder`, `quote.auto-expiry` and procurement research (7 functions);
- `/quote/<code>` and `/api/quotes/<code>/pdf` redirected to `/q/legacy/<code>` here, the token unchanged;
- **Retired and deleted** (lifted into ops-core / ops-ai earlier, ADR-30): `apps/web/src/lib/{enquiry-inbox,
  research-inline,build-estimate-input,supplier-research,supplier-contacts,offer-extraction,attachment-extraction}`,
  `apps/web/src/inngest/procurementResearch.ts`, the admin enquiries/RFQs/suppliers/accounts pages and their actions,
  `packages/domain/src/{procurement,enquiry}` and `rfq-state-machine.ts`. Kept: `lib/rfq-intake.ts` (the live
  storefront forms use it) and `quote-access-token.ts` (the forms still sign their confirmation links).

`ops_drop_import_role` is applied after the delta review, with `OPS_IMPORT_DATABASE_URL` removed from indus-operations.
