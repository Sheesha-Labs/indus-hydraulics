import CompanyMark from './CompanyMark'

export interface ClientBrandBarProps {
  logoUrl: string | null
  email: string | null
  phone: string | null
  /** Board 230: the order documents put Download PDF in the bar instead of the contact line. */
  action?: React.ReactNode
}

/** T12 brand bar (boards 228–231): the company logo, then the sales mailbox and phone, or one action. */
export default function ClientBrandBar({ logoUrl, email, phone, action }: ClientBrandBarProps) {
  return (
    <>
      <CompanyMark logoUrl={logoUrl} />
      {action ?? (
        <span className="text-io-ink-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          {email ? (
            <a className="io-focus hover:text-io-ink rounded-io-tag" href={`mailto:${email}`}>
              {email}
            </a>
          ) : null}
          {phone ? (
            <a
              className="io-focus hover:text-io-ink rounded-io-tag"
              href={`tel:${phone.replace(/\s+/g, '')}`}
            >
              {phone}
            </a>
          ) : null}
        </span>
      )}
    </>
  )
}
