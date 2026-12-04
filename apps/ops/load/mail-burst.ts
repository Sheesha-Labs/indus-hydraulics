/**
 * S37-T02 · a burst of short internal test emails, "[ops load test] <n>", from the drill mailbox to one Indus mailbox,
 * sent with that mailbox's LOCAL OAuth token through the Gmail client allow-list (not the console's send queue: it
 * is a test sender, not Indus mail). Refuses any recipient other than the two Indus mailboxes, and any sender that
 * is not a connected mailbox in this database.
 *
 *   bun --conditions=react-server load/mail-burst.ts --from <drill mailbox> --to <sales or purchase> --count 30
 */
import { opsDb } from '@indus/ops-db'
import { gmailFor } from '../src/server/gmail/mailbox-client'
import { arg } from './args'
import { burstRefusal } from './burst-guard'

const from = arg('from').toLowerCase()
const to = arg('to').toLowerCase()
const count = Number(arg('count', '30'))
const indus = (
  await opsDb.mailbox.findMany({
    where: { role: { in: ['client', 'supplier'] } },
    select: { address: true },
  })
).map((m) => m.address.toLowerCase())
const refusal = burstRefusal({ to, count, indusMailboxes: indus })
if (refusal) {
  console.error(`Refusing the burst: ${refusal}`)
  process.exit(2)
}
const sender = await opsDb.mailbox.findFirst({
  where: { address: from, status: { in: ['live', 'behind', 'backfilling', 'backfill_paused'] } },
  select: { id: true },
})
if (!sender) {
  console.error('Refusing the burst: the sender is not a connected mailbox here')
  process.exit(2)
}
const gmail = gmailFor(sender.id, 'send')
for (let n = 1; n <= count; n++) {
  const raw = Buffer.from(
    [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: [ops load test] ${n}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      `Load test message ${n}. No action needed.`,
    ].join('\r\n')
  ).toString('base64url')
  await gmail.messages.send({ userId: 'me', requestBody: { raw } })
  console.log(`sent ${n}/${count}`)
  await new Promise((r) => setTimeout(r, 1000))
}
await opsDb.$disconnect()
