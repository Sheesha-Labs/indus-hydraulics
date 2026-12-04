/**
 * The `@drawer` slot when no drawer route matches (05 §6.3). It MUST return null: on a hard navigation (reload,
 * new tab) Next renders a slot's default.tsx for the URL, and without one the whole page 404s. On a soft
 * navigation an unmatched slot keeps whatever it showed last; WhyDrawer renders nothing off /why/<id> (S37-T03).
 * Never add a catch-all page to this slot: under Next.js 16.5's strict route matching it claims every URL and the
 * pages of the other route groups (sign-in, client pages) 404.
 */
export default function DrawerDefault() {
  return null
}
