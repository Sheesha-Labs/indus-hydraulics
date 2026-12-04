'use client'

import { useEffect, useMemo, useState } from 'react'

/**
 * Settings dirty-form state (S34-T02, used by every settings form): the values as loaded and as edited, which
 * top-level parts changed, and a browser prompt before leaving with unsaved changes.
 */
export function useDirtyForm<T extends Record<string, unknown>>(initial: T) {
  const [base, setBase] = useState(initial)
  const [value, setValue] = useState(initial)
  const changed = useMemo(
    () =>
      (Object.keys(value) as Array<keyof T>).filter(
        (k) => JSON.stringify(value[k]) !== JSON.stringify(base[k])
      ),
    [value, base]
  )
  const dirty = changed.length > 0
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  return {
    value,
    set: <K extends keyof T>(k: K, v: T[K]) => setValue((s) => ({ ...s, [k]: v })),
    changed,
    dirty,
    reset: () => setValue(base),
    /** After a save: the edited values become the new base. */
    commit: (next?: T) => {
      const v = next ?? value
      setBase(v)
      setValue(v)
    },
  }
}
