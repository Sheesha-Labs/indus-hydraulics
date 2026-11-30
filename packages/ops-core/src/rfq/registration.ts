/**
 * A supplier asking Indus to register on a portal or sign an NDA before quoting (S14-T04, board 141): a person
 * registers or declines; the Assistant never signs up, signs or accepts terms. Pure phrase detection on the
 * supplier's own words (quoted history removed by the caller).
 */
export type RegistrationRequest = 'portal' | 'nda'

const PORTAL = [
  /\bregister\b[^.\n]{0,60}\b(portal|vendor|supplier|platform|system)\b/i,
  /\b(supplier|vendor)\s+(portal|registration|onboarding)\b/i,
  /\b(portal|platform)\b[^.\n]{0,40}\b(register|registration|sign\s*up|log\s*in)\b/i,
  /\bsubmit\b[^.\n]{0,30}\b(through|via|on)\b[^.\n]{0,20}\bportal\b/i,
]
const NDA = [
  /\bnon[-\s]?disclosure\b/i,
  /\bNDA\b/,
  /\bconfidentiality agreement\b/i,
  /\bsign\b[^.\n]{0,40}\b(agreement|undertaking)\b[^.\n]{0,40}\bbefore\b/i,
]

export function registrationRequest(text: string): RegistrationRequest | null {
  if (NDA.some((r) => r.test(text))) return 'nda'
  if (PORTAL.some((r) => r.test(text))) return 'portal'
  return null
}
