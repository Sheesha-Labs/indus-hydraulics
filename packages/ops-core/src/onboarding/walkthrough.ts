/**
 * The walk-through steps (S35-T01, board 224): what the Assistant did with the email the Owner picked, from data.
 * Step 4 is always the Owner's: approve the first RFQ (a dry run: nothing leaves). Pure.
 */
export interface WalkthroughInput {
  senderFirstName: string | null
  client: string | null
  clientMatched: boolean
  enquiryRef: string | null
  lines: number
  fromAttachment: boolean
  groups: ReadonlyArray<{ name: string; suppliers: readonly string[] }>
  rfqApproved: boolean
}

export interface WalkthroughStep {
  n: 1 | 2 | 3 | 4
  title: string
  sub: string
  done: boolean
}

export interface WalkthroughView {
  steps: WalkthroughStep[]
  /** The step being worked on now (1–4); 5 when all are done. */
  current: number
  tooltip: string | null
}

export function walkthroughSteps(i: WalkthroughInput): WalkthroughView {
  const proposed = i.groups.filter((g) => g.suppliers.length)
  const steps: WalkthroughStep[] = [
    {
      n: 1,
      title: `Created the enquiry from ${i.senderFirstName ? `${i.senderFirstName}’s` : 'the'} email`,
      sub: i.client
        ? `${i.client}${i.clientMatched ? ' · client matched' : ' · new client'}`
        : 'Client to confirm',
      done: Boolean(i.enquiryRef),
    },
    {
      n: 2,
      title: `Extracted ${i.lines} line${i.lines === 1 ? '' : 's'}`,
      sub: `From the ${i.fromAttachment ? 'RFQ attachment' : 'email'}, part numbers kept as written`,
      done: i.lines > 0,
    },
    {
      n: 3,
      title: 'Proposed suppliers for each trade group',
      sub: proposed.length
        ? proposed
            .slice(0, 3)
            .map((g) => `${g.suppliers.slice(0, 2).join(' and ')} for ${g.name.toLowerCase()}`)
            .join(', ')
        : 'Waiting for the lines to be grouped',
      done: proposed.length > 0,
    },
    {
      n: 4,
      title: 'Your turn: approve the first RFQ',
      sub: 'It goes to Review; this is a walk-through, so nothing is sent',
      done: i.rfqApproved,
    },
  ]
  const first = steps.find((s) => !s.done)
  return {
    steps,
    current: first ? first.n : 5,
    tooltip:
      first?.n === 4
        ? 'These suppliers come from your history so far. Why? on any group shows the emails it used.'
        : null,
  }
}
