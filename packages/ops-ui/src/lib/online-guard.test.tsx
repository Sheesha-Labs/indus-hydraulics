/**
 * @vitest-environment jsdom
 */
import '../overlay/test-env'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, userEvent } from './test-dom'
import UnsureQuestion from '../assistant/UnsureQuestion'
import { OFFLINE_REASON, OnlineGuardProvider } from './online-guard'

afterEach(cleanup)

const card = (onChoose: (k: string) => void) => (
  <UnsureQuestion
    kindLabel="Classification"
    question="What is this email?"
    evidence="No RFQ reference."
    options={[
      { key: 'a', label: 'Supplier price list' },
      { key: 'b', label: 'New enquiry' },
    ]}
    onChoose={onChoose}
  />
)

describe('offline guard (S36-T04)', () => {
  it('offline: choices are disabled with the reason, and clicking does nothing', async () => {
    const onChoose = vi.fn<(k: string) => void>()
    render(<OnlineGuardProvider offline>{card(onChoose)}</OnlineGuardProvider>)
    const b = screen.getByRole('button', { name: 'Supplier price list' })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('title', OFFLINE_REASON)
    await userEvent.click(b)
    expect(onChoose).not.toHaveBeenCalled()
  })

  it('online (or no provider): the choice goes through', async () => {
    const onChoose = vi.fn<(k: string) => void>()
    render(card(onChoose))
    await userEvent.click(screen.getByRole('button', { name: 'New enquiry' }))
    expect(onChoose).toHaveBeenCalledWith('b')
  })
})
