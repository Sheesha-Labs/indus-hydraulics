import 'server-only'
import { opsDb } from '@indus/ops-db'
import { writeTracked } from '../assistant/write-tracked'

/** Board 126 (S13-T06): a person confirms the type the Assistant guessed for a supplier found by research. */
export async function confirmSupplierType(supplierId: string, userId: string): Promise<void> {
  await opsDb.$transaction((tx) =>
    writeTracked(
      tx,
      {
        actor: { kind: 'user', id: userId },
        subjectType: 'company',
        subjectId: supplierId,
        changes: [{ field: 'typeConfirmedById', before: null, after: userId, kind: 'supplier' }],
      },
      (t) =>
        t.supplierProfile.updateMany({
          where: { companyId: supplierId, typeConfirmedById: null },
          data: { typeConfirmedById: userId },
        })
    )
  )
}
