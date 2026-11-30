import { Banner, BannerAction } from '@indus/ops-ui/status'
import type { RfqStates } from '../../data/rfq-states'

/**
 * Board 141 states on the RFQs tab (S14-T04): the sending limit, a mailbox down, a send that failed for one supplier
 * and an RFQ every supplier regretted. Each says what happens next; none resends anything by itself.
 */
export default function RfqStateBanners({ s, enquiryRef }: { s: RfqStates; enquiryRef: string }) {
  if (!s.capHeld && !s.mailboxDown && !s.failed.length && !s.allRegretted.length) return null
  return (
    <div data-part="rfq-states" className="flex flex-col gap-2">
      {s.capHeld ? (
        <Banner
          tone="warn"
          icon="warn"
          title={`${s.capHeld.mailbox} reached ${s.capHeld.cap} sends today.`}
        >
          {s.capHeld.queued} queued: they go at 00:05 Dubai, or at the supplier’s 09:00 if later.
          Nothing is resent from sales@.
        </Banner>
      ) : null}
      {s.mailboxDown ? (
        <Banner
          tone="bad"
          icon="bad"
          title={`Waiting for ${s.mailboxDown.mailbox}.`}
          actions={<BannerAction href="/settings/mailboxes">Reconnect</BannerAction>}
        >
          {s.mailboxDown.queued} send{s.mailboxDown.queued === 1 ? '' : 's'} wait for the mailbox
          and are checked again when it is back.
        </Banner>
      ) : null}
      {s.failed.map((f) => (
        <Banner
          key={f.key}
          tone="bad"
          icon="bad"
          title={`${f.rfqRef} to ${f.supplier} was not sent.`}
          actions={
            <>
              <BannerAction href={`/suppliers/${f.supplierId}`}>Fix contact</BannerAction>
              <BannerAction
                href={`/enquiries/${enquiryRef}/rfqs/${f.rfqRef}?supplier=${f.supplierId}`}
              >
                Resend
              </BannerAction>
            </>
          }
        >
          {f.reason}. The other suppliers are not affected; nothing is retried by itself.
        </Banner>
      ))}
      {s.allRegretted.map((r) => (
        <Banner
          key={r.rfqRef}
          tone="warn"
          icon="warn"
          title={`Every supplier regretted ${r.rfqRef}.`}
          actions={
            <BannerAction href={`/enquiries/${enquiryRef}/suppliers?gap=all`}>
              Find suppliers
            </BannerAction>
          }
        >
          No one is left to quote {r.group.toLowerCase()}.
        </Banner>
      ))}
    </div>
  )
}
