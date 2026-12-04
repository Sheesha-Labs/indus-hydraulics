import { integrationsHealthCheck } from '../server/integrations/health-check'
import { defineOpsFunction } from './define'

/**
 * ops.integrations.health (S36-T01, board 220): every five minutes, from the database only (no Zoho or CBUAE
 * call). The banners read the same inputs on every page; this adds the bell and push for Zoho failing and late
 * FX rates, and marks a rate-limited Zoho connection degraded.
 */
export const integrationsHealth = defineOpsFunction(
  { id: 'ops.integrations.health', lane: 'house', retries: 0, pause: 'exempt' },
  { cron: 'TZ=Asia/Dubai */5 * * * *' },
  async ({ step }) => step.run('check', () => integrationsHealthCheck())
)
