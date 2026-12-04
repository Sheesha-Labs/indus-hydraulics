import { EmptyState } from '@indus/ops-ui/states'
import type { Route } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getExportDownload } from '../../../../../../data/export-download'
import { requireOpsUser } from '../../../../../../lib/access'
import { signInFor } from '../../../../../../lib/page-access'

const TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const size = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

/**
 * An Export everything download (S34-T04): the Owner, signed in, with the emailed link's token. Each part opens
 * through /api/files (session-checked, a one-minute signed redirect). An expired link says so.
 */
export default async function ExportDownloadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  await requireOpsUser(['owner']).catch(signInFor(`/settings/privacy/exports/${id}`))
  const t = (await searchParams).t
  const x = await getExportDownload(id, typeof t === 'string' ? t : '')
  if (x.state === 'not_found') notFound()
  if (x.state === 'expired')
    return (
      <EmptyState
        title="This link has expired"
        text="Start a new export from Data and privacy."
        actions={
          <Link
            href={'/settings/privacy' as Route}
            className="text-io-accent io-focus rounded-io-tag text-[12.5px]"
          >
            Data and privacy
          </Link>
        }
      />
    )
  return (
    <section
      data-built="export-download"
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
    >
      <h2 className="io-eyebrow m-0 font-normal">Export of {TIME.format(new Date(x.createdAt))}</h2>
      <p className="text-io-ink-2 m-0 text-[12.5px]">
        The link works until {TIME.format(new Date(x.expiresAt))}.
      </p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {x.parts.map((p) => (
          <li key={p.fileId} className="flex flex-col gap-0.5 text-[12.5px]">
            <a
              href={`/api/files/${p.fileId}`}
              className="text-io-accent io-focus rounded-io-tag w-fit"
            >
              {p.name}
            </a>
            <span className="text-io-ink-3 text-[11.5px] break-all">
              {size(p.bytes)} · SHA-256 {p.sha256}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
