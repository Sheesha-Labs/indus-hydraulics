import {
  CompanyDraftProvider,
  CompanyFields,
  CompanyPreview,
} from '../../../../components/setup/CompanyForm'
import { getCompanyStep } from '../../../../data/setup'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Settings › Company profile (T7 body; the layout draws the header and sub-nav). The legal name, TRN, address,
 * logo and signatures printed on every quotation, acknowledgement and invoice: Setup 1's form (autosaved,
 * version-checked) with its live letterhead preview, so a change after the first run needs no setup step. The
 * Owner edits; a Helper sees the preview only.
 */
export default async function SettingsCompanyPage() {
  const user = await requireOpsUser().catch(signInFor(`/settings/company`))
  const data = await getCompanyStep()
  const isOwner = user.role === 'owner'
  return (
    <div
      data-built="settings-company"
      className={isOwner ? 'grid grid-cols-[minmax(0,1fr)_420px] gap-6' : 'max-w-[520px]'}
    >
      <CompanyDraftProvider
        profile={data.profile}
        profileVersion={data.profileVersion}
        assets={data.assets}
        assetsVersion={data.assetsVersion}
        fileNames={data.fileNames}
        people={data.people}
        maxUploadMb={data.maxUploadMb}
      >
        {isOwner ? <CompanyFields /> : null}
        <aside>
          <CompanyPreview />
        </aside>
      </CompanyDraftProvider>
    </div>
  )
}
