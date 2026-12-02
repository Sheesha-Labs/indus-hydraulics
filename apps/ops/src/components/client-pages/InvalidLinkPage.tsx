import { clientContact, type ClientContact } from '../../data/client-pages'
import LinkStatePage from './LinkStatePage'

/**
 * Board 231 "This link is not valid" (HTTP 404 through the segment's not-found): a bad signature, an unknown link,
 * a token opened under another prefix. Only the contact line; nothing about why.
 */
export default async function InvalidLinkPage() {
  let contact: ClientContact = { name: null, email: null, phone: null, logoUrl: null }
  try {
    contact = await clientContact()
  } catch {
    // The page still says what it must without the contact line.
  }
  return <LinkStatePage kind="invalid" contact={contact} />
}
