import type { ReactNode } from 'react'

/**
 * Reports (boards 53–55, T1). Each report draws its own page header (crumb "Reports", its title, its scope switch
 * and Export), so the layout only passes the page through. Not an authorization boundary: every report page calls
 * requireOpsUser() itself.
 */
export default function ReportsLayout({ children }: { children: ReactNode }) {
  return children
}
