'use client'

import { useMemo } from 'react'

interface Props {
  focusKeyword: string
  title: string
  description: string
  slug: string
}

/**
 * Pure-client checklist that ticks the obvious focus-keyword placement
 * checks in real time: the focus keyword in the title, the description and
 * the URL slug.
 *
 * Keep this dependency-free.
 */
export default function FocusKeywordChecklist({ focusKeyword, title, description, slug }: Props) {
  const items = useMemo(() => {
    const k = focusKeyword.trim().toLowerCase()
    if (!k) {
      return [
        {
          id: 'set',
          pass: false,
          label: 'Set a focus keyword to enable placement checks',
        },
      ] as const
    }
    return [
      {
        id: 'title',
        pass: title.toLowerCase().includes(k),
        label: 'Focus keyword in title',
      },
      {
        id: 'slug',
        pass: slug.toLowerCase().includes(k.replace(/\s+/g, '-')) || slug.toLowerCase().includes(k),
        label: 'Focus keyword in URL slug',
      },
      {
        id: 'description',
        pass: description.toLowerCase().includes(k),
        label: 'Focus keyword in meta description',
      },
    ] as const
  }, [focusKeyword, title, description, slug])

  return (
    <ul className="mt-2 flex flex-col gap-1.5 text-[12px]">
      {items.map((item) => (
        <li
          key={item.id}
          className={`flex items-center gap-2 ${
            item.pass ? 'text-ih-success-ink' : 'text-ih-muted'
          }`}
        >
          <span
            aria-hidden
            className={`grid inline-block h-3.5 w-3.5 place-items-center text-[11px] ${
              item.pass
                ? 'bg-[oklch(0.4_0.14_145)] text-white'
                : 'border-ih-border border text-transparent'
            }`}
          >
            ✓
          </span>
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  )
}
