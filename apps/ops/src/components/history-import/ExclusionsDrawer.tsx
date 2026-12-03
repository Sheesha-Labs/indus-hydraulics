'use client'

import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Drawer, DrawerSection } from '@indus/ops-ui/overlay'
import { updateImportExclusionsAction } from '../../app/(console)/history-import/actions/setup'

/**
 * Board 116 · Edit exclusions. Sender rules, one per line ("domain example.com", "address a@b.com", "label
 * Promotions", "list news.example.com"); the Owner also sees and edits the never-import addresses. The Helper sees
 * only how many there are.
 */
type Rule = { kind: 'domain' | 'address' | 'label' | 'listId'; value: string }
const KIND: Record<string, Rule['kind']> = {
  domain: 'domain',
  address: 'address',
  label: 'label',
  list: 'listId',
  listid: 'listId',
}
const WORD: Record<Rule['kind'], string> = {
  domain: 'domain',
  address: 'address',
  label: 'label',
  listId: 'list',
}

export function parseRules(text: string): Rule[] | string {
  const out: Rule[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const [word, ...rest] = line.split(/\s+/)
    const kind = KIND[(word ?? '').toLowerCase()]
    const value = rest.join(' ').trim()
    if (!kind || !value)
      return `Write each rule as "domain …", "address …", "label …" or "list …": ${line}`
    out.push({ kind, value })
  }
  return out
}

export default function ExclusionsDrawer({
  jobId,
  rules,
  never,
  neverDomains,
  neverCount,
  isOwner,
  onSaved,
  onBeforeOpen,
}: {
  jobId: string | null
  rules: Rule[]
  never: string[] | null
  neverDomains: string[] | null
  neverCount: number
  isOwner: boolean
  onSaved: (c: { rules: number; neverImport: number }) => void
  onBeforeOpen: () => Promise<string | null>
}) {
  const [open, setOpen] = useState(false)
  const [rulesText, setRulesText] = useState(
    rules.map((r) => `${WORD[r.kind]} ${r.value}`).join('\n')
  )
  const [neverText, setNeverText] = useState(
    [...(never ?? []), ...(neverDomains ?? []).map((d) => `@${d}`)].join('\n')
  )
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [id, setId] = useState(jobId)

  return (
    <>
      <button
        type="button"
        className="io-focus text-io-accent m-0 w-fit text-[12.5px]"
        onClick={() =>
          start(async () => {
            const ensured = id ?? (await onBeforeOpen())
            if (ensured) {
              setId(ensured)
              setOpen(true)
            }
          })
        }
      >
        Edit exclusions
      </button>
      <Drawer
        open={open}
        onOpenChange={setOpen}
        eyebrow="History import"
        title="Edit exclusions"
        footer={
          <Button
            variant="primary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const parsed = parseRules(rulesText)
                if (typeof parsed === 'string') return setError(parsed)
                const lines = neverText
                  .split('\n')
                  .map((l) => l.trim().toLowerCase())
                  .filter(Boolean)
                const r = await updateImportExclusionsAction({
                  jobId: id!,
                  senderRules: parsed,
                  ...(isOwner
                    ? {
                        neverImport: lines.filter((l) => !l.startsWith('@')),
                        neverImportDomains: lines
                          .filter((l) => l.startsWith('@'))
                          .map((l) => l.slice(1)),
                      }
                    : {}),
                })
                if (!r.success) return setError(r.error)
                onSaved(r.data)
                setOpen(false)
              })
            }
          >
            Save exclusions
          </Button>
        }
      >
        <DrawerSection heading="Senders and labels">
          <p className="text-io-ink-2 text-[12.5px]">
            Skipped threads are counted in the summary, never read in full.
          </p>
          <textarea
            aria-label="Sender and label rules, one per line"
            rows={8}
            value={rulesText}
            onChange={(e) => setRulesText(e.target.value)}
            placeholder={
              'domain newsletters.example.com\naddress alerts@bank.example\nlabel Promotions'
            }
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field w-full border px-2.5 py-2 text-[13px]"
          />
        </DrawerSection>
        <DrawerSection heading="Never import">
          <p className="text-io-ink-2 text-[12.5px]">
            Threads with any of these people are never read, stored, counted by address or shown in
            review.
          </p>
          {isOwner ? (
            <textarea
              aria-label="Never import, one address per line (@domain for a whole domain)"
              rows={5}
              value={neverText}
              onChange={(e) => setNeverText(e.target.value)}
              placeholder={'family@home.example\n@private.example'}
              className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field w-full border px-2.5 py-2 text-[13px]"
            />
          ) : (
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              {neverCount} addresses · only the Owner sees or changes them
            </p>
          )}
        </DrawerSection>
        {error ? (
          <p role="alert" className="text-io-bad m-0 text-[12.5px]">
            {error}
          </p>
        ) : null}
      </Drawer>
    </>
  )
}
