import { Check } from '@indus/ops-ui/status'

/** Board 116's two promises (P07 rules): the import emails nobody; client names stay inside. */
export default function GuaranteesCard() {
  return (
    <section
      aria-label="What the import never does"
      className="border-io-line bg-io-ok-tint rounded-io-card flex flex-col border px-4.5 py-2"
    >
      {[
        [
          'Nothing from the import emails anyone',
          'No replies, no acknowledgements, no RFQs. It only reads and proposes records for review.',
        ],
        [
          'Client names stay inside',
          'Supplier records never show which client a past RFQ was for, except to Owner and Helper here',
        ],
      ].map(([title, text], i) => (
        <div key={title} className={`flex gap-2.5 py-3 ${i ? 'border-io-line border-t' : ''}`}>
          <Check mark="ok" label="Guaranteed" className="mt-0.5" />
          <div>
            <p className="text-io-ink m-0 text-[13px]">{title}</p>
            <p className="text-io-ink-2 m-0 mt-0.5 text-[12px] leading-[1.5]">{text}</p>
          </div>
        </div>
      ))}
    </section>
  )
}
