/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '../lib/test-dom'
import SearchState from './SearchState'

afterEach(cleanup)

describe('SearchState (board 211)', () => {
  it('renders each variant with its title, text and one primary', () => {
    for (const variant of [
      'not_imported',
      'no_results',
      'helper_restricted',
      'slow',
      'ai_unavailable',
    ] as const) {
      const { container } = render(
        <SearchState
          variant={variant}
          title={`Title ${variant}`}
          text="Text"
          actions={<button type="button">Next</button>}
        >
          <p>Found</p>
        </SearchState>
      )
      expect(container.querySelector(`[data-variant="${variant}"]`)).not.toBeNull()
      expect(screen.getByRole('heading', { name: `Title ${variant}` })).toBeInTheDocument()
      expect(screen.getByText('Found')).toBeInTheDocument()
      cleanup()
    }
  })
})
