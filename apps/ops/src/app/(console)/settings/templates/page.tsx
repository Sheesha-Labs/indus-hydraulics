import type { Route } from 'next'
import Link from 'next/link'
import TemplateEditor from '../../../../components/settings/TemplateEditor'
import { GROUP_ORDER, getEmailTemplates } from '../../../../data/settings-templates'
import { can, requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Board 216 · Email templates (T7 body, S34-T03): every template by who it goes to, the selected one in the
 * editor (?template=<key>). Client and visitor templates are the Owner's; a Helper who may send supplier mail edits
 * the supplier ones; otherwise read only.
 */
export default async function SettingsTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/settings/templates'))
  const key = (await searchParams).template
  const all = await getEmailTemplates()
  const selected = all.find((t) => t.key === key) ?? all[0] ?? null
  const canEdit = (role: string | null) =>
    user.role === 'owner' || (role === 'supplier' && can(user, 'canSendSupplierMail'))
  return (
    <div
      data-built="settings-templates"
      className="grid grid-cols-[220px_minmax(0,1fr)] items-start gap-4"
    >
      <nav
        aria-label="Email templates"
        className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border py-3"
      >
        {GROUP_ORDER.map((g) => {
          const items = all.filter((t) => t.group === g)
          if (!items.length) return null
          return (
            <div key={g} className="flex flex-col">
              <span className="io-eyebrow px-4 py-1">{g}</span>
              {items.map((t) => (
                <Link
                  key={t.key}
                  href={`/settings/templates?template=${encodeURIComponent(t.key)}` as Route}
                  aria-current={t.key === selected?.key ? 'page' : undefined}
                  className="io-focus aria-[current=page]:bg-io-accent-tint aria-[current=page]:text-io-accent px-4 py-1.5 text-[13px]"
                >
                  {t.label}
                </Link>
              ))}
            </div>
          )
        })}
      </nav>
      {selected ? (
        <TemplateEditor
          key={`${selected.key}:${selected.version}`}
          t={selected}
          canEdit={canEdit(selected.mailboxRole)}
        />
      ) : (
        <p className="text-io-ink-3 m-0 text-[13px]">No email templates yet.</p>
      )}
    </div>
  )
}
