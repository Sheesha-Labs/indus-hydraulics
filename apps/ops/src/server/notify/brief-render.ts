import {
  briefNeedsPhrase,
  fillTemplate,
  type BriefCount,
  type BriefItem,
  type BriefModel,
} from '@indus/ops-core'

/**
 * The brief's email (S30-T04, board 179): plain HTML that works without images (a single-column table, system
 * fonts, no colours of its own) and a text part. Headings and the footer come from the email_template row's
 * "name: text" lines; code adds only counts, refs, fixed kind labels and absolute console links built from
 * NEXT_PUBLIC_OPS_BASE_URL (no token, no session id, no tracking parameter).
 */
export interface BriefTemplate {
  subjectTemplate: string
  bodyTemplate: string
}

export type BriefCopy = Record<
  'needs_you' | 'came_in' | 'done_for_you' | 'late' | 'empty' | 'open_all' | 'footer',
  string
>

const FALLBACK: BriefCopy = {
  needs_you: 'Needs you',
  came_in: 'Came in',
  done_for_you: 'Done for you',
  late: 'Late or at risk',
  empty: 'Nothing here.',
  open_all: 'Open Today',
  footer: 'Change in Settings → Notifications',
}

export function briefCopy(body: string, values: Record<string, string>): BriefCopy {
  const out: BriefCopy = { ...FALLBACK }
  for (const line of body.split('\n')) {
    const i = line.indexOf(':')
    if (i <= 0) continue
    const name = line.slice(0, i).trim() as keyof BriefCopy
    if (name in out) out[name] = fillTemplate(line.slice(i + 1).trim(), values).text
  }
  return out
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  )

const FONT = "font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif"

function itemLine(i: BriefItem): string {
  return [i.kind, i.ref].filter(Boolean).join(' · ')
}

export function renderBrief(input: {
  model: BriefModel
  template: BriefTemplate
  weekday: string
  briefTime: string
  /** Absolute link for a console path (opsUrl). */
  link: (path: string) => string
}): { subject: string; html: string; text: string } {
  const { model } = input
  const values = {
    weekday: input.weekday,
    needs_phrase: briefNeedsPhrase(model.needsYou.count),
    brief_time: input.briefTime,
  }
  const subject = fillTemplate(input.template.subjectTemplate, values).text
  const copy = briefCopy(input.template.bodyTemplate, values)

  const htmlItems = (items: BriefItem[]) =>
    items
      .map(
        (i) =>
          `<tr><td style="${FONT};font-size:14px;padding:6px 0">${esc(itemLine(i))}</td><td style="${FONT};font-size:14px;padding:6px 0;text-align:right"><a href="${esc(input.link(i.path))}">${esc(i.action)}</a></td></tr>`
      )
      .join('')
  const htmlCounts = (rows: BriefCount[]) =>
    rows.length
      ? rows
          .map(
            (c) =>
              `<tr><td style="${FONT};font-size:14px;padding:4px 0">${esc(c.kind)}</td><td style="${FONT};font-size:14px;padding:4px 0;text-align:right">${c.count}</td></tr>`
          )
          .join('')
      : `<tr><td style="${FONT};font-size:14px;padding:4px 0" colspan="2">${esc(copy.empty)}</td></tr>`
  const block = (title: string, rows: string, more?: number) =>
    `<tr><td colspan="2" style="${FONT};font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;padding:18px 0 4px">${esc(title)}${more !== undefined ? ` · ${more}` : ''}</td></tr>${rows}`

  const html = `<!doctype html><html><body style="margin:0;padding:24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto"><tbody>
<tr><td colspan="2" style="${FONT};font-size:20px;padding:0 0 4px">${esc(subject)}</td></tr>
${block(copy.needs_you, model.needsYou.items.length ? htmlItems(model.needsYou.items) : `<tr><td style="${FONT};font-size:14px;padding:4px 0" colspan="2">${esc(copy.empty)}</td></tr>`, model.needsYou.count)}
${block(copy.came_in, htmlCounts(model.cameIn))}
${block(copy.done_for_you, htmlCounts(model.doneForYou))}
${block(copy.late, model.late.items.length ? htmlItems(model.late.items) : `<tr><td style="${FONT};font-size:14px;padding:4px 0" colspan="2">${esc(copy.empty)}</td></tr>`, model.late.count)}
<tr><td colspan="2" style="${FONT};font-size:14px;padding:20px 0 0"><a href="${esc(input.link('/today'))}">${esc(copy.open_all)}</a></td></tr>
<tr><td colspan="2" style="${FONT};font-size:12px;padding:20px 0 0">${esc(copy.footer)}</td></tr>
</tbody></table></body></html>`

  const textItems = (items: BriefItem[]) =>
    items.length
      ? items.map((i) => `- ${itemLine(i)}: ${input.link(i.path)}`).join('\n')
      : copy.empty
  const textCounts = (rows: BriefCount[]) =>
    rows.length ? rows.map((c) => `- ${c.kind}: ${c.count}`).join('\n') : copy.empty
  const text = [
    subject,
    `${copy.needs_you} · ${model.needsYou.count}\n${textItems(model.needsYou.items)}`,
    `${copy.came_in}\n${textCounts(model.cameIn)}`,
    `${copy.done_for_you}\n${textCounts(model.doneForYou)}`,
    `${copy.late} · ${model.late.count}\n${textItems(model.late.items)}`,
    `${copy.open_all}: ${input.link('/today')}`,
    copy.footer,
  ].join('\n\n')
  return { subject, html, text }
}
