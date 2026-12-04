'use client'

import { useState } from 'react'
import TenderUploadDrop from './TenderUploadDrop'

/** The tender's documents and the drop for one more (S32-T02): the main document, annexes, forms and addenda. */
export default function TenderDocsCard({
  enquiryRef,
  documents,
}: {
  enquiryRef: string
  documents: ReadonlyArray<{ id: string; name: string; filename: string; kind: string }>
}) {
  const [kind, setKind] = useState<'tender_document' | 'tender_addendum'>('tender_document')
  return (
    <section
      aria-labelledby="tender-docs"
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2.5 border px-[18px] py-4"
    >
      <h2 id="tender-docs" className="io-eyebrow">
        Tender documents
      </h2>
      {documents.length ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {documents.map((d) => (
            <li key={d.id} className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="text-io-ink font-medium">{d.name}</span>
              <span className="text-io-ink-3 truncate">{d.filename}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-io-ink-3 m-0 text-[12.5px]">
          Drop the tender, its annexes and forms: the Assistant reads each for the requirements.
        </p>
      )}
      <label className="text-io-ink-2 flex items-center gap-2 text-[12px]">
        This file is
        <select
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-7 border px-1.5 text-[12px]"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="tender_document">Tender document or annex</option>
          <option value="tender_addendum">Addendum</option>
        </select>
      </label>
      <TenderUploadDrop
        enquiryRef={enquiryRef}
        purpose={{ kind }}
        title="Drop tender documents"
        text="PDF, Excel or Word, up to 20 MB. Read for requirements with their pages."
      />
    </section>
  )
}
