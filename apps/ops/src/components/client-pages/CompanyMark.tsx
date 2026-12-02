/**
 * The company logo on a client page: the Settings › Company logo through a ten-minute scoped file URL, or a neutral
 * wordmark of the same footprint until one is uploaded (the repository never holds the real logo).
 */
export default function CompanyMark({ logoUrl }: { logoUrl: string | null }) {
  if (logoUrl)
    return (
      // eslint-disable-next-line nextjs/no-img-element -- a scoped file URL drawn at a fixed height
      <img src={logoUrl} alt="Indus Hydraulic Power Trading" className="block h-[34px] w-auto" />
    )
  return (
    <span
      role="img"
      aria-label="Indus Hydraulic Power Trading"
      className="text-io-accent flex h-[34px] items-center text-[26px] leading-none font-semibold tracking-[-0.04em]"
    >
      indus
    </span>
  )
}
