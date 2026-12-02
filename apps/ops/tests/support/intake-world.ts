import { randomUUID } from 'node:crypto'
import { opsDb, PrismaClient, Prisma } from '@indus/ops-db'
import { processIntakeEvent } from '../../src/server/intake/process'

/**
 * S19 · the website intake world (boards 233, 238) on the local database. Outbox rows are written as postgres
 * into public.ops_intake_event, exactly as the storefront's transaction would, then processed by the same server
 * code the Inngest functions call. Neutral names only.
 *
 *   rfq     a website RFQ from a new client: an enquiry received via website_rfq, with four lines written as #5
 *           would after the message is read (the local stub runs no capture), and the acknowledgement decided by
 *           ack_website through the runner (the spec runs it: `ackRequest`)
 *   spam    one SEO pitch, closed as spam
 */
export interface IntakeWorldIn {
  tag: string
  route?: 'admin' | 'both' | 'ops'
}

export interface IntakeWorldOut {
  submissionId: string
  enquiryId: string
  enquiryRef: string
  spamId: string
  ackRequest: Record<string, unknown>
}

const SUPER =
  process.env.OPS_LOCAL_SUPER_URL ?? 'postgresql://postgres:postgres@localhost:54329/ops_s04'

const LINES = [
  { description: 'Hydraulic hose 1/2" 2SN, R2AT', sku: 'IH-HO-2SN-08', qty: 50, uom: 'M' },
  { description: 'JIC 37° female swivel, 1/2"', sku: 'IH-FT-JIC-08F', qty: 40, uom: 'EA' },
  { description: 'Gear pump, group 2, 16 cc/rev', sku: 'IH-PU-G2-16', qty: 2, uom: 'EA' },
  { description: 'Proportional valve PV-40 (discontinued)', sku: 'IH-VA-PV40', qty: 1, uom: 'EA' },
]

async function outbox(su: PrismaClient, tag: string, payload: Record<string, unknown>) {
  const rows = await su.$queryRawUnsafe<Array<{ id: string }>>(
    `INSERT INTO public.ops_intake_event ("kind", "sourceTable", "sourceId", "payload")
     VALUES ('website_rfq', 'rfqs', $1, $2::jsonb) RETURNING "id"::text`,
    `${tag}-${randomUUID()}`,
    JSON.stringify(payload)
  )
  return rows[0]!.id
}

export async function buildIntakeWorld(i: IntakeWorldIn): Promise<IntakeWorldOut> {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  try {
    await su.$executeRawUnsafe(
      `UPDATE public.store_settings SET "intakeRoute" = $1`,
      i.route ?? 'both'
    )
    const base = {
      v: 1,
      kind: 'website_rfq',
      form: 'contact',
      lines: [],
      campaign: {},
      attachments: [],
    }
    const id = await outbox(su, i.tag, {
      ...base,
      contact: {
        name: 'Test Buyer',
        company: `Sample Client LLC ${i.tag}`,
        email: `buyer@${i.tag}.example.test`,
        country: 'Oman',
      },
      message: 'Please quote the items below for a workboat refit. Delivery to the port by mid-December.',
      page: { url: 'https://example.test/products/hydraulic-hoses', market: 'Oman' },
      legacy: { table: 'rfqs', id: randomUUID(), code: 'RFQ-TEST' },
    })
    const out = await processIntakeEvent(id, { buckets: ['product-documents'] })
    if (out.status !== 'recorded' || !out.followUp.enquiryId)
      throw new Error(`intake world: ${out.status}`)
    const enquiryId = out.followUp.enquiryId
    await opsDb.enquiryLine.createMany({
      data: LINES.map((l, n) => ({
        enquiryId,
        no: n + 1,
        description: l.description,
        clientPartNo: l.sku,
        qty: new Prisma.Decimal(l.qty),
        uom: l.uom,
        extractionConfidence: 'sure' as const,
      })),
    })
    if (out.followUp.batchId)
      await opsDb.intakeBatch.update({
        where: { id: out.followUp.batchId },
        data: { status: 'confirmed', confirmedAt: new Date() },
      })

    const spamEvent = await outbox(su, i.tag, {
      ...base,
      contact: { name: 'Marketer', email: `seo@${i.tag}.example.test` },
      message:
        'We get you on the first page of Google with SEO and backlinks: https://a.example https://b.example https://c.example',
      page: {},
      legacy: { table: 'rfqs', id: randomUUID() },
    })
    const spam = await processIntakeEvent(spamEvent)
    if (spam.status !== 'spam') throw new Error(`intake world spam: ${spam.status}`)

    return {
      submissionId: out.submissionId,
      enquiryId,
      enquiryRef: out.followUp.enquiryRef!,
      spamId: spam.submissionId,
      ackRequest: {
        actionKey: 'ack_website',
        subjectType: 'enquiry',
        subjectId: enquiryId,
        enquiryId,
        trigger: 'intake.website',
        origin: 'live',
        sourceVersion: out.submissionId,
      },
    }
  } finally {
    await su.$disconnect()
  }
}

/** Put the website route back to 'admin' (the local default). */
export async function resetIntakeRoute(): Promise<void> {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  try {
    await su.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = 'admin'`)
  } finally {
    await su.$disconnect()
  }
}
