'use client'

import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import {
  connectZohoReadOnlyAction,
  connectZohoWriteAction,
  disconnectZohoAction,
  dryRunZohoPushAction,
  pinZohoOrganisationAction,
  setZohoPushModeAction,
} from '../../../app/(console)/settings/integrations/actions/zoho'
import type { ZohoCardData } from '../../../data/zoho'

/**
 * The Owner's Zoho controls (S20-T01): Connect read-only (or Reconnect), pick the organisation, a dry-run push of
 * one quotation or company, and Disconnect behind a typed confirmation.
 */
export default function ZohoCardControls({ zoho }: { zoho: ZohoCardData }) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const [org, setOrg] = useState(zoho.organisations[0]?.id ?? '')
  const [type, setType] = useState<'estimate' | 'contact'>('estimate')
  const [ref, setRef] = useState('')
  const [confirm, setConfirm] = useState('')
  const [manual, setManual] = useState(!!zoho.estimateNumberingManualAt)

  const connected = zoho.status === 'connected'
  const run = (fn: () => Promise<string | null>) =>
    start(async () => {
      setMessage(await fn())
    })

  return (
    <div className="flex flex-col gap-3">
      {!connected && zoho.configured ? (
        <div>
          <Button
            variant="primary"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const r = await connectZohoReadOnlyAction({})
                if (r.success) {
                  window.location.assign(r.data.url)
                  return null
                }
                return r.error
              })
            }
          >
            {zoho.status === 'disconnected' ? 'Reconnect read-only' : 'Connect read-only'}
          </Button>
        </div>
      ) : null}

      {connected && zoho.pinned ? (
        <section
          aria-label="Writing to Zoho"
          className="border-io-line flex flex-col gap-2 border-t pt-3"
        >
          <h3 className="io-eyebrow m-0">Writing to Zoho</h3>
          {zoho.readOnly ? (
            <div>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const r = await connectZohoWriteAction({})
                    if (r.success) {
                      window.location.assign(r.data.url)
                      return null
                    }
                    return r.error
                  })
                }
              >
                Allow Ops to create estimates and contacts in Zoho
              </Button>
            </div>
          ) : (
            <>
              <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
                Estimates are created in Zoho with the INDUS/Q number from Operations. Turn Zoho’s
                own estimate auto-numbering to manual, or keep it behind Operations, so Zoho never
                issues an INDUS/Q number itself.
              </p>
              <label className="flex items-center gap-2 text-[12.5px]">
                <input
                  type="checkbox"
                  className="io-focus"
                  checked={manual}
                  disabled={!!zoho.estimateNumberingManualAt}
                  onChange={(e) => setManual(e.currentTarget.checked)}
                />
                Zoho estimate numbering set to manual
              </label>
              <div>
                <Button
                  variant="secondary"
                  disabled={pending || (zoho.pushMode === 'dry_run' && !manual)}
                  onClick={() =>
                    run(async () => {
                      const r = await setZohoPushModeAction({
                        mode: zoho.pushMode === 'live' ? 'dry_run' : 'live',
                        manualNumbering: manual,
                        version: zoho.settingVersion,
                      })
                      return r.success
                        ? `Pushes are ${r.data.mode === 'live' ? 'live' : 'a dry run'} now.`
                        : r.error
                    })
                  }
                >
                  {zoho.pushMode === 'live' ? 'Back to dry run' : 'Switch pushes to live'}
                </Button>
              </div>
            </>
          )}
        </section>
      ) : null}

      {connected && !zoho.pinned ? (
        <div className="flex items-end gap-2">
          <label className="flex flex-col gap-1 text-[12.5px]">
            <span className="text-io-ink-2">Organisation</span>
            <select
              className="io-focus-field border-io-line rounded-io-ctl bg-io-card h-9 min-w-[280px] border px-2 text-[13px]"
              value={org}
              onChange={(e) => setOrg(e.target.value)}
            >
              {zoho.organisations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="primary"
            disabled={pending || !org}
            onClick={() =>
              run(async () => {
                const r = await pinZohoOrganisationAction({ organizationId: org })
                return r.success ? `Pinned ${r.data.orgName}.` : r.error
              })
            }
          >
            Pin organisation
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-[12.5px]">
          <span className="text-io-ink-2">Dry-run push</span>
          <select
            className="io-focus-field border-io-line rounded-io-ctl bg-io-card h-9 border px-2 text-[13px]"
            value={type}
            onChange={(e) => setType(e.target.value === 'contact' ? 'contact' : 'estimate')}
          >
            <option value="estimate">Quotation → estimate</option>
            <option value="contact">Company → contact</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[12.5px]">
          <span className="text-io-ink-2">
            {type === 'estimate' ? 'Quotation number' : 'Company name'}
          </span>
          <input
            className="io-focus-field border-io-line rounded-io-ctl bg-io-card h-9 min-w-[220px] border px-2 text-[13px]"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            placeholder={type === 'estimate' ? 'INDUS/Q…' : 'Company name'}
          />
        </label>
        <Button
          variant="secondary"
          disabled={pending || ref.trim().length < 2}
          onClick={() =>
            run(async () => {
              const r = await dryRunZohoPushAction({ type, ref })
              return r.success ? r.data.summary : r.error
            })
          }
        >
          Dry-run push
        </Button>
      </div>

      {connected || zoho.status === 'disconnected' ? (
        <details>
          <summary className="io-focus text-io-ink-2 cursor-pointer text-[12.5px]">
            Disconnect Zoho Books…
          </summary>
          <div className="mt-2 flex items-end gap-2">
            <label className="flex flex-col gap-1 text-[12.5px]">
              <span className="text-io-ink-2">Type DISCONNECT to confirm</span>
              <input
                className="io-focus-field border-io-line rounded-io-ctl bg-io-card h-9 border px-2 text-[13px]"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
            <Button
              variant="danger"
              disabled={pending || confirm !== 'DISCONNECT'}
              onClick={() =>
                run(async () => {
                  const r = await disconnectZohoAction({ confirm: 'DISCONNECT' })
                  return r.success ? 'Zoho Books disconnected.' : r.error
                })
              }
            >
              Disconnect
            </Button>
          </div>
        </details>
      ) : null}

      <p role="status" className="text-io-ink-2 m-0 min-h-[18px] text-[12.5px]">
        {message ?? ''}
      </p>
    </div>
  )
}
