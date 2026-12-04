'use client'

import { Button } from '@indus/ops-ui/controls'
import { cn } from '@indus/ops-ui/lib/cn'
import { useToast } from '@indus/ops-ui/overlay'
import { Chip, SignoffTag } from '@indus/ops-ui/status'
import { useRouter } from 'next/navigation'
import { useId, useTransition, type ReactNode } from 'react'
import { savePricingSettingsAction } from '../../app/(console)/settings/pricing/actions/pricing'
import type { PricingSettingsView } from '../../data/settings-pricing'
import HeaderActions from '../route/HeaderActions'
import LeaveGuard from './LeaveGuard'
import ManualRateDialog from './ManualRateDialog'
import { useDirtyForm } from './useDirtyForm'

type V = PricingSettingsView

const INPUT =
  'io-focus-field border-io-stroke bg-io-card rounded-io-ctl h-[30px] w-[84px] border px-2 text-right text-[12.5px] tabular-nums'
const RO = 'bg-io-paper border-io-line text-io-ink-2'
const BOX = 'rounded-io-ctl bg-io-paper border-io-line flex flex-col border px-3 py-1'

function Row({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-[12.5px]">
      <span className="flex flex-col">
        <span>{label}</span>
        {help ? <span className="text-io-ink-3 text-[11.5px]">{help}</span> : null}
      </span>
      <span className="flex items-center gap-1.5">{children}</span>
    </div>
  )
}

function Num({
  value,
  onChange,
  ro,
  label,
  suffix = '%',
}: {
  value: number | null | undefined
  onChange: (n: number) => void
  ro: boolean
  label: string
  suffix?: string
}) {
  const id = useId()
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        inputMode="decimal"
        value={value === null || value === undefined ? '' : String(value)}
        readOnly={ro}
        onChange={(e) => onChange(Number(e.target.value))}
        className={cn(INPUT, ro && RO)}
      />
      {suffix ? <span className="text-io-ink-3 w-6">{suffix}</span> : null}
    </>
  )
}

function Card({
  id,
  title,
  awaiting,
  children,
}: {
  id: string
  title: string
  awaiting?: boolean
  children: ReactNode
}) {
  return (
    <section
      id={id}
      className="rounded-io-card border-io-line bg-io-card flex scroll-mt-6 flex-col gap-3 border px-[18px] py-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="io-eyebrow m-0 font-normal">{title}</h2>
        {awaiting ? <SignoffTag /> : null}
      </div>
      {children}
    </section>
  )
}

/**
 * Board 215 · Pricing, VAT and FX (S34-T02). The Owner edits; Save appears in the header once something changed
 * and writes every changed part in one transaction. A Helper reads (inputs read-only, "Owner only").
 */
export default function PricingForm({ view, canEdit }: { view: V; canEdit: boolean }) {
  const ro = !canEdit
  const form = useDirtyForm({
    pricing: view.pricing.value,
    landed: view.landed.value,
    vat: view.vat.value,
    fx: view.fx.value,
    categories: view.categories,
  })
  const v = form.value
  const [pending, start] = useTransition()
  const { toast } = useToast()
  const router = useRouter()
  const p = v.pricing
  const setP = (patch: Partial<typeof p>) => form.set('pricing', { ...p, ...patch })
  const save = () =>
    start(async () => {
      const c = new Set(form.changed)
      const r = await savePricingSettingsAction({
        ...(c.has('pricing')
          ? { pricing: { value: v.pricing, version: view.pricing.version } }
          : {}),
        ...(c.has('landed') ? { landed: { value: v.landed, version: view.landed.version } } : {}),
        ...(c.has('vat') ? { vat: { value: v.vat, version: view.vat.version } } : {}),
        ...(c.has('fx') ? { fx: { value: v.fx, version: view.fx.version } } : {}),
        ...(c.has('categories')
          ? {
              categories: v.categories
                .filter(
                  (x, i) => x.marginPct !== null && x.marginPct !== view.categories[i]?.marginPct
                )
                .map((x) => ({ tradeId: x.tradeId, pct: x.marginPct! })),
            }
          : {}),
      })
      if (!r.success) {
        toast({ kind: 'error', title: r.error })
        return
      }
      toast({ kind: 'success', title: 'Pricing settings saved' })
      form.commit()
      router.refresh()
    })
  return (
    <div data-built="settings-pricing" className="grid grid-cols-2 items-start gap-4">
      <LeaveGuard changes={form.changed.length} />
      <HeaderActions>
        {canEdit ? (
          form.dirty ? (
            <span className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={form.reset}>
                Discard
              </Button>
              <Button variant="primary" size="sm" busy={pending} onClick={save}>
                Save · {form.changed.length} change{form.changed.length === 1 ? '' : 's'}
              </Button>
            </span>
          ) : null
        ) : (
          <Chip tone="n" label="Owner only" />
        )}
      </HeaderActions>
      <div className="flex flex-col gap-4">
        <Card id="pricing" title="Pricing" awaiting={view.pricing.awaiting}>
          <div className={BOX}>
            <Row label="Default margin">
              <Num
                label="Default margin"
                value={p.marginPct}
                ro={ro}
                onChange={(n) => setP({ marginPct: n })}
              />
            </Row>
            <Row label="Floor" help="Below this the Assistant always asks and you give a reason">
              <span id="floor" />
              <Num
                label="Floor"
                value={p.floorPct}
                ro={ro}
                onChange={(n) => setP({ floorPct: n })}
              />
            </Row>
            <Row label="Hard minimum" help="The Assistant never proposes below this">
              <Num
                label="Hard minimum"
                value={p.hardMinPct}
                ro={ro}
                onChange={(n) => setP({ hardMinPct: n })}
              />
            </Row>
            <Row
              label="Rounding"
              help={`Up to AED ${p.rounding.stepAed}; AED ${p.rounding.above.stepAed} above AED ${p.rounding.above.thresholdAed.toLocaleString('en-US')}`}
            >
              <span id="rounding" />
              <Num
                label="Round up to (AED)"
                suffix="AED"
                value={p.rounding.stepAed}
                ro={ro}
                onChange={(n) => setP({ rounding: { ...p.rounding, stepAed: n } })}
              />
            </Row>
            <Row label="Above">
              <Num
                label="Rounding threshold (AED)"
                suffix="AED"
                value={p.rounding.above.thresholdAed}
                ro={ro}
                onChange={(n) =>
                  setP({
                    rounding: { ...p.rounding, above: { ...p.rounding.above, thresholdAed: n } },
                  })
                }
              />
              <Num
                label="Round up above the threshold (AED)"
                suffix="AED"
                value={p.rounding.above.stepAed}
                ro={ro}
                onChange={(n) =>
                  setP({ rounding: { ...p.rounding, above: { ...p.rounding.above, stepAed: n } } })
                }
              />
            </Row>
            <Row
              label="Price guard"
              help="Asks when a price moves more than this from the last one"
            >
              <Num
                label="Price guard"
                value={p.priceGuardPct}
                ro={ro}
                onChange={(n) => setP({ priceGuardPct: n })}
              />
            </Row>
          </div>
          <h3 id="categories" className="io-eyebrow m-0 scroll-mt-6 font-normal">
            Per category
          </h3>
          <div className={BOX}>
            {v.categories.length ? (
              v.categories.map((c, i) => (
                <Row key={c.tradeId} label={c.name}>
                  <Num
                    label={`${c.name} margin`}
                    value={c.marginPct}
                    ro={ro}
                    onChange={(n) =>
                      form.set(
                        'categories',
                        v.categories.map((x, k) => (k === i ? { ...x, marginPct: n } : x))
                      )
                    }
                  />
                </Row>
              ))
            ) : (
              <span className="text-io-ink-3 py-1.5 text-[12.5px]">No categories yet.</span>
            )}
          </div>
        </Card>
        <Card
          id="landed"
          title="Landed-cost defaults · only when no data"
          awaiting={view.landed.awaiting}
        >
          <div className={BOX}>
            {(['freightPct', 'insurancePct', 'dutyPct', 'bankPct'] as const).map((k) => (
              <Row
                key={k}
                label={
                  {
                    freightPct: 'Freight',
                    insurancePct: 'Insurance',
                    dutyPct: 'Duty',
                    bankPct: 'Bank',
                  }[k]
                }
              >
                <Num
                  label={k}
                  value={v.landed[k]}
                  ro={ro}
                  onChange={(n) => form.set('landed', { ...v.landed, [k]: n })}
                />
              </Row>
            ))}
          </div>
        </Card>
      </div>
      <div className="flex flex-col gap-4">
        <Card id="vat" title="VAT" awaiting={view.vat.awaiting}>
          <div className="rounded-io-ctl border-io-accent flex flex-col gap-1 border-2 px-3 py-2.5 text-[12.5px]">
            <span className="font-medium">Export: zero-rated</span>
            <span className="text-io-ink-2">
              Note &ldquo;{v.vat.exportWording}&rdquo;; evidence checklist{' '}
              {(v.vat.exportEvidence ?? []).join(', ')}
            </span>
          </div>
          <div className="rounded-io-ctl border-io-accent flex flex-col gap-1 border-2 px-3 py-2.5 text-[12.5px]">
            <Row label={`Local: ${v.vat.standardRatePct}%`}>
              <Num
                label="Standard VAT rate"
                value={v.vat.standardRatePct}
                ro={ro}
                onChange={(n) => form.set('vat', { ...v.vat, standardRatePct: n })}
              />
            </Row>
            <label className="text-io-ink-2 flex items-center gap-2">
              <input
                type="checkbox"
                disabled={ro}
                checked={v.vat.aedLineWhenForeign === true}
                onChange={(e) =>
                  form.set('vat', { ...v.vat, aedLineWhenForeign: e.target.checked })
                }
              />
              AED VAT line when quoting in another currency
            </label>
          </div>
          <div className="rounded-io-ctl border-io-accent flex flex-col gap-1 border-2 px-3 py-2.5 text-[12.5px]">
            <span className="font-medium">Mixed</span>
            <Row label="Goods">
              <Num
                label="Mixed: goods VAT"
                value={v.vat.mixedGoodsPct}
                ro={ro}
                onChange={(n) => form.set('vat', { ...v.vat, mixedGoodsPct: n })}
              />
            </Row>
            <Row label="Local services">
              <Num
                label="Mixed: local services VAT"
                value={v.vat.mixedServicesPct}
                ro={ro}
                onChange={(n) => form.set('vat', { ...v.vat, mixedServicesPct: n })}
              />
            </Row>
          </div>
          <label className="flex items-center justify-between gap-3 text-[12.5px]">
            Offer &ldquo;{v.vat.localWording}&rdquo; line
            <input
              type="checkbox"
              disabled={ro}
              checked={v.vat.offerLine === true}
              onChange={(e) => form.set('vat', { ...v.vat, offerLine: e.target.checked })}
            />
          </label>
        </Card>
        <Card id="fx" title="FX" awaiting={view.fx.awaiting}>
          <div className={BOX}>
            <Row label="Source">
              <span className="text-io-ink-2">
                Central Bank of the UAE · daily {v.fx.fetchTimes.join(', ')}
              </span>
            </Row>
            <Row label="Lock">
              <span className="text-io-ink-2">At supplier quote capture</span>
            </Row>
            <Row label="Reprice alert" help="Move over">
              <Num
                label="Reprice alert threshold"
                value={v.fx.repriceThresholdPct}
                ro={ro}
                onChange={(n) => form.set('fx', { ...v.fx, repriceThresholdPct: n })}
              />
            </Row>
          </div>
          <div className="flex items-center justify-between gap-3 text-[12px]">
            <span className="text-io-ink-3">
              {view.latestUsd
                ? `Latest rate: USD ${view.latestUsd.rate} · ${view.latestUsd.source === 'manual' ? 'manual' : 'CBUAE'} rate date ${view.latestUsd.rateDate}`
                : 'No rate stored yet'}
            </span>
            {canEdit ? <ManualRateDialog /> : null}
          </div>
        </Card>
      </div>
    </div>
  )
}
