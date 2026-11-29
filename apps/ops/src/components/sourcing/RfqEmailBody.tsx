import type { RfqDraftView } from '../../data/rfq-draft'

/**
 * The body of an RFQ email as the supplier reads it (boards 135, 105): paragraphs from the stored text, the line
 * block drawn as a table, and the opener sentence marked so a person sees which words came from the supplier's page.
 */
export default function RfqEmailBody({
  text,
  linesBlock,
  lines,
  opener,
}: {
  text: string
  linesBlock: string
  lines: RfqDraftView['lines']
  opener: string | null
}) {
  const parts = text.split(/\n{2,}/).filter((p) => p.trim())
  return (
    <>
      {parts.map((p, i) => {
        if (p.trim() === linesBlock.trim())
          return (
            <table
              key={i}
              className="border-io-mail-rule w-full border-collapse border text-[12.5px]"
            >
              <thead className="bg-io-accent-tint">
                <tr>
                  {['#', 'Our ref', 'Part number', 'Description', 'Qty', 'Make'].map((h) => (
                    <th
                      key={h}
                      scope="col"
                      className="border-io-mail-rule border px-2.5 py-1.5 text-left font-normal"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.position}>
                    <td className="border-io-mail-rule border px-2.5 py-1.5 tabular-nums">
                      {l.position}
                    </td>
                    <td className="border-io-mail-rule border px-2.5 py-1.5 tabular-nums">
                      {l.internalRef}
                    </td>
                    <td className="border-io-mail-rule border px-2.5 py-1.5">{l.partNo ?? '—'}</td>
                    <td className="border-io-mail-rule border px-2.5 py-1.5">{l.description}</td>
                    <td className="border-io-mail-rule border px-2.5 py-1.5 tabular-nums">
                      {l.qty}
                    </td>
                    <td className="border-io-mail-rule border px-2.5 py-1.5">{l.make}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        const at = opener ? p.indexOf(opener) : -1
        const body =
          at >= 0 && opener ? (
            <>
              {p.slice(0, at)}
              <mark className="bg-io-accent-tint text-io-mail-ink rounded-io-tag px-0.5">
                {opener}
              </mark>
              {p.slice(at + opener.length)}
            </>
          ) : (
            p
          )
        return (
          <p key={i} className="whitespace-pre-line">
            {body}
          </p>
        )
      })}
    </>
  )
}
