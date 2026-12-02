import InvalidLinkPage from '../../../components/client-pages/InvalidLinkPage'

/**
 * Board 231 "This link is not valid", reached only by the proxy's rewrite of a client link whose token is malformed
 * or not signed by Ops (S18-T05), so the response is an HTTP 404 before any page work. Opened directly it is a
 * console path and asks for a session.
 */
export default function LinkNotValidPage() {
  return <InvalidLinkPage />
}
