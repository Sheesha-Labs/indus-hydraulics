import Image from 'next/image'
import { getStoreSettings } from '../../lib/store-settings'
import AdminPageShell from './AdminPageShell'
import { OPERATIONS_ORIGIN } from '../../lib/operations'

/**
 * The retired admin Operations pages (S21-T05; board 237 "Old bookmark"): enquiries, RFQs, suppliers and accounts
 * moved to Indus Operations at the cutover. Every old URL under those sections shows this one line and the link.
 */
export default async function MovedToOperations() {
  const settings = await getStoreSettings()
  return (
    <AdminPageShell title="Moved to Indus Operations">
      <div className="flex min-h-[60vh] flex-col items-start justify-center gap-5 px-12 py-16">
        {settings.logoUrl ? (
          <Image
            src={settings.logoUrl}
            alt="Indus Hydraulics"
            width={120}
            height={40}
            className="h-10 w-auto"
          />
        ) : null}
        <h1 className="serif m-0 text-[32px] leading-[1.2] text-[var(--color-ih-ink)]">
          <a href={OPERATIONS_ORIGIN} className="hover:underline">
            Enquiries have moved to Indus Operations →
          </a>
        </h1>
        <a
          href={OPERATIONS_ORIGIN}
          className="text-[14px] text-[var(--color-ih-accent)] underline underline-offset-2"
        >
          operations.indushydraulics.com
        </a>
      </div>
    </AdminPageShell>
  )
}
