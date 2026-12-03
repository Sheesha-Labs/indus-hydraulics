import { LogoPlaceholder } from '@indus/ops-ui/shell'

/**
 * Board 237 · Old bookmark (S21-T01): a static picture of what the website admin's retired pages show once the
 * storefront cleanup ships, so the Owner sees the words before anyone meets them.
 */
export default function OldBookmarkPreview() {
  return (
    <section
      aria-label="Old bookmark preview"
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
    >
      <h2 className="io-eyebrow m-0">Old bookmark · website admin</h2>
      <div className="border-io-line rounded-io-ctl overflow-hidden border">
        <p className="bg-io-fill text-io-ink-2 m-0 px-3.5 py-2 text-[12px]">
          indushydraulics.com/admin/enquiries
        </p>
        <div className="flex flex-col gap-3 px-6 py-6">
          <LogoPlaceholder />
          <p className="io-display m-0 text-[24px] leading-[1.2]">
            Enquiries have moved to Indus Operations <span aria-hidden="true">→</span>
          </p>
          <p className="text-io-accent m-0 text-[13px]">operations.indushydraulics.com</p>
        </div>
      </div>
    </section>
  )
}
