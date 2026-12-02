'use client'

import { useId, useState } from 'react'
import type { ClientResult } from '../../lib/define-client-action'

export interface UploadedFile {
  key: string
  filename: string
}

type SlotAction = (i: {
  token: string
  filename: string
  size: number
}) => Promise<ClientResult<{ key: string; uploadUrl: string }>>

/**
 * A client page's drop zone (board 229: "Drop your PO here, or browse · PDF, up to 20 MB"): each file goes straight
 * to Storage through a signed single-object URL the server issued for this link; the server checks the bytes again
 * before it records anything.
 */
export default function FileDrop({
  token,
  slot,
  label,
  hint,
  max = 1,
  maxMb,
  value,
  onChange,
}: {
  token: string
  slot: SlotAction
  label: string
  hint: string
  max?: number
  maxMb: number
  value: UploadedFile[]
  onChange: (files: UploadedFile[]) => void
}) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [over, setOver] = useState(false)

  async function add(list: FileList | null) {
    if (!list?.length) return
    setError(null)
    const picked = Array.from(list).slice(0, Math.max(0, max - value.length))
    if (!picked.length) {
      setError(`Up to ${max} file${max === 1 ? '' : 's'}.`)
      return
    }
    setBusy(true)
    const out = [...value]
    for (const f of picked) {
      if (f.size > maxMb * 1024 * 1024) {
        setError(`${f.name} is over ${maxMb} MB.`)
        continue
      }
      const s = await slot({ token, filename: f.name, size: f.size })
      if (!s.success) {
        setError(s.error)
        continue
      }
      let ok = false
      try {
        ok = (
          await fetch(s.data.uploadUrl, {
            method: 'PUT',
            body: f,
            headers: { 'content-type': f.type || 'application/octet-stream', 'x-upsert': 'false' },
          })
        ).ok
      } catch {
        ok = false
      }
      if (!ok) setError('The upload did not finish. Check your connection and try again.')
      else out.push({ key: s.data.key, filename: f.name })
    }
    onChange(max === 1 ? out.slice(-1) : out)
    setBusy(false)
  }

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={id}
        data-part="file-drop"
        data-over={over || undefined}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          void add(e.dataTransfer.files)
        }}
        className="border-io-stroke rounded-io-ctl data-[over]:border-io-accent data-[over]:bg-io-accent-wash focus-within:border-io-accent flex min-h-[96px] cursor-pointer flex-col items-center justify-center gap-2 border border-dashed px-4 py-5 text-center"
      >
        <span className="text-io-ink text-[14px]">{busy ? 'Uploading…' : label}</span>
        <span className="text-io-ink-3 text-[12.5px]">{hint}</span>
        <input
          id={id}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          multiple={max > 1}
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            void add(e.target.files)
            e.target.value = ''
          }}
        />
      </label>
      {value.length ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
          {value.map((f) => (
            <li key={f.key} className="flex items-center justify-between gap-3">
              <span className="truncate">{f.filename}</span>
              <button
                type="button"
                className="io-focus text-io-ink-3 hover:text-io-ink rounded-io-tag"
                onClick={() => onChange(value.filter((x) => x.key !== f.key))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[13px]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
