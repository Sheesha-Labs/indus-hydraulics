import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Board 216 · Email templates (S34-T03): every live template, grouped by who it goes to, and the selected one in
 * full. One query (the list carries every field the editor needs; templates are a few dozen short rows).
 */
export type TemplateGroup = 'Clients · sales@' | 'Suppliers · purchase@' | 'Website visitors and system'

export interface TemplateView {
  key: string
  label: string
  group: TemplateGroup
  mailboxRole: 'client' | 'supplier' | null
  subject: string
  body: string
  toneNotes: string
  variables: string[]
  learnFromSent: boolean
  learnedAt: string | null
  exemplarCount: number
  version: number
  awaiting: boolean
}

export const GROUP_ORDER: readonly TemplateGroup[] = ['Clients · sales@', 'Suppliers · purchase@', 'Website visitors and system']

const groupOf = (role: string | null): TemplateGroup =>
  role === 'client' ? 'Clients · sales@' : role === 'supplier' ? 'Suppliers · purchase@' : 'Website visitors and system'

export async function getEmailTemplates(): Promise<TemplateView[]> {
  const rows = await opsDb.emailTemplate.findMany({
    where: { archivedAt: null },
    orderBy: [{ label: 'asc' }],
    select: {
      key: true,
      label: true,
      mailboxRole: true,
      subjectTemplate: true,
      bodyTemplate: true,
      toneNotes: true,
      variables: true,
      learnFromSent: true,
      learnedAt: true,
      exemplarCount: true,
      version: true,
      signoffStatus: true,
    },
  })
  return rows.map((r) => ({
    key: r.key,
    label: r.label,
    group: groupOf(r.mailboxRole),
    mailboxRole: r.mailboxRole === 'client' || r.mailboxRole === 'supplier' ? r.mailboxRole : null,
    subject: r.subjectTemplate,
    body: r.bodyTemplate,
    toneNotes: r.toneNotes ?? '',
    variables: r.variables,
    learnFromSent: r.learnFromSent,
    learnedAt: r.learnedAt?.toISOString() ?? null,
    exemplarCount: r.exemplarCount,
    version: r.version,
    awaiting: r.signoffStatus === 'awaiting',
  }))
}
