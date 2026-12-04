/**
 * S37-T02 · local synthetic volume: about two years of Indus scale, neutral names only, for the list-screen query
 * review and the Stage A load run. Never a hosted database: refuses any non-local DATABASE_URL (no override).
 *
 *   DATABASE_URL=postgresql://postgres:postgres@localhost:54329/ops_volume bun src/seed-volume.ts
 *
 * Idempotent: each stage counts its own rows (refs ENQ-2090-n, IH-RFQ-2090-Pn, SO-2090-n, A-VOL-n and the
 * "Volume" companies and mailboxes) and only adds what is missing. Batches of 500 rows, one transaction each, so a
 * stopped run resumes where it stopped.
 */
import { PrismaClient } from '#ops-client'
import { databaseHost, LOCAL_HOSTS } from './seed-guard'

export const VOLUME = {
  clients: 400,
  suppliers: 800,
  enquiries: 6_000,
  linesPerEnquiry: 10,
  recipients: 25_000,
  quotes: 12_000,
  quotations: 4_000,
  orders: 900,
  threads: 20_000,
  messagesPerThread: 4,
  activity: 150_000,
  actions: 60_000,
  aiCalls: 30_000,
} as const

const BATCH = 500

/** Why a URL may not take the volume seed, or null when it may (a local host, no `host=` override). */
export function volumeSeedRefusal(url: string | undefined): string | null {
  if (!url) return 'DATABASE_URL is not set'
  if (/[?&]host=/i.test(url)) return 'host= query parameters are refused'
  const host = databaseHost(url)
  if (!host) return 'DATABASE_URL does not parse'
  if (!LOCAL_HOSTS.includes(host))
    return `the volume seed runs on a local database only (got ${host})`
  return null
}

const ARR = (sql: string) => `(array(${sql}))`
const CLIENTS = ARR(`SELECT id FROM ops.company WHERE name LIKE 'Volume Client %' ORDER BY name`)
const SUPPLIERS = ARR(
  `SELECT id FROM ops.company WHERE name LIKE 'Volume Supplier %' ORDER BY name`
)
const AGO = `now() - (random() * interval '730 days')`

type Stage = {
  name: string
  target: number
  count: string
  /** One batch: rows (from, to] of the stage, 1-based. */
  insert: string
}

const STAGES: Stage[] = [
  {
    name: 'clients',
    target: VOLUME.clients,
    count: `SELECT count(*)::int AS n FROM ops.company WHERE name LIKE 'Volume Client %'`,
    insert: `INSERT INTO ops.company (name, "isClient", "updatedAt")
      SELECT 'Volume Client ' || lpad(g::text, 5, '0') || ' LLC', true, now() FROM generate_series($1::int + 1, $2::int) g`,
  },
  {
    name: 'suppliers',
    target: VOLUME.suppliers,
    count: `SELECT count(*)::int AS n FROM ops.company WHERE name LIKE 'Volume Supplier %'`,
    insert: `INSERT INTO ops.company (name, "isSupplier", "updatedAt")
      SELECT 'Volume Supplier ' || lpad(g::text, 5, '0') || ' Co', true, now() FROM generate_series($1::int + 1, $2::int) g`,
  },
  {
    name: 'mailboxes',
    target: 2,
    count: `SELECT count(*)::int AS n FROM ops.mailbox WHERE address LIKE 'vol-%@example.test'`,
    insert: `INSERT INTO ops.mailbox (address, "displayName", role, "updatedAt")
      SELECT a, d, r::ops."MailboxRole", now()
      FROM (VALUES ('vol-sales@example.test', 'Volume sales', 'client', 1),
                   ('vol-purchase@example.test', 'Volume purchase', 'supplier', 2)) v(a, d, r, g)
      WHERE g > $1::int AND g <= $2::int ON CONFLICT DO NOTHING`,
  },
  {
    name: 'enquiries',
    target: VOLUME.enquiries,
    count: `SELECT count(*)::int AS n FROM ops.enquiry WHERE ref LIKE 'ENQ-2090-%'`,
    insert: `INSERT INTO ops.enquiry (ref, title, "clientId", "receivedVia", "receivedAt", "updatedAt", "createdAt")
      SELECT 'ENQ-2090-' || lpad((g)::text, 5, '0'), 'Volume enquiry ' || g || ' · valves and fittings',
        ${CLIENTS}[1 + (g % ${VOLUME.clients})], 'email', t, t, t
      FROM generate_series($1::int + 1, $2::int) g, LATERAL (SELECT ${AGO} AS t) x
      ON CONFLICT DO NOTHING`,
  },
  {
    name: 'enquiry lines',
    target: VOLUME.enquiries,
    count: `SELECT count(DISTINCT "enquiryId")::int AS n FROM ops.enquiry_line l JOIN ops.enquiry e ON e.id = l."enquiryId" WHERE e.ref LIKE 'ENQ-2090-%'`,
    insert: `INSERT INTO ops.enquiry_line ("enquiryId", no, description, qty, "updatedAt")
      SELECT e.id, n, 'Line ' || n || ' · ball valve DN' || (15 + n * 5), (1 + (n % 7))::numeric, now()
      FROM generate_series($1::int + 1, $2::int) g
      JOIN ops.enquiry e ON e.ref = 'ENQ-2090-' || lpad((g)::text, 5, '0')
      CROSS JOIN generate_series(1, ${VOLUME.linesPerEnquiry}) n
      WHERE NOT EXISTS (SELECT 1 FROM ops.enquiry_line x WHERE x."enquiryId" = e.id)`,
  },
  {
    name: 'supplier RFQs',
    target: VOLUME.enquiries,
    count: `SELECT count(*)::int AS n FROM ops.supplier_rfq WHERE ref LIKE 'IH-RFQ-2090-P%'`,
    insert: `INSERT INTO ops.supplier_rfq (ref, "enquiryId", status, "updatedAt", "createdAt")
      SELECT 'IH-RFQ-2090-P' || lpad((g)::text, 5, '0'), e.id, 'sent', e."receivedAt", e."receivedAt"
      FROM generate_series($1::int + 1, $2::int) g JOIN ops.enquiry e ON e.ref = 'ENQ-2090-' || lpad((g)::text, 5, '0')
      ON CONFLICT DO NOTHING`,
  },
  {
    name: 'RFQ recipients',
    target: VOLUME.recipients,
    count: `SELECT count(*)::int AS n FROM ops.supplier_rfq_recipient r JOIN ops.supplier_rfq q ON q.id = r."rfqId" WHERE q.ref LIKE 'IH-RFQ-2090-P%'`,
    insert: `INSERT INTO ops.supplier_rfq_recipient ("rfqId", "supplierId", status, "sentAt", "updatedAt", "createdAt")
      SELECT q.id, ${SUPPLIERS}[1 + ((((g - 1) % ${VOLUME.enquiries}) * 7 + ((g - 1) / ${VOLUME.enquiries}) * 101) % ${VOLUME.suppliers})],
        (ARRAY['sent','quoted','quoted','no_reply','regretted'])[1 + g % 5]::ops."RecipientStatus",
        q."createdAt", q."createdAt", q."createdAt"
      FROM generate_series($1::int + 1, $2::int) g
      JOIN ops.supplier_rfq q ON q.ref = 'IH-RFQ-2090-P' || lpad(((1 + (g - 1) % ${VOLUME.enquiries}))::text, 5, '0')
      ON CONFLICT DO NOTHING`,
  },
  {
    name: 'supplier quotes',
    target: VOLUME.quotes,
    count: `SELECT count(*)::int AS n FROM ops.supplier_quote s JOIN ops.enquiry e ON e.id = s."enquiryId" WHERE e.ref LIKE 'ENQ-2090-%'`,
    insert: `INSERT INTO ops.supplier_quote ("enquiryId", "supplierId", currency, "totalAmount", "receivedAt", "updatedAt", "createdAt")
      SELECT e.id, ${SUPPLIERS}[1 + ((g * 11) % ${VOLUME.suppliers})], 'USD', (100 + g % 9000)::numeric,
        e."receivedAt" + interval '3 days', now(), e."receivedAt"
      FROM generate_series($1::int + 1, $2::int) g
      JOIN ops.enquiry e ON e.ref = 'ENQ-2090-' || lpad(((1 + (g - 1) % ${VOLUME.enquiries}))::text, 5, '0')`,
  },
  {
    name: 'quotations',
    target: VOLUME.quotations,
    count: `SELECT count(*)::int AS n FROM ops.quotation q JOIN ops.enquiry e ON e.id = q."enquiryId" WHERE e.ref LIKE 'ENQ-2090-%'`,
    insert: `INSERT INTO ops.quotation ("enquiryId", "clientId", status, currency, "vatTreatment", total, "quotationDate", "sentAt", "updatedAt", "createdAt")
      SELECT e.id, e."clientId",
        (ARRAY['sent','sent','won','lost','evaluating','draft','superseded'])[1 + g % 7]::ops."QuotationStatus",
        'AED', 'local_standard', (1000 + g % 90000)::numeric, (e."receivedAt" + interval '5 days')::date,
        e."receivedAt" + interval '5 days', now(), e."receivedAt" + interval '5 days'
      FROM generate_series($1::int + 1, $2::int) g JOIN ops.enquiry e ON e.ref = 'ENQ-2090-' || lpad((g)::text, 5, '0')`,
  },
  {
    name: 'orders',
    target: VOLUME.orders,
    count: `SELECT count(*)::int AS n FROM ops."order" WHERE ref LIKE 'SO-2090-%'`,
    insert: `INSERT INTO ops."order" (ref, "enquiryId", "clientId", "clientPoNumber", currency, "orderValue", total, "updatedAt", "createdAt")
      SELECT 'SO-2090-' || g, e.id, e."clientId", 'PO-VOL-' || g, 'AED', (5000 + g)::numeric, (5250 + g)::numeric,
        now(), e."receivedAt" + interval '20 days'
      FROM generate_series($1::int + 1, $2::int) g JOIN ops.enquiry e ON e.ref = 'ENQ-2090-' || lpad(((g * 4))::text, 5, '0')
      ON CONFLICT DO NOTHING`,
  },
  {
    name: 'mail threads',
    target: VOLUME.threads,
    count: `SELECT count(*)::int AS n FROM ops.mail_thread WHERE "gmailThreadId" LIKE 'vol-t-%'`,
    insert: `INSERT INTO ops.mail_thread ("mailboxId", "gmailThreadId", subject, "lastMessageAt", "enquiryId")
      SELECT m.id, 'vol-t-' || g, 'Volume thread ' || g, ${AGO},
        CASE WHEN g % 3 = 0 THEN (SELECT id FROM ops.enquiry WHERE ref = 'ENQ-2090-' || lpad(((1 + g % ${VOLUME.enquiries}))::text, 5, '0')) END
      FROM generate_series($1::int + 1, $2::int) g
      JOIN ops.mailbox m ON m.address = CASE WHEN g % 2 = 0 THEN 'vol-sales@example.test' ELSE 'vol-purchase@example.test' END
      ON CONFLICT DO NOTHING`,
  },
  {
    name: 'mail messages',
    target: VOLUME.threads,
    count: `SELECT count(DISTINCT "threadId")::int AS n FROM ops.mail_message WHERE "gmailMessageId" LIKE 'vol-m-%'`,
    insert: `INSERT INTO ops.mail_message ("mailboxId", "threadId", "gmailMessageId", direction, "fromAddress", subject, snippet, "sentAt", "receivedAt")
      SELECT t."mailboxId", t.id, 'vol-m-' || g || '-' || k,
        (CASE WHEN k % 2 = 1 THEN 'inbound' ELSE 'outbound' END)::ops."MailDirection",
        'person' || (g % 500) || '@example.test', t.subject, 'Message ' || k || ' of a volume thread',
        t."lastMessageAt" - ((${VOLUME.messagesPerThread} - k) * interval '1 day'),
        t."lastMessageAt" - ((${VOLUME.messagesPerThread} - k) * interval '1 day')
      FROM generate_series($1::int + 1, $2::int) g
      JOIN ops.mail_thread t ON t."gmailThreadId" = 'vol-t-' || g
      CROSS JOIN generate_series(1, ${VOLUME.messagesPerThread}) k
      WHERE NOT EXISTS (SELECT 1 FROM ops.mail_message x WHERE x."threadId" = t.id)`,
  },
  {
    name: 'activity events',
    target: VOLUME.activity,
    count: `SELECT count(*)::int AS n FROM ops.activity_event WHERE note = 'volume'`,
    insert: `INSERT INTO ops.activity_event (at, "actorKind", "enquiryId", "subjectType", "subjectId", kind, note)
      SELECT e."receivedAt" + (g % 30) * interval '1 hour', 'system', e.id, 'enquiry', e.id, 'status', 'volume'
      FROM generate_series($1::int + 1, $2::int) g
      JOIN ops.enquiry e ON e.ref = 'ENQ-2090-' || lpad(((1 + (g - 1) % ${VOLUME.enquiries}))::text, 5, '0')`,
  },
  {
    name: 'assistant actions',
    target: VOLUME.actions,
    count: `SELECT count(*)::int AS n FROM ops.assistant_action WHERE ref LIKE 'A-VOL-%'`,
    insert: `INSERT INTO ops.assistant_action (ref, "actionKey", "levelAtTime", "enquiryId", headline, reasons, state, "createdAt", "updatedAt")
      SELECT 'A-VOL-' || g, k.keys[1 + g % array_length(k.keys, 1)], 'draft_and_ask', e.id, 'Volume proposal ' || g, '[]'::jsonb,
        (ARRAY['done','done','done','rejected','approved','proposed'])[1 + g % 6]::ops."ActionState",
        e."receivedAt" + (g % 48) * interval '1 hour', now()
      FROM generate_series($1::int + 1, $2::int) g
      JOIN ops.enquiry e ON e.ref = 'ENQ-2090-' || lpad(((1 + (g - 1) % ${VOLUME.enquiries}))::text, 5, '0')
      CROSS JOIN (SELECT array(SELECT key FROM ops.autopilot_action_def ORDER BY key) AS keys) k
      ON CONFLICT DO NOTHING`,
  },
  {
    name: 'AI calls',
    target: VOLUME.aiCalls,
    count: `SELECT count(*)::int AS n FROM ops.ai_call WHERE "promptVersion" = 'volume@1'`,
    insert: `INSERT INTO ops.ai_call ("enquiryId", purpose, model, "inputTokens", "outputTokens", "costUsd", at, ok, "promptVersion")
      SELECT e.id, (ARRAY['classify','extract','draft','summarise'])[1 + g % 4]::ops."AiPurpose",
        (ARRAY['claude-haiku-5-5','claude-sonnet-5-5'])[1 + g % 2], 2000 + g % 3000, 300 + g % 700,
        (0.001 + (g % 50) / 1000.0)::numeric, e."receivedAt" + (g % 72) * interval '1 hour', true, 'volume@1'
      FROM generate_series($1::int + 1, $2::int) g
      JOIN ops.enquiry e ON e.ref = 'ENQ-2090-' || lpad(((1 + (g - 1) % ${VOLUME.enquiries}))::text, 5, '0')`,
  },
]

export async function seedVolume(db: PrismaClient, log: (s: string) => void = console.log) {
  for (const s of STAGES) {
    const [row] = await db.$queryRawUnsafe<Array<{ n: number }>>(s.count)
    const n = row?.n ?? 0
    if (n >= s.target) {
      log(`${s.name}: ${n} (complete)`)
      continue
    }
    const started = Date.now()
    for (let from = n; from < s.target; from += BATCH) {
      const to = Math.min(from + BATCH, s.target)
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(s.insert, from, to)
      })
    }
    log(`${s.name}: ${n} → ${s.target} in ${Math.round((Date.now() - started) / 1000)} s`)
  }
  await db.$executeRawUnsafe('ANALYZE')
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL
  const refusal = volumeSeedRefusal(url)
  if (refusal) {
    console.error(`Refusing the volume seed: ${refusal}`)
    process.exit(2)
  }
  const db = new PrismaClient({ datasourceUrl: url! })
  await seedVolume(db)
  await db.$disconnect()
}
