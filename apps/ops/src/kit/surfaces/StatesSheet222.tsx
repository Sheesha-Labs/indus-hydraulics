import { ConflictCard, FailureCard, RecipientResults } from '@indus/ops-ui/assistant'

/**
 * Board 222 as a sheet (S36-T03): the seven failure cards. Fictional names; no session, no database. The link
 * expiry is the C20 setting (60 days), not the board's 30.
 */
export default function StatesSheet222() {
  return (
    <main
      data-built="kit-states-222"
      className="bg-io-paper flex min-h-screen w-[1440px] flex-col gap-4 px-[33px] py-[29px]"
    >
      <p className="text-io-ink-2 m-0 text-[12.5px]">
        Every failure says what happened, what was and was not sent, and the next step. Nothing is
        retried on its own after a human approval.
      </p>
      <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] items-start gap-[17px]">
        <FailureCard
          eyebrow="Bounced"
          boardRef="P03 96"
          tone="bad"
          text="Chaser to Supplier A bounced. buyer@supplier-a.example: address not found."
          actions={[{ label: 'Resend to quotes@', primary: true }, { label: 'Fix contact' }]}
        />
        <FailureCard
          eyebrow="Rejected by recipient"
          tone="bad"
          text="Supplier B’s server rejected the email as possible spam (550 5.7.1)."
          detail="Usually a filter on their side. Call their contact, or resend without the attachment and share it as a link."
          actions={[{ label: 'Resend as link', primary: true }, { label: 'Copy text' }]}
        />
        <FailureCard
          eyebrow="Attachment too large"
          tone="warn"
          text="INDUS-Q26941.pdf with datasheets is 31 MB; Gmail’s limit is 25 MB."
          actions={[
            { label: 'Send as link instead?', primary: true },
            { label: 'Drop the datasheets' },
          ]}
          footnote="The link opens a client document page that expires in 60 days."
        />
        <FailureCard
          eyebrow="Partial success"
          boardRef="keeps board 34"
          tone="warn"
          text="4 of 5 RFQs sent. Supplier E failed: connection timed out."
          actions={[{ label: 'Retry Supplier E', primary: true }, { label: 'Remove Supplier E' }]}
        >
          <RecipientResults
            rows={[
              { names: 'Supplier A · Supplier B · Supplier C · Supplier D', status: 'Sent' },
              { names: 'Supplier E', status: 'Failed' },
            ]}
          />
        </FailureCard>
        <FailureCard
          eyebrow="Document render failed"
          tone="bad"
          text="INDUS/OA1088 could not be made into a PDF. The stamp image is missing from Settings."
          actions={[
            { label: 'Upload stamp', primary: true },
            { label: 'Make it without the stamp' },
          ]}
          footnote="Nothing was sent. The acknowledgement waits in Review."
        />
        <FailureCard
          eyebrow="Approved too late · stale"
          boardRef="P05 103"
          tone="warn"
          text="Not sent. The client replied at 10:02, after this quotation was drafted. Their email asks for 60 days credit."
          actions={[{ label: 'Redraft', primary: true }, { label: 'Open their email' }]}
          footnote="Stale cards are never sent. Redrafting keeps your edits where they still apply."
        />
        <ConflictCard
          eyebrow="Conflict · the Helper edited the same record"
          boardRef="P05 110"
          initials="HE"
          text="Helper changed IH-RFQ-2609-P12 at 10:22 while you were editing it."
          theirName="Helper"
          yours={[
            { text: 'Reply-by 30 Sep' },
            { text: '5 suppliers' },
            { text: 'Supplier E', removed: true },
          ]}
          theirs={[
            { text: 'Reply-by 30 Sep' },
            { text: '5 suppliers' },
            { text: 'Supplier F', added: true },
          ]}
          actions={[
            { label: 'Keep Helper’s', primary: true },
            { label: 'Keep mine' },
            { label: 'Merge both' },
          ]}
        />
      </div>
    </main>
  )
}
