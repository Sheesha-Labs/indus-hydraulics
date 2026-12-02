import type { Route } from 'next'
import Link from 'next/link'
import { RenderedEmail } from '@indus/ops-ui/mail'
import { Chip, SignoffTag } from '@indus/ops-ui/status'
import SenderChoice from '../../../../../components/settings/intake/SenderChoice'
import VisitorTemplateEditor from '../../../../../components/settings/intake/VisitorTemplateEditor'
import { getVisitorEmailsPage } from '../../../../../data/intake-settings'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { VISITOR_TEMPLATES, type VisitorTemplateKey } from '../../../../../server/intake/settings'

/**
 * Board 236 · Settings › Intake › Visitor emails (S19-T05): the three emails a website visitor can get (RFQ
 * received, call-back confirmed, we tried to call you) as the visitor sees them, filled from a neutral sample;
 * the Owner's editor; the sender decision (C26, awaiting sign-off); and the sent log with Resend's delivery
 * status. The Helper reads, with visitor addresses masked.
 */
export default async function VisitorEmailsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/settings/intake/visitor-emails'))
  const sp = await searchParams
  const tab = VISITOR_TEMPLATES.some((t) => t.key === sp.tab)
    ? (sp.tab as VisitorTemplateKey)
    : 'visitor_rfq_received'
  const p = await getVisitorEmailsPage(user, tab)
  const s = p.selected
  const fromName = /^(.*?)\s*</.exec(s.preview.from)?.[1] ?? ''
  const fromAddress = /<([^>]+)>/.exec(s.preview.from)?.[1] ?? s.preview.from
  return (
    <div
      data-built="visitor-emails"
      className="grid grid-cols-[minmax(0,1fr)_480px] items-start gap-5"
    >
      <div className="flex min-w-0 flex-col gap-4">
        <nav aria-label="Visitor emails" className="flex flex-wrap gap-2">
          {p.templates.map((t) => (
            <Link
              key={t.key}
              href={`/settings/intake/visitor-emails?tab=${t.key}` as Route}
              aria-current={t.key === s.key ? 'page' : undefined}
              className={`rounded-io-pill io-focus border px-3.5 py-1.5 text-[13px] ${
                t.key === s.key
                  ? 'bg-io-navy text-io-card border-io-navy'
                  : 'bg-io-card border-io-stroke text-io-ink'
              }`}
            >
              {t.tab}
            </Link>
          ))}
        </nav>
        <RenderedEmail
          subject={s.preview.subject}
          from={{ name: fromName, address: fromAddress }}
          to={s.preview.to}
          time="Preview"
          body={s.preview.body.split(/\n{2,}/).map((para, i) => (
            <p key={i} className="whitespace-pre-line">
              {para}
            </p>
          ))}
        />
        {s.awaiting ? (
          <p className="text-io-ink-2 m-0 flex items-center gap-2 text-[12px]">
            <SignoffTag /> The wording waits for the Owner’s sign-off.
          </p>
        ) : null}
        {p.canEdit ? <VisitorTemplateEditor key={`${s.key}:${s.version}`} t={s} /> : null}
      </div>
      <div className="flex flex-col gap-4">
        <section
          aria-label="Sender"
          className={`bg-io-card rounded-io-card flex flex-col gap-3 border p-5 ${
            p.sender.awaiting ? 'border-io-warn' : 'border-io-line'
          }`}
        >
          <p className="flex items-center justify-between gap-2">
            <span className="io-eyebrow">Sender · decision</span>
            {p.sender.awaiting ? <Chip tone="warn" label="Open" /> : null}
          </p>
          <SenderChoice sender={p.sender} canEdit={p.canEdit} />
        </section>
        <section
          aria-label="Sent log"
          className="bg-io-card border-io-line rounded-io-card flex flex-col border"
        >
          <h2 className="io-eyebrow m-0 px-5 pt-4 pb-3">Sent log</h2>
          {p.sent.length ? (
            <ol className="m-0 flex list-none flex-col p-0">
              {p.sent.map((r) => (
                <li
                  key={r.id}
                  className="border-io-line grid grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-3 border-t px-5 py-3 text-[12.5px]"
                >
                  <span className="text-io-ink-2 tabular-nums">{r.when}</span>
                  <span className="flex min-w-0 flex-col">
                    <span>{r.template}</span>
                    <span className="text-io-ink-2 truncate">{r.to}</span>
                  </span>
                  <Chip tone={r.status.tone} label={r.status.label} />
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-io-ink-3 border-io-line m-0 border-t px-5 py-4 text-[12.5px]">
              No visitor email yet. While the route is admin or both, the website’s own email
              acknowledges.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
