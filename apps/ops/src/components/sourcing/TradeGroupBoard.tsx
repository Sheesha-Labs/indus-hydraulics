'use client'

import { Button, Checkbox } from '@indus/ops-ui/controls'
import { Menu, useToast } from '@indus/ops-ui/overlay'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type DragEvent, type ReactNode } from 'react'
import {
  createGroupAction,
  groupLinesAction,
  mergeGroupsAction,
  moveLineAction,
  reserveRefsAction,
  splitGroupAction,
} from '../../app/(console)/enquiries/[ref]/suppliers/actions/groups'
import {
  removeRecipientAction,
  suggestSuppliersAction,
} from '../../app/(console)/enquiries/[ref]/suppliers/actions/recipients'
import type { GroupView, LineChip, RefRow, SuppliersTab } from '../../data/sourcing'
import DraftRfqsButton from './DraftRfqsButton'

/**
 * Board 134 · trade groups (S12-T02). Group cards in three columns and the rail (refs, edit groups, reply-by, Draft
 * N RFQs). A line moves by dragging its chip onto another group, or — the keyboard way — from its "Move to…" menu.
 * Select lines to split or start a new group; select two groups to merge. A group whose RFQ was sent is fixed.
 */
type Props = { tab: SuppliersTab }

type Res = { success: true } | { success: false; error: string }

export default function TradeGroupBoard({ tab }: Props) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [lines, setLines] = useState<ReadonlySet<string>>(new Set())
  const [groups, setGroups] = useState<ReadonlySet<string>>(new Set())
  const [newName, setNewName] = useState('')
  const [dragOver, setDragOver] = useState<string | null>(null)
  const base = { enquiryId: tab.id, enquiryRef: tab.ref }
  const editable = tab.canEdit

  const run = (label: string, fn: () => Promise<Res & { data?: unknown }>) =>
    start(async () => {
      const r = await fn()
      if (!r.success) toast({ kind: 'error', title: r.error })
      else {
        toast({ kind: 'success', title: label })
        setLines(new Set())
        setGroups(new Set())
        setNewName('')
      }
      router.refresh()
    })

  const move = (lineId: string, fromGroupId: string, toGroupId: string, toName: string) =>
    run(`Moved to ${toName}`, () => moveLineAction({ ...base, lineId, fromGroupId, toGroupId }))

  const toggle = (set: ReadonlySet<string>, id: string) => {
    const next = new Set(set)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  }

  const selectedLineGroups = tab.groups.filter((g) => g.lines.some((l) => lines.has(l.id)))
  const canSplit =
    editable &&
    selectedLineGroups.length === 1 &&
    !selectedLineGroups[0]!.sent &&
    selectedLineGroups[0]!.lines.length > [...lines].length
  const canMerge =
    editable &&
    groups.size === 2 &&
    tab.groups.filter((g) => groups.has(g.id)).every((g) => !g.sent)
  const canCreate = editable && lines.size > 0 && newName.trim().length > 0

  const columns: GroupView[][] = [[], [], []]
  tab.groups.forEach((g, i) => columns[i % 3]!.push(g))

  return (
    <div
      data-built="enquiry-suppliers"
      className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-4"
    >
      <div className="flex min-w-0 flex-col gap-4">
        {!tab.grouped ? (
          <section
            aria-label="Not grouped yet"
            className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-5 py-4"
          >
            <h2 className="text-io-ink m-0 text-[14.5px] font-semibold">
              Lines are not grouped yet
            </h2>
            <p className="text-io-ink-3 m-0 text-[13px]">
              The Assistant groups the lines by trade, so each group goes to the suppliers of that
              trade under one IH-RFQ ref. {tab.ungrouped.length} line
              {tab.ungrouped.length === 1 ? '' : 's'} to group.
            </p>
            {editable ? (
              <div>
                <Button
                  size="sm"
                  disabled={pending || !tab.ungrouped.length}
                  onClick={() => run('Grouping asked for', () => groupLinesAction(base))}
                >
                  Group lines
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}
        <div className="grid grid-cols-3 items-start gap-4">
          {columns.map((col, ci) => (
            <div key={ci} className="flex min-w-0 flex-col gap-4">
              {col.map((g) => (
                <GroupCard
                  key={g.id}
                  g={g}
                  all={tab.groups}
                  enquiryRef={tab.ref}
                  editable={editable && !pending}
                  selectedLines={lines}
                  groupSelected={groups.has(g.id)}
                  dragOver={dragOver === g.id}
                  onToggleLine={(id) => setLines((s) => toggle(s, id))}
                  onToggleGroup={() => setGroups((s) => toggle(s, g.id))}
                  onMove={move}
                  onRemoveSupplier={(recipientId, name) =>
                    run(`${name} taken off ${g.name}`, () =>
                      removeRecipientAction({ enquiryRef: tab.ref, recipientId })
                    )
                  }
                  onDragOver={(e) => {
                    if (!editable || g.sent) return
                    e.preventDefault()
                    setDragOver(g.id)
                  }}
                  onDragLeave={() => setDragOver((d) => (d === g.id ? null : d))}
                  onDrop={(e) => {
                    setDragOver(null)
                    const raw = e.dataTransfer.getData('application/x-ops-line')
                    if (!raw || g.sent) return
                    const { lineId, fromGroupId } = JSON.parse(raw) as {
                      lineId: string
                      fromGroupId: string
                    }
                    if (fromGroupId !== g.id) move(lineId, fromGroupId, g.id, g.name)
                  }}
                />
              ))}
            </div>
          ))}
        </div>
        {tab.grouped && tab.ungrouped.length ? (
          <section
            aria-label="Lines not in a group"
            className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-5 py-4"
          >
            <h2 className="io-eyebrow m-0">Not in a group</h2>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {tab.ungrouped.map((l) => (
                <li key={l.id}>
                  <LineRow
                    l={l}
                    selectable={editable}
                    selected={lines.has(l.id)}
                    onToggle={() => setLines((s) => toggle(s, l.id))}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <aside aria-label="Refs and group tools" className="flex flex-col gap-4">
        <RefsCard
          tab={tab}
          editable={editable}
          pending={pending}
          onReserve={() => run('Refs reserved', () => reserveRefsAction(base))}
        />
        <section
          aria-labelledby="edit-groups-title"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-5 py-4"
        >
          <h2 id="edit-groups-title" className="io-eyebrow m-0">
            Edit groups
          </h2>
          <p className="text-io-ink-2 m-0 text-[13px] leading-[1.5]">
            Drag a line between groups. Select lines to split them into a new group; select two
            groups to merge. The ref follows the larger group; a freed ref is released if nothing
            was sent.
          </p>
          {editable ? (
            <>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="md"
                  disabled={!canSplit || pending}
                  onClick={() =>
                    run('Group split', () =>
                      splitGroupAction({
                        ...base,
                        groupId: selectedLineGroups[0]!.id,
                        lineIds: [...lines],
                      })
                    )
                  }
                >
                  Split
                </Button>
                <Button
                  size="md"
                  disabled={!canMerge || pending}
                  onClick={() =>
                    run('Groups merged', () =>
                      mergeGroupsAction({ ...base, groupIds: [...groups] as [string, string] })
                    )
                  }
                >
                  Merge
                </Button>
                <Button
                  size="md"
                  disabled={!canCreate || pending}
                  onClick={() =>
                    run('New group made', () =>
                      createGroupAction({ ...base, name: newName.trim(), lineIds: [...lines] })
                    )
                  }
                >
                  New group
                </Button>
              </div>
              {tab.groups.some((g) => g.ref && !g.sent && !g.suppliers.some((x) => !x.removed)) ? (
                <div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() =>
                      run('Supplier suggestions asked for', () => suggestSuppliersAction(base))
                    }
                  >
                    Suggest suppliers for groups without any
                  </Button>
                </div>
              ) : null}
              <label className="text-io-ink-3 flex flex-col gap-1 text-[12px]">
                New group name
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. Seals"
                  className="rounded-io-ctl border-io-stroke bg-io-card text-io-ink h-io-btn io-focus-field border px-2.5 text-[13px]"
                />
              </label>
              <p className="text-io-ink-3 m-0 text-[12px]" aria-live="polite">
                {lines.size || groups.size
                  ? `${lines.size} line${lines.size === 1 ? '' : 's'} and ${groups.size} group${groups.size === 1 ? '' : 's'} selected`
                  : 'Nothing selected'}
              </p>
            </>
          ) : null}
        </section>
        <section
          aria-labelledby="reply-by-title"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-5 py-4"
        >
          <h2 id="reply-by-title" className="io-eyebrow m-0">
            Reply-by
          </h2>
          <p className="text-io-ink-2 m-0 text-[13px] leading-[1.5]">{tab.replyByText}</p>
        </section>
        {editable ? (
          <DraftRfqsButton enquiryId={tab.id} enquiryRef={tab.ref} count={tab.draftable} />
        ) : null}
      </aside>
    </div>
  )
}

function LineRow({
  l,
  selectable,
  selected,
  onToggle,
  menu,
}: {
  l: LineChip
  selectable: boolean
  selected: boolean
  onToggle: () => void
  menu?: ReactNode
}) {
  // The select box sits where "#n" is and the move menu on the chip's corner; both show on hover, on keyboard
  // focus and while selected, so the resting chip reads as the board draws it.
  return (
    <div className="group/chip rounded-io-ctl border-io-line has-[:checked]:border-io-accent relative flex min-w-0 items-start gap-3 border px-2.5 py-2 text-[13px]">
      <span className="relative w-7 flex-none">
        <span
          className={`text-io-ink-3 tabular-nums ${selectable ? 'group-focus-within/chip:invisible group-hover/chip:invisible group-has-[:checked]/chip:invisible' : ''}`}
        >
          #{l.no}
        </span>
        {selectable ? (
          <span className="absolute top-0.5 left-0 opacity-0 group-focus-within/chip:opacity-100 group-hover/chip:opacity-100 group-has-[:checked]/chip:opacity-100">
            <Checkbox checked={selected} onChange={onToggle} aria-label={`Select line ${l.no}`} />
          </span>
        ) : null}
      </span>
      <span className="text-io-ink min-w-0 flex-1">{l.label}</span>
      <span className="text-io-ink flex-none tabular-nums">{l.qty}</span>
      {menu ? (
        <span className="bg-io-card absolute top-1 right-1 opacity-0 group-focus-within/chip:opacity-100 group-hover/chip:opacity-100">
          {menu}
        </span>
      ) : null}
    </div>
  )
}

function GroupCard({
  g,
  all,
  enquiryRef,
  editable,
  selectedLines,
  groupSelected,
  dragOver,
  onToggleLine,
  onToggleGroup,
  onMove,
  onRemoveSupplier,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  g: GroupView
  all: readonly GroupView[]
  enquiryRef: string
  editable: boolean
  selectedLines: ReadonlySet<string>
  groupSelected: boolean
  dragOver: boolean
  onToggleLine: (id: string) => void
  onToggleGroup: () => void
  onMove: (lineId: string, fromGroupId: string, toGroupId: string, toName: string) => void
  onRemoveSupplier: (recipientId: string, name: string) => void
  onDragOver: (e: DragEvent<HTMLElement>) => void
  onDragLeave: () => void
  onDrop: (e: DragEvent<HTMLElement>) => void
}) {
  const live = g.suppliers.filter((s) => !s.removed)
  const canEdit = editable && !g.sent
  const others = all.filter((x) => x.id !== g.id && !x.sent)
  return (
    <section
      aria-label={`${g.name}${g.ref ? ` · ${g.ref}` : ''}`}
      data-part="trade-group"
      data-state={dragOver ? 'drop-target' : g.sent ? 'sent' : 'open'}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="rounded-io-card border-io-line bg-io-card data-[state=drop-target]:border-io-accent flex min-w-0 flex-col gap-2.5 border px-[18px] py-4"
    >
      <header className="flex items-start justify-between gap-2">
        <div className="group/head flex min-w-0 items-start gap-2">
          {canEdit ? (
            <span
              className={`mt-0.5 ${groupSelected ? '' : 'opacity-0 group-focus-within/head:opacity-100 group-hover/head:opacity-100'}`}
            >
              <Checkbox
                checked={groupSelected}
                onChange={onToggleGroup}
                aria-label={`Select group ${g.name}`}
              />
            </span>
          ) : null}
          <h2 className="text-io-ink m-0 text-[14.5px] font-semibold">{g.name}</h2>
        </div>
        {g.ref ? (
          <Link
            href={`/enquiries/${enquiryRef}/rfqs/${g.ref}` as Route}
            className="text-io-accent hover:text-io-accent-hover io-focus flex-none text-[12.5px] tabular-nums"
          >
            {g.ref}
          </Link>
        ) : (
          <span className="text-io-ink-3 flex-none text-[12px]">
            {g.unsorted ? 'No ref until sorted' : 'No ref yet'}
          </span>
        )}
      </header>
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={`Lines in ${g.name}`}>
        {g.lines.map((l) => (
          <li
            key={l.id}
            draggable={canEdit}
            onDragStart={(e) => {
              e.dataTransfer.setData(
                'application/x-ops-line',
                JSON.stringify({ lineId: l.id, fromGroupId: g.id })
              )
              e.dataTransfer.effectAllowed = 'move'
            }}
          >
            <div className="min-w-0 flex-1">
              <LineRow
                l={l}
                selectable={canEdit}
                selected={selectedLines.has(l.id)}
                onToggle={() => onToggleLine(l.id)}
                menu={
                  canEdit && others.length ? (
                    <Menu
                      width={200}
                      align="end"
                      trigger={
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-label={`Move line ${l.no} to another group`}
                        >
                          ⋯
                        </Button>
                      }
                      items={[
                        { type: 'group', label: 'Move to…' },
                        ...others.map((o) => ({
                          type: 'item' as const,
                          label: o.name,
                          onSelect: () => onMove(l.id, g.id, o.id, o.name),
                        })),
                      ]}
                    />
                  ) : undefined
                }
              />
            </div>
          </li>
        ))}
      </ul>
      <h3 className="io-eyebrow m-0 mt-1">Suppliers</h3>
      {live.length ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
          {live.map((s) => (
            <li
              key={s.recipientId}
              className="group/sup text-io-ink flex items-center justify-between gap-2"
            >
              <span>
                {s.name}
                {s.isNew ? <span className="text-io-ink-3"> · new</span> : null}
              </span>
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={`Take ${s.name} off ${g.name}`}
                  className="opacity-0 group-focus-within/sup:opacity-100 group-hover/sup:opacity-100"
                  onClick={() => onRemoveSupplier(s.recipientId, s.name)}
                >
                  ×
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-io-ink-3 m-0 text-[13px]">
          None known ·{' '}
          <Link
            href={`/enquiries/${enquiryRef}/suppliers?gap=${g.id}` as Route}
            className="text-io-accent hover:text-io-accent-hover io-focus"
          >
            Find suppliers
          </Link>
        </p>
      )}
      <footer className="mt-1 flex items-center justify-between text-[12.5px]">
        <Link
          href={`/enquiries/${enquiryRef}/suppliers?gap=${g.id}` as Route}
          className="text-io-accent hover:text-io-accent-hover io-focus"
        >
          Find more ↗
        </Link>
        {g.replyBy ? (
          <span className={g.replyByTight ? 'text-io-warn' : 'text-io-ink-3'}>
            Reply by {g.replyBy}
          </span>
        ) : null}
      </footer>
    </section>
  )
}

function RefIcon({ state }: { state: RefRow['state'] }) {
  const map = {
    reserved_here: { mark: '✓', cls: 'bg-io-ok-tint text-io-ok', label: 'Reserved' },
    skipped: { mark: '!', cls: 'bg-io-warn-tint text-io-warn', label: 'Skipped' },
    released: { mark: '–', cls: 'bg-io-fill text-io-ink-3', label: 'Released' },
    reserved_elsewhere: { mark: '–', cls: 'bg-io-fill text-io-ink-3', label: 'Reserved elsewhere' },
  } as const
  const m = map[state]
  return (
    <span
      role="img"
      aria-label={m.label}
      className={`${m.cls} rounded-io-pill grid size-5 flex-none place-items-center text-[11px] font-semibold`}
    >
      {m.mark}
    </span>
  )
}

function RefsCard({
  tab,
  editable,
  pending,
  onReserve,
}: {
  tab: SuppliersTab
  editable: boolean
  pending: boolean
  onReserve: () => void
}) {
  const missing = tab.groups.some((g) => !g.ref && !g.unsorted && g.lines.length)
  return (
    <section
      aria-labelledby="refs-title"
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-5 py-4"
    >
      <h2 id="refs-title" className="io-eyebrow m-0">
        Refs · next free{tab.nextFree ? ` ${tab.nextFree}` : ''}
      </h2>
      <p className="text-io-ink-2 m-0 text-[13px] leading-[1.5]">
        IH-RFQ-YYMM-Pnn, running per month. The Assistant checks reserved refs, drafts and both
        mailboxes’ sent mail before taking one.
      </p>
      {!tab.seriesSeeded ? (
        <p className="text-io-warn m-0 text-[13px]">
          The IH-RFQ series is not set up yet.{' '}
          <Link
            href={'/settings/numbering' as Route}
            className="text-io-accent hover:text-io-accent-hover io-focus"
          >
            Settings › Numbering
          </Link>
        </p>
      ) : null}
      {tab.refs.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {tab.refs.map((r) => (
            <li
              key={`${r.state}:${r.ref}`}
              className="border-io-line flex items-start gap-3 border-t py-3 first:border-t-0"
            >
              <RefIcon state={r.state} />
              <div className="min-w-0 flex-1">
                <p className="text-io-ink m-0 text-[13px] font-medium tabular-nums">
                  {r.ref}
                  {r.state === 'skipped' ? ' skipped' : ''}
                </p>
                <p className="text-io-ink-3 m-0 text-[12.5px]">{r.detail}</p>
              </div>
              {r.mailHref ? (
                <Link
                  href={r.mailHref as Route}
                  className="text-io-accent hover:text-io-accent-hover io-focus flex-none text-[12.5px]"
                >
                  Sent mail
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {editable && tab.seriesSeeded && missing ? (
        <div>
          <Button size="sm" disabled={pending} onClick={onReserve}>
            Reserve refs
          </Button>
        </div>
      ) : null}
    </section>
  )
}
