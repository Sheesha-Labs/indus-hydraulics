import { BID_PACK_BUILD_REQUESTED } from '../../server/tenders/bid-pack'
import {
  assemblePack,
  failBuild,
  notifyBuildFailed,
  renderPackDocuments,
  startBuild,
} from '../../server/tenders/bid-pack-build'
import { defineOpsFunction } from '../define'

/**
 * ops.tender.bidpack.build (S32-T05, board 176): `ops/tender.bidpack.build.requested` { tenderId, requestedById? }.
 * Three steps: start (items refreshed, build v<n> opened), documents (compliance statement, deviation list, priced
 * schedule), assemble (files collected, reverse identifier check on every name, metadata and text, merged PDF,
 * ZIP, stored). A supplier identifier anywhere fails the build with the finding; nothing is ever submitted.
 * Bulk lane, one build per tender at a time.
 */
export const tenderBidpackBuild = defineOpsFunction(
  {
    id: 'ops.tender.bidpack.build',
    lane: 'bulk',
    perKey: { key: 'event.data.tenderId', limit: 1 },
    retries: 1,
    pause: 'exempt',
  },
  { event: BID_PACK_BUILD_REQUESTED },
  async ({ event, step }) => {
    const tenderId = String(event.data.tenderId)
    const requestedById = event.data.requestedById ? String(event.data.requestedById) : null
    const { buildId, version } = await step.run('start', () => startBuild(tenderId, requestedById))
    try {
      const generated = await step.run('documents', () => renderPackDocuments(buildId))
      const r = await step.run('assemble', () => assemblePack(buildId, generated))
      if (r.status === 'failed')
        await step.run('notify', () =>
          notifyBuildFailed(tenderId, buildId, version, r.findings[0]!)
        )
      return { buildId, version, status: r.status }
    } catch (e) {
      await step.run('fail', () => failBuild(buildId, 'The pack could not be built; try again.'))
      throw e
    }
  }
)
