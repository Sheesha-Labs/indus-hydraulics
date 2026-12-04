# Inngest setup

Inngest runs the background jobs and cron schedules for this app.

> **Status as of 2026-12-05:** connected, on the same Inngest account (free plan) as
> Indus Operations (`apps/ops`, app `indus-operations`). The plan counts every run
> and every step across both apps, so the website keeps **no scheduled jobs**: its
> four crons (`seo.health.recompute_all`, `gsc.daily.sync`, `media.trash.purge`,
> `email.retry-failed`) were removed on 2026-12-05. Only event-driven jobs remain,
> and they run only when someone starts them from the admin.

## Read this first: the failure mode

**The SDK is safe to deploy without keys — and that is exactly what makes it
dangerous.** Without `INNGEST_EVENT_KEY` it initialises normally, cron functions
never fire, and **`inngest.send()` silently succeeds while doing nothing.** No
error, no warning, no log line.

This has already cost real debugging time. The supplier-research feature created
a `ResearchRun` row, fired an event into the void, and left the run `queued`
forever — and its own "already running" guard then disabled the button
permanently. The button looked broken; the actual cause was three layers away.

**If you write a feature that depends on a background job, check for the key
explicitly and provide a path that works without it.** `startSupplierResearch`
in `apps/web/src/app/admin/(shell)/enquiries/actions.ts` is the reference:

```ts
const hasBackgroundJobs = Boolean(process.env.INNGEST_EVENT_KEY)
if (hasBackgroundJobs) { await inngest.send(...) } else { await runInline() }
```

## How to tell whether it is actually on

The website no longer has a cron whose table proves Inngest ran (the old check,
`seo_health_scores`, stopped updating when `seo.health.recompute_all` was
removed). Check the app's runs in the Inngest dashboard, or start an event-driven
job from the admin and confirm its row moves out of `queued`.

## What is already done in code

| File | Purpose |
|---|---|
| `apps/web/src/inngest/client.ts` | Client singleton (`id: 'indus-hydraulics-admin'`) |
| `apps/web/src/inngest/functions.ts` | Cron functions + the `allFunctions` registry |
| `apps/web/src/inngest/*.ts` | One file per event-driven job |
| `apps/web/src/app/api/inngest/route.ts` | The endpoint Inngest calls into (`maxDuration = 300`) |
| `turbo.json` `globalEnv` | Already whitelists both keys — no change needed |

### Functions registered (3)

| Function ID | Trigger | What it does |
|---|---|---|
| `scraper.job.run` | event `scraper/job.requested` | Competitor scrape |
| `product.blueprint.generate` | event `product/blueprint.requested` | AI catalogue blueprint |
| `newsletter.campaign.send` | event `newsletter/campaign.send` | Sends a newsletter campaign in paced batches |

Removed on 2026-12-05 to save executions (reinstate from git history when needed):
`seo.health.recompute_all` (nightly SEO health scores; the scorer, the admin
SEO Health tab and `seo_health_scores` were removed with it),
`gsc.daily.sync` (Search Console rows; `/admin/seo/gsc` still checks the
credential), `media.trash.purge` (trashed media now stays until deleted by hand)
and `email.retry-failed` (a failed transactional email is no longer retried).
The quote crons and procurement research moved to Indus Operations at the S21
cutover.

## What you need to do

One-time, ~10 minutes, entirely in two web dashboards. No code changes.

### 1. Create an Inngest account

[app.inngest.com/sign-up](https://app.inngest.com/sign-up). Default workspace is
fine. Free tier is 50K function steps / month.

### 2. Copy two keys

From the **Production** environment:

- **Manage → Event Keys** → the event key
- **Manage → Signing Key** → the signing key

### 3. Add them to Vercel

Project **`indus-hydraulics`** → **Settings → Environment Variables**. Add for
**Production + Preview + Development**, both marked **Sensitive**:

- `INNGEST_EVENT_KEY`
- `INNGEST_SIGNING_KEY`

Then redeploy.

> There is one Vercel project. The storefront and admin were merged into
> `apps/web`; an older version of this document referred to a separate
> `indus-hydraulics-admin` project, which no longer exists.

### 4. Register the endpoint

**Apps → Sync App**, and paste:

```
https://indushydraulics.com/api/inngest
```

Or connect Inngest's GitHub integration and it auto-discovers on each deploy.

### 5. Verify

- **Functions** lists all three.
- **Apps** shows the app connected.

## Adding a new background job

1. Define `inngest.createFunction(...)` in `apps/web/src/inngest/`.
2. Add it to `allFunctions` in `functions.ts` — **a function missing from that
   array is silently never registered.**
3. Deploy, then re-sync in the dashboard if the GitHub integration is not set up.

## Patterns

- **Use `step.run(...)` liberally.** Each step retries independently; earlier
  steps are cached on a retry.
- **Make functions idempotent.** Steps re-run after partial failures.
  `quote.expiry-reminder` dedupes on a 24-hour `SentEmail` window.
- **Persist per-item results as they land, not in a final aggregate step.** A
  run that dies halfway should still leave usable output —
  `procurement.research.item` writes its row before returning.
- **Cap concurrency.** Unbounded fan-out exhausts the Supabase connection pool
  and surfaces as an error that reads like a code bug.
- **Keep `step.run` bodies under `maxDuration = 300`.** Split slow external
  calls from database writes.

## Cost notes

- Free plan: 50K executions a month for the whole account, shared with Indus
  Operations. An execution is one run plus one per step, and a cron that finds
  nothing to do still costs at least two. Think twice before adding a cron here.
- The **Claude calls inside a step** are billed by Anthropic on top (the AI
  catalogue blueprint, for one).

## What this does NOT cover

- **Storefront RFQ emails** still `await sendEmail()` directly. Failures are
  logged as `failed` on `SentEmail` and are not retried (no retry job runs).
- **Queue depth and lag metrics.** Sentry catches errors *inside* functions;
  use Inngest's own dashboard for queue health.
