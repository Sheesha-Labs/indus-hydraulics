'use client'

import { Button } from '@indus/ops-ui/controls'
import { cn } from '@indus/ops-ui/lib/cn'
import { useToast } from '@indus/ops-ui/overlay'
import { SignoffTag } from '@indus/ops-ui/status'
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'
import { saveRuleSettingAction } from '../../app/(console)/settings/actions/settings'

/**
 * One typed setting on "Other rules" (S34-T01): a form generated from the value's JSON schema — numbers,
 * percentages, switches, choices, lists of numbers and labelled sub-fields; never a raw JSON box. The Owner edits
 * and saves (version-checked); a Helper reads.
 */
type Schema = {
  type?: string | string[]
  enum?: unknown[]
  properties?: Record<string, Schema>
  items?: Schema
  anyOf?: Schema[]
  additionalProperties?: Schema | boolean
  minimum?: number
  maximum?: number
  const?: unknown
}

const FRAME =
  'io-focus-field border-io-stroke bg-io-card text-io-ink rounded-io-ctl h-io-field flex min-w-0 items-center border px-3 text-[13px]'
const READONLY = 'bg-io-paper border-io-line text-io-ink-2'

const words = (k: string) => {
  const s = k
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_.]/g, ' ')
    .toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function nonNull(s: Schema): { schema: Schema; nullable: boolean } {
  const opts = s.anyOf?.filter((o) => o.type !== 'null')
  if (s.anyOf && opts?.length === 1) return { schema: opts[0]!, nullable: true }
  return { schema: s, nullable: false }
}

function Node({
  schema: raw,
  value,
  onChange,
  label,
  readOnly,
  path,
}: {
  schema: Schema
  value: unknown
  onChange: (v: unknown) => void
  label: string
  readOnly: boolean
  path: string
}) {
  const id = useId()
  const { schema, nullable } = nonNull(raw)
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type
  if (schema.const !== undefined)
    return (
      <div className="flex flex-col gap-1 text-[12.5px]">
        <span className="text-io-ink-2 font-medium">{label}</span>
        <span className="text-io-ink-3">{String(schema.const)}</span>
      </div>
    )
  if (type === 'object' && schema.properties) {
    const obj = (value ?? {}) as Record<string, unknown>
    return (
      <fieldset className="border-io-line rounded-io-ctl flex min-w-0 flex-col gap-3 border p-3">
        <legend className="text-io-ink-2 px-1 text-[12px] font-medium">{label}</legend>
        <div className="grid grid-cols-2 gap-3">
          {Object.entries(schema.properties).map(([k, s]) => (
            <Node
              key={k}
              schema={s}
              value={obj[k]}
              onChange={(v) => onChange({ ...obj, [k]: v })}
              label={words(k)}
              readOnly={readOnly}
              path={`${path}.${k}`}
            />
          ))}
        </div>
      </fieldset>
    )
  }
  if (
    type === 'object' &&
    schema.additionalProperties &&
    typeof schema.additionalProperties === 'object'
  ) {
    const obj = (value ?? {}) as Record<string, unknown>
    const child = schema.additionalProperties
    return (
      <fieldset className="border-io-line rounded-io-ctl flex min-w-0 flex-col gap-3 border p-3">
        <legend className="text-io-ink-2 px-1 text-[12px] font-medium">{label}</legend>
        <div className="grid grid-cols-2 gap-3">
          {Object.entries(obj).map(([k, v]) => (
            <Node
              key={k}
              schema={child}
              value={v}
              onChange={(nv) => onChange({ ...obj, [k]: nv })}
              label={words(k)}
              readOnly={readOnly}
              path={`${path}.${k}`}
            />
          ))}
        </div>
      </fieldset>
    )
  }
  const field = (control: React.ReactNode) => (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1.5">
      <span className="text-io-ink-2 text-[12px] font-medium">{label}</span>
      {control}
    </label>
  )
  if (type === 'boolean')
    return (
      <label htmlFor={id} className="flex items-center gap-2 text-[12.5px]">
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.checked)}
          className="io-focus size-4"
        />
        {label}
      </label>
    )
  if (schema.enum)
    return field(
      <select
        id={id}
        value={value === null || value === undefined ? '' : String(value)}
        disabled={readOnly}
        onChange={(e) => onChange(e.target.value === '' && nullable ? null : e.target.value)}
        className={cn(FRAME, readOnly && READONLY)}
      >
        {nullable ? <option value="">—</option> : null}
        {schema.enum.map((o) => (
          <option key={String(o)} value={String(o)}>
            {String(o).replace(/_/g, ' ')}
          </option>
        ))}
      </select>
    )
  if (type === 'number' || type === 'integer')
    return field(
      <input
        id={id}
        inputMode="decimal"
        value={value === null || value === undefined ? '' : String(value)}
        readOnly={readOnly}
        onChange={(e) => {
          const t = e.target.value.trim()
          onChange(t === '' && nullable ? null : Number(t))
        }}
        className={cn(FRAME, 'text-right tabular-nums', readOnly && READONLY)}
      />
    )
  if (type === 'array' && schema.items) {
    const it = nonNull(schema.items).schema
    const numeric = it.type === 'number' || it.type === 'integer'
    const list = Array.isArray(value) ? value : []
    return field(
      <input
        id={id}
        value={list.join(', ')}
        readOnly={readOnly}
        onChange={(e) =>
          onChange(
            e.target.value
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean)
              .map((x) => (numeric ? Number(x) : x))
          )
        }
        className={cn(FRAME, readOnly && READONLY)}
      />
    )
  }
  return field(
    <input
      id={id}
      value={value === null || value === undefined ? '' : String(value)}
      readOnly={readOnly}
      onChange={(e) => onChange(e.target.value === '' && nullable ? null : e.target.value)}
      className={cn(FRAME, readOnly && READONLY)}
    />
  )
}

export default function RuleEditor({
  settingKey,
  label,
  schema,
  value: initial,
  version,
  awaiting,
  canEdit,
}: {
  settingKey: string
  label: string
  schema: Record<string, unknown>
  value: unknown
  version: number
  awaiting: boolean
  canEdit: boolean
}) {
  const [value, setValue] = useState<unknown>(initial)
  const [pending, start] = useTransition()
  const { toast } = useToast()
  const router = useRouter()
  const anchor = settingKey.replace(/[^a-z0-9]+/gi, '-')
  return (
    <section
      id={anchor}
      data-part="rule"
      className="rounded-io-card border-io-line bg-io-card flex scroll-mt-6 flex-col gap-3 border px-[18px] py-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 text-[14px] font-medium">{label}</h3>
        {canEdit ? null : <span className="text-io-ink-3 text-[12px]">Owner only</span>}
      </div>
      <Node
        schema={schema as Schema}
        value={value}
        onChange={setValue}
        label={label}
        readOnly={!canEdit}
        path={settingKey}
      />
      <div className="flex items-center justify-between gap-3">
        {awaiting ? <SignoffTag /> : <span />}
        {canEdit ? (
          <Button
            variant="secondary"
            size="sm"
            busy={pending}
            onClick={() =>
              start(async () => {
                const r = await saveRuleSettingAction({ key: settingKey, value, version })
                if (!r.success) toast({ kind: 'error', title: r.error })
                else {
                  toast({ kind: 'success', title: `${label} saved` })
                  router.refresh()
                }
              })
            }
          >
            Save
          </Button>
        ) : null}
      </div>
    </section>
  )
}
