import { scraperJobRun } from './scraperJob'
import { productBlueprintGenerate } from './productBlueprint'
import { newsletterCampaignSend } from './newsletterSend'

// The quote-expiry reminder and auto-expiry crons and procurement research moved to Indus Operations at the S21
// cutover (ADR-22: the two Inngest apps never run the same job). Quotations, their follow-up and validity live there.

// The website has no scheduled jobs. The four crons it had — `seo.health.recompute_all` (nightly SEO health score
// cache; the scorer, its admin tab and the table went too), `gsc.daily.sync` (Search Console rows), `media.trash.purge`
// (emptying the media trash after 30 days) and `email.retry-failed` (every 15 minutes) — were removed on 2026-12-05.
// The Inngest account is shared with Indus Operations and its free plan counts every run and every step; the four
// spent about 7,000 executions a month on work that is not needed at the moment. Reinstate one from git history
// (the commit that removed them) when it is.

export const allFunctions = [scraperJobRun, productBlueprintGenerate, newsletterCampaignSend]
