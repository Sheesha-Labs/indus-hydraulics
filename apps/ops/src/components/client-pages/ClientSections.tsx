import type { ClientSection } from '@indus/ops-core'

/** Deviations, assumptions, terms and VAT wording, in the document's order, then the validity sentence. */
export default function ClientSections({
  sections,
  validityNote,
}: {
  sections: readonly ClientSection[]
  validityNote: string | null
}) {
  return (
    <div
      data-part="client-sections"
      className="text-io-ink-2 flex flex-col gap-4 text-[14px] leading-[1.55]"
    >
      {sections.map((s) => (
        <section key={s.label} aria-label={s.label}>
          <h2 className="text-io-ink m-0 mb-1 text-[14px] font-semibold">{s.label}</h2>
          <p className="m-0">{s.lines.join(' ')}</p>
        </section>
      ))}
      {validityNote ? <p className="m-0">{validityNote}</p> : null}
    </div>
  )
}
