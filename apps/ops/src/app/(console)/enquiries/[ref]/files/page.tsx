import { notFound } from 'next/navigation'
import EnquiryFiles from '../../../../../components/enquiry/EnquiryFiles'
import { enquiryFiles } from '../../../../../data/enquiry-files'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/** Files tab (T2): every file on the enquiry, the client's, the suppliers' and ours (S11 wiring). */
export default async function EnquiriesRefFilesPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/files`))
  const rows = await enquiryFiles(routeParam(enquiryRef, ref), user)
  if (!rows) notFound()
  return (
    <div data-built="enquiry-files" className="flex flex-col gap-3">
      <EnquiryFiles rows={rows} />
    </div>
  )
}
