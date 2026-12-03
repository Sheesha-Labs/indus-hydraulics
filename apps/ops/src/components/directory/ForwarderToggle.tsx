'use client'

import { Toggle } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { forwarderRoleAction } from '../../app/(console)/suppliers/[id]/actions/forwarder'

/** S25-T03: the "Forwarder" role on a company's profile header. */
export default function ForwarderToggle({ companyId, on }: { companyId: string; on: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [value, setValue] = useState(on)
  return (
    <Toggle
      label="Forwarder"
      checked={value}
      disabled={pending}
      onCheckedChange={(next) =>
        start(async () => {
          setValue(next)
          const r = await forwarderRoleAction({ companyId, on: next })
          if (!r.success) setValue(!next)
          router.refresh()
        })
      }
    />
  )
}
