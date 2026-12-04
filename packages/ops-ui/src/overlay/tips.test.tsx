/**
 * @vitest-environment jsdom
 */
import './test-env'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, userEvent } from '../lib/test-dom'
import { nextTip, TipAnchor, TipsProvider } from './Tips'

// Every anchor is on screen as soon as it is observed.
class SeenAtOnce {
  constructor(private readonly cb: (e: Array<{ isIntersecting: boolean }>) => void) {}
  observe() {
    this.cb([{ isIntersecting: true }])
  }
  unobserve() {}
  disconnect() {}
}
const G = globalThis as unknown as Record<string, unknown>
let saved: unknown
beforeAll(() => {
  saved = G.IntersectionObserver
  G.IntersectionObserver = SeenAtOnce
})

afterEach(cleanup)

afterAll(() => {
  G.IntersectionObserver = saved
})

const COPY = {
  proposal_card: 'This is a proposal. **Approve** sends it.',
  why_link: '**Why?** shows where the Assistant got this.',
}

function page(
  dismissed: Array<'proposal_card' | 'why_link'> = [],
  onDismiss = vi.fn<(key: string) => void>()
) {
  return render(
    <TipsProvider copy={COPY} dismissed={dismissed} onDismiss={onDismiss}>
      <TipAnchor tipKey="proposal_card">
        <button type="button">Approve</button>
      </TipAnchor>
      <TipAnchor tipKey="why_link">
        <button type="button">Why?</button>
      </TipAnchor>
    </TipsProvider>
  )
}

describe('guided tips (S35-T03)', () => {
  it('the queue: first seen, not dismissed, not hidden, with copy', () => {
    const seen = [
      { key: 'proposal_card' as const, owner: 'a' },
      { key: 'why_link' as const, owner: 'b' },
    ]
    expect(nextTip(seen, new Set(), new Set(), () => true)?.key).toBe('proposal_card')
    expect(nextTip(seen, new Set(['proposal_card']), new Set(), () => true)?.key).toBe('why_link')
    expect(nextTip(seen, new Set(), new Set(['proposal_card']), () => true)?.key).toBe('why_link')
    expect(nextTip(seen, new Set(), new Set(), (k) => k !== 'proposal_card')?.key).toBe('why_link')
    expect(nextTip([], new Set(), new Set(), () => true)).toBeNull()
  })

  it('two anchors on one page: one tip, then the next after Got it', async () => {
    const onDismiss = vi.fn<(key: string) => void>()
    page([], onDismiss)
    expect(await screen.findByText('Approve', { selector: 'b' })).toBeInTheDocument()
    expect(screen.getAllByText('Got it')).toHaveLength(1)
    await userEvent.click(screen.getByText('Got it'))
    expect(onDismiss).toHaveBeenCalledWith('proposal_card')
    expect(await screen.findByText('Why?', { selector: 'b' })).toBeInTheDocument()
    expect(screen.getAllByText('Got it')).toHaveLength(1)
  })

  it('a dismissed tip never opens', async () => {
    page(['proposal_card', 'why_link'])
    await act(async () => {})
    expect(screen.queryByText('Got it')).toBeNull()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
  })

  it('Escape hides a tip for the session without recording it', async () => {
    const onDismiss = vi.fn<(key: string) => void>()
    page(['why_link'], onDismiss)
    await screen.findByText('Got it')
    await userEvent.keyboard('{Escape}')
    await act(async () => {})
    expect(screen.queryByText('Got it')).toBeNull()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('without a provider an anchor is just its child', () => {
    render(
      <TipAnchor tipKey="proposal_card">
        <button type="button">Approve</button>
      </TipAnchor>
    )
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(screen.queryByText('Got it')).toBeNull()
  })
})
