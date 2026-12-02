'use client'

import { ProposalCard, WhyDate, type LaterUntil } from '@indus/ops-ui/assistant'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useMemo, type ReactNode } from 'react'
import {
  approveProposalAction,
  laterProposalAction,
  rejectProposalAction,
} from '../../actions/proposal/decide'
import { useServerUndo } from '../undo/UndoToast'
import type { ReviewCard } from '../../data/review'
import EmailEditor from './EmailEditor'
import SendPlan from '../sourcing/SendPlan'
import FollowUpRecipients from '../sourcing/FollowUpRecipients'
import RelayTable from './variants/RelayTable'
import ClientPortalAside from './variants/ClientPortalAside'
import QuoteCaptureAside from './variants/QuoteCaptureAside'
import StaleBanner from './StaleBanner'

/**
 * One Review card, expanded (board 103): the kit ProposalCard with the four verbs bound to the action id and
 * version. Approve is optimistic with the server's undo countdown; Undo returns the card; Edit opens the inline
 * editor (?edit=1). The kit card owns its keys while focused: ⌘↵ approves (never a locked one), E, R, L.
 */
function laterValue(until: LaterUntil): string {
  return until instanceof Date ? until.toISOString() : until
}

export default function ReviewCardClient({
  card,
  editHref,
  closeEditHref,
  editing,
  aside,
  conflictHref,
  locked = false,
}: {
  card: ReviewCard
  editHref: string
  closeEditHref: string
  editing: boolean
  aside?: ReactNode
  /** Board 110: where a refused approve goes (?seen=<version>), so the page can show what changed. */
  conflictHref?: string
  /** Board 110: someone changed the card under this person; Approve stays off until they choose. */
  locked?: boolean
}) {
  const router = useRouter()
  const refreshAfter = useMemo(
    () =>
      async <T extends { success: boolean }>(p: Promise<T>): Promise<T> => {
        const r = await p
        // On success the card leaves; on 'stale' or 'changed' the server has the new state to show (board 110).
        router.refresh()
        return r
      },
    [router]
  )
  const id = card.id
  const serverUndo = useServerUndo()
  const v = card.version
  const blocked = !!card.stale || !!card.invalid

  if (card.stale) return <StaleBanner card={card} />

  // S14: a follow-up to suppliers shows one email as it goes (the others differ only in the salutation).
  const sample = !card.email && card.messages?.sample ? card.messages.sample : null
  const preview = sample
    ? {
        title:
          card.messages!.rows.length > 1
            ? `Preview · 1 of ${card.messages!.rows.length} emails`
            : 'Preview · email',
        lines: [
          {
            key: 'to',
            text: `From ${sample.from} · To ${sample.to}${sample.cc ? ` · Cc ${sample.cc}` : ''}`,
            kind: 'muted' as const,
          },
          { key: 'subject', text: sample.subject, kind: 'bold' as const },
          { key: 'body', text: sample.body },
        ],
      }
    : card.email
      ? {
          title: `Preview · email`,
          lines: [
            {
              key: 'to',
              text: `To ${card.email.to.join(', ')}${card.email.cc.length ? ` · Cc ${card.email.cc.join(', ')}` : ''}`,
              kind: 'muted' as const,
            },
            { key: 'subject', text: card.email.subject, kind: 'bold' as const },
            { key: 'body', text: card.email.body },
          ],
        }
      : undefined

  if (editing && card.email) {
    return <EmailEditor card={card} email={card.email} cancelHref={closeEditHref} />
  }

  return (
    <ProposalCard
      id={card.ref}
      type={card.type}
      level={card.level}
      createdAt={new Date(card.createdAt)}
      headline={card.headline}
      why={card.why.map((w) => ({
        text: w.text,
        evidence: { label: 'Why?', evidenceId: w.evidenceId },
      }))}
      {...(preview ? { preview } : {})}
      checks={card.checks}
      {...(card.confidence ? { confidence: card.confidence } : {})}
      {...(card.onApproveText ? { onApproveText: { text: card.onApproveText } } : {})}
      {...(card.askedBecause.length ? { askedBecause: card.askedBecause } : {})}
      {...(card.email?.reasonChips
        ? {
            reasonChips: {
              label: card.email.reasonChips.label,
              options: card.email.reasonChips.options,
              ...(card.email.reasonChips.value ? { value: card.email.reasonChips.value } : {}),
            },
          }
        : {})}
      {...(card.email?.toggle
        ? {
            toggle: {
              name: card.email.toggle.name,
              label: card.email.toggle.label,
              defaultOn: card.email.toggle.defaultOn,
            },
          }
        : {})}
      {...(card.options && card.options.length > 1
        ? {
            options: {
              legend: 'Choose',
              items: card.options.map((o, i) => ({ ...o, suggested: i === 0 })),
            },
          }
        : {})}
      {...(aside
        ? { aside }
        : card.portal
          ? { aside: <ClientPortalAside portal={card.portal} /> }
          : card.quoteCapture
            ? { aside: <QuoteCaptureAside capture={card.quoteCapture} /> }
            : card.email?.relay && card.email.relay.rows.length
              ? { aside: <RelayTable relay={card.email.relay} /> }
              : card.rfqPlan
                ? { aside: <SendPlan plan={card.rfqPlan} /> }
                : card.messages &&
                    card.messages.rows.length &&
                    ['chase', 'share'].includes(card.messages.variant)
                  ? { aside: <FollowUpRecipients messages={card.messages} /> }
                  : card.email?.whyDate
                    ? {
                        aside: (
                          <WhyDate
                            title={card.email.whyDate.title}
                            steps={card.email.whyDate.steps}
                          />
                        ),
                      }
                    : {})}
      {...(card.edited
        ? { note: `Edited by ${card.edited.by ?? 'you'} · ${card.edited.fields.join(', ')}` }
        : {})}
      state={card.state}
      raised
      batchable={card.batchable}
      readOnly={card.readOnly || blocked}
      approveDisabled={locked || (card.quoteCapture?.exceptions ?? 0) > 0}
      actions={{
        approve: async (i) => {
          const r = await approveProposalAction({
            actionId: id,
            version: v,
            ...(i.optionValue ? { optionValue: i.optionValue } : {}),
            ...(i.chip ? { chip: i.chip } : {}),
            ...(card.email?.toggle && i.toggle !== undefined ? { toggle: i.toggle } : {}),
          })
          // Refused (changed, stale, …): reload on the version this person had open; the page shows why.
          if (!r.success && conflictHref) router.replace(conflictHref as Route)
          else router.refresh()
          return r
        },
        ...(card.email && card.editable.length ? { edit: { href: editHref } } : {}),
        reject: async (i) => {
          const r = await refreshAfter(
            rejectProposalAction({
              actionId: id,
              version: v,
              reason: i.reason,
              ...(i.chip ? { chip: i.chip } : {}),
              redraft: i.redraft ?? false,
            })
          )
          return r.success ? { success: true, data: undefined } : r
        },
        later: async (i) => {
          const r = await refreshAfter(
            laterProposalAction({ actionId: id, version: v, until: laterValue(i.until) as never })
          )
          return r.success ? { success: true, data: undefined } : r
        },
        undo: () => serverUndo.undo(id, 'send', true),
      }}
    />
  )
}
