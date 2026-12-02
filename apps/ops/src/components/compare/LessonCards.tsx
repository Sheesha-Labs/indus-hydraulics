import type { LessonCardView } from '../../data/compare'

/** Board 152 (S16-T05): the lessons saved on board 73 that apply to this enquiry, with why each is shown. */
export default function LessonCards({ lessons }: { lessons: LessonCardView[] }) {
  if (!lessons.length) return null
  return (
    <section aria-label="Lessons" className="flex flex-col gap-3">
      {lessons.map((l) => (
        <article
          key={l.id}
          className="bg-io-card border-io-warn-solid rounded-io-card flex flex-col gap-2 border px-[18px] py-4"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase">
              {l.eyebrow}
            </span>
            <span className="text-io-ink-2 text-[12px]">{l.saved}</span>
          </div>
          <p className="text-io-ink m-0 text-[14px]">{l.text}</p>
          <p className="text-io-ink-2 m-0 text-[12.5px]">{l.why}</p>
        </article>
      ))}
    </section>
  )
}
