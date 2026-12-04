import { EMPTY_KEYS, type EmptyKey } from '@indus/ops-core'
import { EmptyState, StateActionLink } from '@indus/ops-ui/states'

/**
 * Board 225 as a sheet: the ten main-list empty states, drawn with the kit EmptyState and the registry's
 * fallback copy (the pages read the Owner's copy from help_article). No session, no database.
 */
const TEN: readonly EmptyKey[] = [
  'today',
  'review_all_clear',
  'mail',
  'enquiries',
  'quotations',
  'orders',
  'suppliers',
  'clients',
  'parts',
  'reports',
]

export default function EmptyStatesSpecimen() {
  return (
    <main
      data-built="kit-empty-states"
      className="bg-io-paper grid min-h-screen grid-cols-5 content-start items-start gap-[17px] px-[33px] py-[29px]"
    >
      {TEN.map((k) => {
        const e = EMPTY_KEYS[k]
        return (
          <EmptyState
            key={k}
            mark="IH"
            title={e.title}
            text={e.text}
            actions={e.action ? <StateActionLink label={e.action.label} href="#" /> : null}
          />
        )
      })}
    </main>
  )
}
