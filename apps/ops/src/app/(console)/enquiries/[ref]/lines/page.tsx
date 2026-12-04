import type { Route } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cn } from '@indus/ops-ui/lib/cn'
import { Chip } from '@indus/ops-ui/status'
import NoSourcePanel from '../../../../../components/lines/NoSourcePanel'
import PartNumber from '../../../../../components/parts/PartNumber'
import ChangeLinesForm from '../../../../../components/lines/ChangeLinesForm'
import { getChangeLinesForm, getLines } from '../../../../../data/lines'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'
import ListEmpty from '../../../../../components/states/ListEmpty'

/**
 * The Lines tab (T2; S16-T05 builds boards 164 and 169 as far as Compare needs): each line with its group and a
 * status chip, the summary of lines with a source or a decision, and beside it the way out for a line with no
 * source (?line=<no> picks one; the first such line by default). ?edit=1 is "Change lines" (S14-T03): quantities,
 * spec notes, dropped and added lines, which reach the affected suppliers as RFQ updates (board 139).
 */
const ROW =
  'border-io-line-2 grid grid-cols-[40px_minmax(0,1fr)_60px_140px_170px] items-center gap-2.5 border-b px-3.5 py-2.5 text-[12.5px]'

export default async function EnquiriesRefLinesPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<{ line?: string; edit?: string }>
}) {
  const { ref } = await params
  const sp = await searchParams
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/lines`))
  routeParam(enquiryRef, ref)
  if (sp.edit === '1') {
    const f = await getChangeLinesForm(ref)
    if (!f) notFound()
    return <ChangeLinesForm f={f} enquiryRef={ref} />
  }
  const selected = sp.line && /^\d{1,4}$/.test(sp.line) ? Number(sp.line) : null
  const v = await getLines(ref, selected)
  if (!v) notFound()
  if (!v.rows.length)
    return (
      <div data-built="lines">
        <ListEmpty k="enquiry_lines" vars={{ ref }} />
      </div>
    )
  return (
    <div
      data-built="lines"
      className={cn(
        'grid items-start gap-5',
        v.panel ? 'grid-cols-[minmax(0,1fr)_440px]' : 'grid-cols-1'
      )}
    >
      <div className="flex flex-col gap-2">
        <span className="flex justify-end gap-4 text-[12.5px]">
          <Link
            href={`/enquiries/${ref}/lines?edit=1` as Route}
            className="text-io-accent io-focus"
          >
            Change lines
          </Link>
          <Link href={`/parts/catalogue-match/${ref}` as Route} className="text-io-accent io-focus">
            Match to catalogue →
          </Link>
        </span>
        <div className="bg-io-card border-io-line rounded-io-card overflow-hidden border">
          <div role="table" aria-label="Lines">
            <div
              role="row"
              className={`${ROW} bg-io-paper text-io-ink-3 text-[10.5px] font-medium tracking-[0.1em] uppercase`}
            >
              <span role="columnheader">#</span>
              <span role="columnheader">Line</span>
              <span role="columnheader">Qty</span>
              <span role="columnheader">Group</span>
              <span role="columnheader">Status</span>
            </div>
            {v.rows.map((r) => (
              <div
                key={r.id}
                role="row"
                data-line={r.no}
                className={cn(ROW, v.panel?.lineId === r.id && 'bg-io-accent-faint')}
              >
                <span role="cell" className="text-io-ink-3">
                  {r.no}
                </span>
                <span role="cell" className="text-io-ink truncate">
                  {r.part ? (
                    <span className="mr-2">
                      <PartNumber partId={r.part.id} partNo={r.part.partNo} />
                    </span>
                  ) : null}
                  {r.noSource ? (
                    <Link
                      href={`/enquiries/${ref}/lines?line=${r.no}` as Route}
                      scroll={false}
                      className="io-focus hover:text-io-accent"
                    >
                      {r.description}
                    </Link>
                  ) : (
                    r.description
                  )}
                </span>
                <span role="cell" className="text-io-ink">
                  {r.qty}
                </span>
                <span role="cell" className="text-io-ink-2 truncate">
                  {r.group}
                </span>
                <span role="cell">
                  <Chip tone={r.chip.tone} label={r.chip.label} />
                </span>
              </div>
            ))}
          </div>
          <p className="text-io-ink-3 m-0 px-3.5 py-3 text-[12px]">{v.summary}</p>
        </div>
      </div>
      {v.panel ? (
        <NoSourcePanel enquiryRef={ref} p={v.panel} isOwner={user.role === 'owner'} />
      ) : null}
    </div>
  )
}
