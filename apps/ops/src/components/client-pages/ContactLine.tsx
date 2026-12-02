import type { ClientContact } from '../../data/client-pages'

/** "Krishan Bhatia · sales@ · phone" (boards 228, 231): who to write to. Never a personal address. */
export default function ContactLine({
  contact,
  layout = 'stack',
}: {
  contact: ClientContact
  layout?: 'stack' | 'inline'
}) {
  const parts = [
    contact.name ? <span key="n">{contact.name}</span> : null,
    contact.email ? (
      <a
        key="e"
        className="io-focus rounded-io-tag hover:underline"
        href={`mailto:${contact.email}`}
      >
        {contact.email}
      </a>
    ) : null,
    contact.phone ? (
      <a
        key="p"
        className="io-focus rounded-io-tag hover:underline"
        href={`tel:${contact.phone.replace(/\s+/g, '')}`}
      >
        {contact.phone}
      </a>
    ) : null,
  ].filter(Boolean)
  if (!parts.length) return null
  if (layout === 'inline')
    return (
      <p data-part="contact" className="text-io-ink m-0 flex flex-wrap gap-x-1.5 text-[14px]">
        {parts.flatMap((p, i) =>
          i
            ? [
                <span key={`s${i}`} aria-hidden="true">
                  ·
                </span>,
                p,
              ]
            : [p]
        )}
      </p>
    )
  return (
    <address
      data-part="contact"
      className="text-io-ink flex flex-col gap-1.5 text-[13.5px] not-italic"
    >
      {parts}
    </address>
  )
}
