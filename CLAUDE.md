# Indus Hydraulics — Coding Standards

This file is the authoritative engineering guide for this codebase. Claude Code (and all contributors) must follow every rule here without exception. These are not suggestions.

---

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) |
| Language | TypeScript 5 (strict mode) |
| Styling | Tailwind CSS v4 (`@theme` custom properties) |
| Components | Hand-rolled primitives in `packages/ui` (cva + clsx + tailwind-merge). **Not shadcn/ui** — there is no `components.json` and no `components/ui` directory. Three Radix packages are imported (`react-tabs`, `react-label`, `react-slot`); everything else is ours. |
| Database | PostgreSQL |
| ORM | Prisma |
| Auth | NextAuth v5 (Auth.js) |
| Monorepo | Bun workspaces (pinned canary in `package.json` `packageManager`). Bun installs and runs every script. |
| Testing | `bun test` (unit; test files import from `vitest`, which bun test provides) + Playwright (e2e) |

> **English-only.** This codebase shipped with full English/Arabic next-intl support but Arabic is no longer a product requirement. Routes live at `/`, not `[locale]/`. Strings are inlined as English literals in components — there is no `next-intl`, no `@indus/i18n` package, no message files. If you reintroduce locale routing later, do it as a deliberate new project; do not retrofit it on top of inline strings.

---

## 1. Component Architecture

### Rules

1. **All shared UI lives in `packages/ui`.** Never build a one-off component inside `apps/web` if it could ever be reused. Move it to `packages/ui` and import it. Storefront components live in `src/components/`, admin components in `src/components/admin/`.

2. **Pages are thin.** Route files (`page.tsx`) fetch data and pass typed props to components. No business logic in pages.

3. **Server Components by default.** Add `'use client'` only when the component needs browser APIs, event handlers, or React state. Every `'use client'` boundary is a deliberate decision.

4. **Props are always typed.** No `any`. No implicit `any`. TypeScript strict mode is on.

5. **Component files follow this structure:**
   ```tsx
   // 1. Imports
   // 2. Types/interfaces
   // 3. Component (default export)
   // 4. Named exports (if any sub-components)
   ```

6. **Name conventions:**
   - Component files: `PascalCase.tsx` (e.g., `ProductCard.tsx`)
   - Route files: `kebab-case` directories (e.g., `product-edit/page.tsx`)
   - Utilities/hooks: `camelCase.ts` (e.g., `useRfqState.ts`)
   - Constants: `SCREAMING_SNAKE_CASE`

---

## 2. Styling

> **Design language v2 is landing.** The authoritative visual contract is
> `design_handoff_indus_hydraulics_v2/design-source/tokens.css` and
> `design_handoff_indus_hydraulics_v2/01-design-language.md`. The rules below describe the
> convention that is actually in force; where v2 changes one, it says so. The previous version of
> this section mandated an orange accent, a 0–2px radius ceiling, a bare-utility token vocabulary
> that was never implemented, and a dark theme that has never been reachable. All four were wrong.

### Rules

1. **Tailwind utilities only.** No CSS modules (except keyframes that can't be expressed as
   utilities). No styled-components.

   Inline `style=` is banned in `apps/web` and `packages/ui` — 98 legacy occurrences remain and
   should be removed on sight. Two exemptions, both because `style` *is* the rendering API:
   `packages/pdf` (`@react-pdf/renderer`) and `packages/email` (mail clients strip `<style>`).
   Do not "clean up" either — it breaks the renderer.

2. **Colour comes from the token layer, never from a literal.** Tokens are declared in the
   `@theme` block of `apps/web/src/app/globals.css` and consumed through arbitrary-value syntax:

   ```tsx
   className="text-[var(--color-muted)] border-[var(--color-border)]"
   ```

   This is the real convention — there are ~4,600 call sites in this shape and zero uses of bare
   utilities like `bg-accent`. **The bare-utility names the old rule listed (`border-default`,
   `status-good`, `status-warn`, `status-danger`, `status-info`) were never implemented and never
   compiled.** Writing them produces no CSS, silently. Use a token name that is actually defined
   in `globals.css`; if you need a value that does not exist there, that is a design question —
   raise it rather than picking a neighbouring shade.

   Note the failure mode: because the theme uses `@theme` (not `@theme inline`), every consumer
   dereferences its token at paint time. A wrong or undefined token name produces no compile
   error, no lint failure and no test failure — only a wrong colour. Nothing catches it but eyes.

3. **Border radius — v2 ladder.** `--radius-sm` 4px · `--radius` 6px · `--radius-lg` 10px ·
   `--radius-xl` 16px, plus `rounded-full` (999px) for badges, chips and avatars, and a literal
   3px on checkboxes and square badge tags. Cards are 10px; buttons, inputs and notes are 6px;
   small buttons and inset chips are 4px; 16px is reserved for the largest containers.
   *(Superseded: "0–2px only, never `rounded-lg` or `rounded-full`". That was the v1 flat
   industrial aesthetic and the client has rejected it.)*

4. **Pixel values are permitted where the design contract specifies pixels.** v2 is specified in
   raw px throughout — 14px root, 10.5px eyebrows, 40px control height, 48px page gutter, 236px
   admin sidebar — and those values are the contract. Use them literally. Use the Tailwind spacing
   scale for everything the contract does not pin. Do not invent a third scale.

5. **No dark theme.** v2 is a single light palette and defines no dark values. The
   `[data-theme='dark']` block that used to sit in `globals.css` was unreachable — nothing ever
   set the attribute and no `dark:` variant existed anywhere in the tree — and has been removed.
   Do not reintroduce one without a design package that specifies it.

6. **Type families — two, everywhere. No monospace.**
   - **Geist** (sans) for all UI text *and* data. **Instrument Serif** (display) for headlines,
     KPI numerals and card headings.
   - **No monospace anywhere on the site.** Admin went first (owner decision 2026-11-11); the
     storefront followed on 2026-11-19. Eyebrows, table headers and labels are Geist uppercase with
     tracking; part numbers, SKUs, quantities, dates and pressures are Geist with `tabular-nums` so
     columns still align.
   - Implemented at the TOKEN: `--font-mono` resolves to Geist in `apps/web/src/app/globals.css`
     and JetBrains Mono is no longer loaded, so legacy `font-mono` / `.mono` classes render Geist.
     Do not write new `font-mono` anyway, and never reintroduce a monospace stack under `app/admin`
     or `components/admin` — `lib/admin-no-mono.test.ts` fails the build. Real code samples
     (`<code>`, `<pre>`) keep a system monospace via `--default-mono-font-family`.
   - *(Superseded: "Storefront: Geist, Instrument Serif, JetBrains Mono — mono for machine-readable
     content".)*

7. **One primary action per view.** If a screen appears to need two, one of them is secondary.

---

## 3. Data Fetching

### Rules

1. **Server Components fetch from Prisma directly.** Don't create API routes just to call them from RSC:
   ```tsx
   // ✅ Correct
   const products = await db.product.findMany({ where: { status: 'active' } })

   // ❌ Wrong — unnecessary network hop
   const products = await fetch('/api/products').then(r => r.json())
   ```

2. **Client Components use Server Actions** for mutations. No client-side `fetch()` to internal API routes.

3. **Server Actions are in `actions/` files**, co-located with the route segment they serve. They are typed and validated with Zod.

4. **Never expose raw Prisma errors** to the client. Catch and return typed error responses.

5. **Sensitive data is never sent to the client.** Strip `password_hash`, `token_hash`, and other secrets in the select query or a mapper function before returning.

---

## 4. Authentication & Authorization

### Rules

1. **One auth context: staff only.** The storefront has **no customer accounts** — sign-up, sign-in, password reset and the `/account` portal were removed in 2026-11 (visitors find a part, then email or WhatsApp us). Do not reintroduce them without a product decision.
   - `staff_user` — admin at `/admin/*`. `lib/admin-auth.ts` + `lib/staff-session.ts` + `lib/rbac.ts`.
   - Storefront RFQs are guest submissions from the enquiry forms. **The catalogue quote cart (`/quote`, `/quote/submit`, "Add to quote") was retired in 2026-11**; both paths 308 to `/contact` in `proxy.ts`. Every form and the call-back popup write their storefront rows (`rfqs`, `callback_leads`) and one `public.ops_intake_event` outbox row in the same transaction, then send `ops/intake.received`. **Indus Operations** (`apps/ops`, operations.indushydraulics.com) owns enquiries, RFQs, quotations, orders and the INDUS/Q and ENQ sequences. `store_settings."intakeRoute"` (admin · both · ops) decides routing; it is changed from Operations (Settings › Data › Cutover, `ops.set_intake_route`), never by a deploy. The alert email still goes through `lib/enquiry-email.ts` to sales@ and purchase@ with `X-Indus-Intake`; on route `ops` the visitor is not CC'd (Operations acknowledges). "Enquire" buttons are `mailto:` links built with `enquiryMailto` (`@indus/domain`) — never hard-code the addresses. Nothing signs in as an `account`.
   - `/quote/<code>` and `/api/quotes/<code>/pdf` 308 to operations.indushydraulics.com `/q/legacy/<code>` (and its PDF route) with the `?token=` unchanged; the storefront no longer verifies it. The enquiry forms still sign a token for their confirmation link (`signQuoteAccessToken`). Remove the redirect, the token and `QUOTE_TOKEN_SECRET` from both projects 60 days after the last legacy quote was sent (the cutover date + 60 days; write the date here when the cutover runs).
   - The admin's Operations screens (`/admin/enquiries`, `/admin/rfqs`, `/admin/suppliers`, `/admin/customers`) show "Enquiries have moved to Indus Operations →"; the admin quote/RFQ PDF APIs answer 410.
   - The retired paths (`/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/account/*`) 308 to `/contact` in `proxy.ts`. The old customer cookie names sit in `LEGACY_SESSION_COOKIES` so the proxy clears them.
   - Storefront code must not import `lib/admin-auth`, `lib/staff-session` or `lib/rbac` (lint-enforced) — a session read there would also make every page dynamic.

   The staff session cookie name is Auth.js's HKDF salt (`packages/domain/src/auth-cookies.ts`); `proxy.ts` must decrypt with that same name as both `cookieName` and `salt`. Guards **reject** a session without `kind: 'staff'`; never default it.

2. **Middleware enforces auth on every protected segment.** Do not rely on page-level redirects — App Router partial rendering means a layout does not re-run on every request, so layout-only authorization is bypassable. Next.js 16 renamed the middleware file: `apps/web/src/proxy.ts` handles both surfaces (the storefront is fully public, `/admin` is default-deny) and verifies the token with `getToken`, not merely the presence of a cookie.

   Its matcher exempts `api` **and** `admin/api`. The lookahead is anchored after the leading `/`, so `api` alone exempts only top-level `/api/*` — without `admin/api`, `/admin/api/auth/*` is caught by the denylist and sign-in becomes an infinite redirect loop with no error message.

3. **Role checks happen server-side.** Never trust a role value passed from the client. Always read it from the session.

4. **Admin roles:**
   - `super_admin` — full access
   - `manager` — everything except system settings
   - `sales_rep` — own accounts + RFQs
   - `engineer` — RFQ queue + product specs
   - `cms_editor` — content/blog only
   - `warehouse` — inventory only (out of scope for now)
   - `finance` — invoices only (out of scope for now)

---

## 5. Database & Prisma

### Rules

1. **Schema is the single source of truth.** All types flow from the Prisma schema — never define duplicate TypeScript interfaces for database entities.

2. **Use `prisma.$transaction()` for operations that must be atomic.** For example, creating an RFQ + rfq_lines + sending a notification.

3. **Never use `prisma.raw()`** unless you have a documented reason (e.g., full-text search). Raw queries bypass type safety.

4. **Migrations are forward-only.** Never edit a migration file that has already been applied to any environment. Create a new migration instead.

   **Name it `YYYYMMDDHHMM_snake_case_description.sql`** — a timestamp, never a
   sequence number. Run `date +%Y%m%d%H%M` and use what it prints.

   ```bash
   echo "packages/db/migrations/$(date +%Y%m%d%H%M)_add_the_thing.sql"
   ```

   Sequence numbers were the convention until 2026-08-17 and they collide. The
   next number is a shared counter that every open branch reads at the same
   moment and increments independently, so two branches pick the same one and
   the second to merge is always wrong — with a dozen worktrees open that is
   structural, not bad luck. It happened: two `014_` files, caught only when
   GitHub refused the merge. `migration-filenames.test.ts` now fails the build
   on a duplicate prefix, a malformed name, or a file missing from the README
   table.

   **`bun run db:push` is broken against this database — do not run it.** It
   proposes dropping the FTS-managed `products.search_tsv` generated column and
   stops at Prisma's data-loss guard; `--accept-data-loss` deletes the column
   and breaks `/search` in production. Apply SQL with `prisma db execute` or the
   Supabase MCP `apply_migration`, **before** merging the PR that needs it, and
   regenerate the client with `bun run --filter @indus/db db:generate`. Full
   details in `packages/db/migrations/README.md`.

5. **Seed data lives in `packages/db/src/seed.ts`.** It is idempotent — running it twice must not create duplicate records.

6. **Index checklist** (already in schema, enforce on review):
   - `product.sku`, `product.slug`, `product.mpn` — unique
   - `rfq.account_id + status + submitted_at` — composite
   - `account_contact.email` — unique
   - `pricing_rule.status + priority` (future)

---

## 6. Error Handling

### Rules

1. **Every route segment has `error.tsx` and `not-found.tsx`.** These are the fallbacks for unexpected errors and 404s respectively.

2. **Server Actions return typed result objects**, not throw:
   ```ts
   type Result<T> = { success: true; data: T } | { success: false; error: string }
   ```

3. **Log errors server-side, return safe messages client-side.** Never leak stack traces or Prisma error codes to the browser.

4. **No unhandled promise rejections.** Every `await` is either in a try/catch or the function is called within a boundary that handles errors.

---

## 7. Enquiry, quotation and order state

The website no longer runs an RFQ pipeline (S21 cutover). The enquiry, quotation and order state machines live in
`packages/ops-core/src/state` and are documented in `apps/ops/CLAUDE.md`. The old `rfq-state-machine.ts` was deleted
with the admin Operations screens; storefront forms still write `public.rfqs` rows (the outbox's source rows, and the
old admin's records if intake is ever rolled back), with no transitions on the website.

---

## 8. Testing

### Rules

1. **Unit test all domain logic** in `packages/domain`. Any pricing logic must have full coverage; Operations' state machines are tested in `packages/ops-core`.

2. **Playwright e2e tests** cover the critical paths:
   - Submit an enquiry form (contact, market, manufacturing) as a guest — it is recorded with its outbox row, emailed, and appears in Indus Operations (Enquiries)
   - Operations: the enquiry → quotation path is covered by the `apps/ops` e2e suite

3. **Tests run in CI** on every PR. PRs with failing tests are not merged.

4. **Test failures are logged** in `docs/ci/test-failure-log.md` until 2026-12-05 (see `AGENTS.md`).

5. **Test files co-located with source:** `email-domains.test.ts` next to `email-domains.ts`.

---

## 9. Git Conventions

### Commit format: Conventional Commits

```
feat(rfq): add plant-down urgency escalation email
fix(auth): correct lockout timer not resetting on successful login
chore(db): add index on rfq.submitted_at
docs(claude): update testing rules
```

Types: `feat`, `fix`, `chore`, `docs`, `test`, `refactor`, `perf`

Scopes: `auth`, `catalogue`, `rfq`, `quote`, `account`, `admin`, `db`, `ui`, `cms`, `seo`

Indus Operations (`apps/ops`, `packages/ops-*`): `ops` for cross-cutting work and `ops-<area>`
for one package or surface, e.g. `feat(ops-db): ops schema, roles and RLS`.

### Branch naming

```
feat/rfq-submission-form
fix/auth-lockout-timer
chore/prisma-schema-update
```

### PR rules

- PRs must reference the phase they implement
- No direct pushes to `main`
- Squash merge only

---

## 10. Accessibility

1. All interactive elements have ARIA labels or visible text labels
2. Color alone never conveys state (always pair color with text or icon)
3. Focus rings are visible — never `outline: none` without a replacement. v2 focus-visible is
   `box-shadow: 0 0 0 3px var(--color-accent-soft)` plus `border-color: var(--color-accent)`.
4. Keyboard navigation works for all flows
5. **Overlays come from Radix, never hand-rolled.** The website (`packages/ui`) imports Radix
   Dialog, DropdownMenu, Tooltip, Tabs, RadioGroup and Slot; Indus Operations uses Dialog,
   AlertDialog, Popover, DropdownMenu, Tooltip, Tabs and Slot. Every overlay must still trap
   focus, set `role`/`aria-modal`, close on Escape and restore focus on close — Radix delivers
   that; a custom overlay has to deliver it itself. shadcn is not installed.
6. Every page carries a skip-to-content link: visually hidden until focused, then a standard
   focused control at top-left.
7. Honour `prefers-reduced-motion: reduce` — drop translate and scale, keep opacity fades at
   100ms. Never remove focus indicators as part of it.
8. Minimum hit target is 40px on the storefront. The 32px small button is permitted only inside
   dense admin tables and card footers where the surrounding row is itself ≥40px.
9. `--color-caption` fails WCAG AA on white for body-size text. Restrict it to ≥14px
   non-essential text and icons; placeholders use `--color-muted`.

---

## 11. File Structure Reference

**One app serves both surfaces.** `apps/admin` no longer exists.

`apps/ops` is Indus Operations, a separate console with its own Vercel project, auth and `ops`
schema: read `apps/ops/CLAUDE.md` before touching `apps/ops` or `packages/ops-*`.

```
apps/web/
  src/
    proxy.ts                 ← middleware for BOTH surfaces (see §4)
    types/next-auth.d.ts     ← the single next-auth module augmentation
    app/
      layout.tsx             ← minimal root: <html>, fonts, globals.css, <body>
      globals.css            ← shared; admin deltas scoped to [data-surface='admin']
      not-found.tsx  robots.ts  sitemap.ts  opengraph-image.tsx  global-error.tsx
      api/                   ← documents, health, quotes, rfq, search, seo, inngest
      (storefront)/          ← SiteHeader/Footer + storefront metadata; a FRAGMENT
        page.tsx  c/  p/  brands/  industries/  search/
        compare/  quote/[code]  services/  blog/  replacement/  …
      admin/                 ← robots:noindex + <div data-surface="admin">
        sign-in/  api/{auth,quotes,rfqs}/
        (shell)/             ← sidebar shell: products, rfqs, seo, users, cms, …
    components/              ← storefront components
    components/admin/        ← admin components (incl. seo/)
    actions/                 ← storefront server actions
    inngest/                 ← background jobs (served at /api/inngest)
    lib/
      admin-auth.ts          ← the (only, STAFF) Auth.js instance
      staff-session.ts       ← requireStaff / requireStaffRole
      rbac.ts                ← ROLES groups, requireRole / hasRole
      admin-paths.ts         ← ADMIN_PREFIX, stripAdminPrefix (see §12)
      cache-tags.ts          ← storefront cache invalidation (see §12)
      supabase.ts            ← read-side (signed URLs)
      supabase-admin.ts      ← write-side (uploads, service role)

packages/
  db/
    prisma/schema.prisma
    src/
      seed.ts
      index.ts               ← exports PrismaClient singleton
  ui/
    src/
      Button.tsx, Badge.tsx, Input.tsx, …
      index.ts               ← barrel export
  domain/
    src/
      quote-access-token.ts  ← the enquiry forms' confirmation-link token (legacy /quote links: see §4)
      preview-token.ts       ← admin → storefront preview link signing
      spec-templates.ts
      types.ts
      index.ts
  intake/                ← @indus/intake: the website submission contract and the signed catalogue-suggestion
                           contract; the only Ops-side package apps/web imports
  ops-core/ ops-db/ ops-ai/ ops-ui/ ops-pdf/   ← Indus Operations (apps/ops); see apps/ops/CLAUDE.md
```

---

## 12. Cross-surface gotchas

Things that fail **silently** now that one app serves two surfaces. Each cost real debugging time.

1. **`/admin` prefix.** Every admin path literal — `href`, `redirect()`, `router.push()`, `revalidatePath()` — must start with `/admin`. A miss no longer 404s; it lands on a storefront route, and an un-prefixed `revalidatePath` purges the public catalogue instead of the admin list. `admin-path-prefix.test.ts` scans for this.

2. **Reading `usePathname()` in admin.** The first segment is always the literal `'admin'`. Route it through `stripAdminPrefix()` from `lib/admin-paths.ts` before treating a segment as a section key, or breadcrumbs collapse and sidebar active-state dies — silently, with no error.

3. **Cache tags are bare strings on both sides.** The storefront registers them via `unstable_cache(..., { tags })`; admin purges them. A rename on one side alone just misses, and looks exactly like a cache that has not expired. Always go through `lib/cache-tags.ts`; `cache-tags.test.ts` asserts the map matches what the storefront actually registers.

4. **Never `next-auth/react`.** Its `signIn`/`signOut` bake a base path from `NEXTAUTH_URL` at build time and always resolve to `/api/auth`, which does not exist — the staff instance is at `/admin/api/auth`. Use the admin server actions. Banned by lint.

5. **`revalidatePath('//x')` matches nothing.** A protocol-relative path is not a route. 23 of these shipped as silent no-ops before the merge.

---

## 13. Images and image SEO — must-read

**Before adding or changing any product, blog post, industry page, category, CMS page or image,
read [`docs/image-seo-guidelines.md`](docs/image-seo-guidelines.md) and follow its checklist.**
It records the image SEO programme of 2026-10 (PRs #474, #475 and the database/storage work) so
it never has to be repeated. The non-negotiables:

1. **Alt text is written, not copied.** What it is + key spec/standard + which view, ≤ 125
   characters, unique per gallery view and per listing, describing what the photo actually
   shows. Never the bare product title.
2. **Product images render `img.alt ?? img.media.alt ?? product.title`** everywhere — PDP, cards
   and every tile. Content images never get `alt=""`; empty alt is for decorative images only.
3. **Never render `Media.caption`** — it holds internal provenance notes. Reader captions live in
   `BlogPost.heroCaption` (every new post gets one) and figure-block captions, and say *why* the
   picture is there, not what is in it.
4. **Check the photo against the listing before writing alt text.** Fix a wrong photo by reusing
   a correct library photo, a permitted maker/supplier photo, or an AI edit of one of *our own*
   photos — never a competitor's photo.
5. **Files:** JPEG for photos (PNG only when transparency is used), ≤ 2000 px, < 400 KB,
   `width`/`height` recorded, storage key = descriptive slug from the alt text (no `HP040.png`,
   timestamps or UUIDs). Replace or rename by uploading to a new key and repointing
   `Media.storagePath`; never overwrite or delete a live object.
6. **Markup:** JSON-LD, Open Graph and the image sitemap use `crawlableImageUrl()` (same-origin
   `/media`), never a raw Supabase URL. New public image buckets go into
   `CRAWLABLE_MEDIA_BUCKETS`. New page types with photographs pass captioned images to their
   JSON-LD builder, `ogImageAlt` to `pageMetadata`, and `images` to their sitemap section.
7. **Import scripts set `alt = product title` as a placeholder** — run an alt-text pass after
   every import.

---

## 14. Supplier names never enter the repo

**This repository is public.** Which distributors and principals Indus buys from is commercially
sensitive, and anything committed here — file contents, folder names, commit messages, branch names,
PR titles and bodies — is readable by anyone and survives in git history and closed PRs.

1. No supplier or principal name, domain, URL, house brand, location or supplier-specific code system
   in any committed file, folder name, branch, commit message or PR text. Makers whose products we list
   under their own brand (Parker, Tompkins, Stucchi, Enerpac …) are fine; who we buy them from is not.
2. Catalogue payloads live in `packages/db/data/catalogue-<topic>/`. `source` says "Supplier catalogue
   export <date> — <topic>"; image captions say "Supplier catalogue image (<date>)"; `imageDir` is empty
   and the folder is passed with `--image-dir=`. Mapping back to a supplier lives in
   `~/Documents/Indus Supplier Research/`, never here.
3. Generators that read a supplier export stay with that export, outside the repo.
4. SKUs and storage keys carry no supplier initials.
5. Before every push: `git diff origin/main... | grep -iE '<supplier names>'` must come back empty.
