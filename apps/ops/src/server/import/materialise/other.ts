import 'server-only'
import { registerMaterialiser } from '../candidates'

/**
 * Call-backs and Zoho invoices (S20-T05). An old call-back becomes a closed call-back record (history only: no alert,
 * no email). An invoice from Zoho is evidence: accepting it records the decision; the order and the money are Zoho's
 * and arrive with Money (S27), so nothing is created here.
 */
type Callback = {
  name: string
  email: string
  phoneE164: string
  category?: string | null
  description?: string | null
  receivedAt?: string
}

registerMaterialiser('callback', async (tx, c) => {
  const p = c.payload as unknown as Callback
  const at = p.receivedAt ? new Date(p.receivedAt) : new Date()
  const row = await tx.callbackRequest.create({
    data: {
      name: p.name.slice(0, 200),
      email: p.email,
      phoneE164: p.phoneE164,
      phoneCountry: p.phoneE164.startsWith('+971') ? 'AE' : 'ZZ',
      category: p.category ?? null,
      description: p.description ?? null,
      surface: 'imported',
      trigger: 'imported',
      receivedAt: at,
      dueAt: at,
      status: 'closed',
    },
    select: { id: true },
  })
  return [{ recordType: 'callback_request', recordId: row.id }]
})

registerMaterialiser('order', async () => [])
