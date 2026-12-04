# Security review, December 2026 (S37-T01)

One deliberate pass over Indus Operations before it is declared live: headers and CSP, dependencies, secrets and
their scoping, the proxy's public allow-list, RLS and grants, Helper masking, and key rotation. No secret, host,
account or counterparty name appears here. Checks against production were read-only `SELECT`s and anonymous HTTP
requests.

## Findings

| Id | Area | Severity | Finding | Fix | Test |
|---|---|---|---|---|---|
| SR-01 | Dependencies | **High** | `next` 16.2.4 (critical and high: proxy bypass via segment-prefetch and route-parameter injection, Server Action DoS, image-optimizer RCE), `next-auth` 5.0.0-beta.31 / `@auth/core` 0.41.2 (critical: an auth check can fail open on a configuration error; homoglyph `@` in email normalisation), `@sentry/nextjs` 10.51 (critical: middleware bypass through the tunnel route), `sharp` 0.34.5 (libvips CVEs), `zod` 4.4.1 (memory exhaustion). | Ops only: `next` 16.5.0, `next-auth` 5.0.0-beta.32 (`@auth/core` 0.41.3), `@sentry/nextjs` 10.78.0, `sharp` 0.35.6, `zod` 4.6.7 (ops-core, ops-ai, ops-db, ops). The website keeps its own pins (separate lock entries), so this does not rebuild the storefront. | `bun audit`; full unit suite; `next build` with a dead database; ops-e2e security specs |
| SR-02 | Monitoring | **Medium** | Browser errors were never reported: Next.js 16 loads browser instrumentation only from `instrumentation-client.ts`, and `sentry.client.config.ts` was ignored. | Moved to `src/instrumentation-client.ts` (scrubbing kept). | build output; `csp.spec.ts` (no violation from the SDK) |
| SR-03 | CSP | **Medium** | `connect-src` allowed the Sentry ingest host to every page script; the nonce was base64 of a UUID string (122 random bits). | SDK events go through a same-origin tunnel (`/monitoring`, `tunnelRoute`); no Sentry host in the CSP. Nonce: 16 bytes from `crypto.getRandomValues`. Violations report to Sentry's security endpoint through `report-to csp` + `Reporting-Endpoints` (browser-sent, outside `connect-src`). Client pages' `form-action` narrowed to `'self'`. | `security-headers.test.ts`, `proxy.test.ts`, `security-headers.spec.ts`, `csp.spec.ts` |
| SR-04 | Database | Low | 11 functions in `ops` were executable by `PUBLIC`. The S00 `ALTER DEFAULT PRIVILEGES IN SCHEMA ops REVOKE … FROM PUBLIC` cannot remove the global default `EXECUTE` (a per-schema default only adds), so functions created later without their own `REVOKE` kept it. Not reachable (no `USAGE` on `ops` for `anon`/`authenticated`; `ops` not exposed to PostgREST). | Migration `202612040915_ops_s37_security.sql`: those functions granted to `ops_app` and `ops_maint` by name and revoked from `PUBLIC`; standing `REVOKE`s on schema, tables, sequences and functions from `PUBLIC`/`anon`/`authenticated`; connection limits and settings re-asserted. | `server/privacy/grants.db.test.ts` (fails on the next function that forgets) |
| SR-05 | Proxy | Low | `/api/zoho/webhook` was allow-listed but no such route exists. | Removed from the allow-list. | `public-paths.test.ts`, `proxy.allowlist.test.ts` |
| SR-06 | Proxy | Low | The SDK's tunnel rewrite relays to any Sentry org and project named in the query: an open relay to Sentry ingest through our origin. | The proxy 404s a tunnel request whose `o`/`p`/`r` do not match this app's DSN, and every tunnel request when no DSN is set. | `security-headers.test.ts` (`sentryTunnelAllowed`), `proxy.test.ts` |
| SR-07 | Proxy | Info (decision) | The plan lists `/api/gmail/oauth/callback` and `/api/zoho/oauth/callback` as public. They require a session as well as the signed `state` (the Owner connects while signed in). Stricter; kept. | — | `proxy.allowlist.test.ts` |
| SR-08 | CSP | Info (decision) | The plan's client-page CSP drops the Supabase `connect-src`. Client pages upload POs and payment advice (up to 20 MB) straight to a signed single-object Storage URL (S18; Vercel caps a function body at 4.5 MB), so the Storage origin stays. No key reaches the browser. | — | `security-headers.test.ts` |
| SR-09 | Monitoring | **Medium (needs Ayush)** | Production has neither `SENTRY_DSN` nor `NEXT_PUBLIC_SENTRY_DSN`: server and browser errors go nowhere. | Create the `indus-operations` Sentry project and add both (and `SENTRY_ORG`, `SENTRY_AUTH_TOKEN` for source maps) with `vercel env add`. Code is ready (SR-02, SR-03, SR-06). Carried to the S37 sign-off list. | S37-T07 |
| SR-10 | Secrets | Low (decision for KB) | Preview shares `DATABASE_URL`/`DIRECT_URL` with production (as `ops_app`, `OPS_READ_ONLY`, sends suppressed). Previews are opt-in. All other secrets in Preview are records of their own; no Google, Zoho or Anthropic credential there. | None now. Option: a separate preview database before anyone else gets preview access. | `secrets-inventory.md` |
| SR-11 | Dependencies | Low (accepted) | Remaining transitive advisories in the Ops tree: OpenTelemetry exporters and `@grpc/grpc-js` under `inngest` (Prometheus exporter and gRPC server crashes; no such listener runs), `protobufjs` (generated-code and recursion issues; only our own telemetry is encoded), `postcss`/`nanoid`/`source-map-js`/`brace-expansion`/`browserslist`/`fast-uri` (build time, our own sources), `ws` (jsdom in tests; Supabase Realtime is not used). Forcing them needs a root `overrides` block, which would rebuild the storefront. | Revisit with the `inngest` 4 major after launch. | `bun audit` |
| SR-12 | Website | Info (out of scope) | The storefront (`apps/web`) has the same `next`, `next-auth`, `@sentry/nextjs` advisories and `xlsx` 0.18.5 from the npm registry (prototype pollution, ReDoS). | A website security PR of its own (a storefront deploy). | — |

`xlsx` in Ops is SheetJS 0.20.3 from the CDN tarball, pinned with an integrity hash in `bun.lock` (the audit
attributes the website's 0.18.5 to the shared name). No package pulls `next-auth/react`, `@indus/ui`, `@indus/db`
or `apps/web` into Ops (lint rule and `package-deps.test.ts`).

## Final CSP

Console (production):

```
default-src 'self'; script-src 'self' 'nonce-<n>' 'strict-dynamic'; style-src 'self' 'nonce-<n>';
img-src 'self' data: blob: <storage>; connect-src 'self' <storage>; font-src 'self'; frame-src 'self' blob:;
worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none';
form-action 'self' https://accounts.google.com; object-src 'none'; upgrade-insecure-requests; report-to csp
```

Client pages: the same with `form-action 'self'`. No `'unsafe-inline'` or `'unsafe-eval'` in `script-src` on any
surface outside `next dev`; no `style-src-attr` exception (our code has no `style=`; the guard test enforces it).
Zoho's consent page is a navigation (`window.location`), which `form-action` does not govern, so no Zoho host is
listed. The PDF viewer worker runs on the server only (no `worker-src blob:` needed). Email bodies render only in
`<iframe sandbox="" srcdoc>` with their own `default-src 'none'; img-src data: blob:` meta CSP.

## Checks that came back clean

- Headers on every response kind (console HTML, sign-in, protected API, client link): HSTS preload,
  `nosniff`, `X-Frame-Options DENY`, `Permissions-Policy`, `X-Robots-Tag`, referrer policy per surface. Production
  pages send `private, no-cache, no-store, max-age=0, must-revalidate`.
- Allow-list: every route file classified (177 cases); a new top-level route fails until classified.
- RLS on every `ops` table; no table or sequence grant to `anon`, `authenticated` or `PUBLIC`; append-only tables
  give `ops_app` `INSERT, SELECT` only, each behind its guard trigger; `ops_app` 15 connections, 15 s statement
  timeout; `ops_maint` 2; neither has an elevated attribute. A REST request with `Accept-Profile: ops` is refused
  (`PGRST106`). Production matched local.
- Protected API routes call `requireOpsUser()` themselves as well as sitting behind the proxy; the kit PDF route
  re-checks its gate; Inngest's serve handler verifies signatures.
- Cookies `__Host-indus.ops-session`, `__Host-indus.ops-csrf`, `__Secure-indus.ops-*` (S03 tests).
- Helper masking (`tests/e2e/security-helper-masking.spec.ts`): sentinel margin and IBAN digits never reach a
  Helper without `canSeeMargins` in any HTML, RSC flight or action response over 14 routes and the command bar;
  with the flag on the margin appears and the IBAN stays the Owner's.
- Rotation: `ops.token.rekey` (S34) and the document-link secret's previous-secret window (S34) rehearsed locally
  with `bun run drill:rotation`: both `drill_run` rows passed; old links open during the window and are refused
  after it; the second re-key run moves nothing.

## Needs KB or Ayush

1. SR-09: Sentry DSN for production (Ayush).
2. SR-10: separate preview database, or accept the shared read-only one (KB).
3. SR-12: storefront dependency PR (Ayush).
4. Production rotation of `OPS_TOKEN_KEYS` and `OPS_DOC_TOKEN_SECRET`: new values entered by Ayush
   (`vercel env add`), then Settings › Data and privacy › Re-encrypt.
