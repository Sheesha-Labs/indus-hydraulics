import 'server-only'
import type { HeldStates } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { assistantPauseState } from '../assistant/pause'
import { displayBudgetState } from '../assistant/runner'
import { getCircuit } from './provider-circuit'
import { systemStateInputs } from './system-states'

/**
 * The system states a held badge needs (S36-T01, board 220), read once per page: the AI circuit, the pause,
 * each work mailbox's state, the research budget, Zoho and FX. The page applies ops-core `badgeFor` to the rows
 * it already loaded.
 */
const BROKEN = new Set(['disconnected', 'token_expired', 'revoked'])

export async function heldStates(now = new Date()): Promise<HeldStates> {
  const [circuit, pause, boxes, budget, sys] = await Promise.all([
    getCircuit('anthropic'),
    assistantPauseState(),
    opsDb.mailbox.findMany({ select: { id: true, status: true } }),
    displayBudgetState(now),
    systemStateInputs(now),
  ])
  const mailboxes: Record<string, 'disconnected' | 'paused' | 'behind' | undefined> = {}
  for (const b of boxes)
    mailboxes[b.id] = BROKEN.has(b.status)
      ? 'disconnected'
      : b.status === 'paused'
        ? 'paused'
        : b.status === 'behind' || b.status === 'resyncing'
          ? 'behind'
          : undefined
  return {
    aiDown: circuit.state !== 'closed',
    assistantPaused: !!pause,
    mailboxes,
    researchPaused: budget === 'research_paused' || budget === 'hard_stop',
    zohoFailingSince: sys.zoho?.state === 'failing' ? sys.zoho.since : null,
    fxFrom: sys.fxLatest ?? null,
  }
}
