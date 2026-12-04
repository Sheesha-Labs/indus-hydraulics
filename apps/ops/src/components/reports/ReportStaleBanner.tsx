import { Banner, BannerAction } from '@indus/ops-ui/status'
import type { ReportFreshness } from '../../data/reports/shared'

const CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/**
 * The page-level warn banner (S33-T05, C23: below any shell banner) when a report's invoice figures come from a Zoho
 * sync that is behind during desk hours. Nothing when the figures are fresh or Zoho is not syncing.
 */
export default function ReportStaleBanner({ freshness }: { freshness: ReportFreshness }) {
  if (!freshness.stale || !freshness.at) return null
  return (
    <Banner
      tone="warn"
      actions={<BannerAction href="/settings/integrations">Open Zoho status</BannerAction>}
    >
      Invoice figures are from Zoho at {CLOCK.format(new Date(freshness.at))}; sync is delayed.
    </Banner>
  )
}
