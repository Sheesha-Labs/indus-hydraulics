/**
 * Maker names on certificates in the client pack (S26-T01; setting documents.client_pack.certificateMakerNames).
 * Indus lists makers by brand, so a manufacturer's own certificate may carry the maker's name ('allow_maker'); a
 * certificate on a supplier's (distributor's) letterhead would tell the client who we buy from and blocks the pack
 * until a maker copy arrives or the Owner overrides with a reason. 'block_all' blocks any third-party letterhead.
 */
export type CertificatePolicySetting = 'allow_maker' | 'block_all'
export type CertificateVerdict = 'ok' | 'blocked_supplier_letterhead' | 'blocked_third_party'

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function certificatePolicy(i: {
  setting: CertificatePolicySetting
  /** The issuer as printed on the certificate. */
  issuerAsWritten: string | null
  /** The brand on the order line (the maker Indus lists). */
  makerBrand: string | null
  /** The company Indus bought from. */
  supplierCompany: string
}): CertificateVerdict {
  const issuer = norm(i.issuerAsWritten ?? '')
  const supplier = norm(i.supplierCompany)
  const maker = norm(i.makerBrand ?? '')
  const isSupplier =
    !!issuer && !!supplier && (issuer.includes(supplier) || supplier.includes(issuer))
  const isMaker = !!issuer && !!maker && (issuer.includes(maker) || maker.includes(issuer))
  if (isSupplier && !isMaker) return 'blocked_supplier_letterhead'
  if (i.setting === 'block_all') return issuer ? 'blocked_third_party' : 'ok'
  return isMaker || !issuer ? 'ok' : 'blocked_third_party'
}
