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
      message:
        'Please quote the items below for a workboat refit. Delivery to the port by mid-December.',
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

/** Earlier runs' open test call-backs (example.test addresses only) closed, so the Open tab shows this run's. */
async function closeStaleTestCallbacks(su: PrismaClient): Promise<void> {
  await su.$executeRawUnsafe(
    `UPDATE ops.callback_request SET status = 'closed' WHERE status IN ('new', 'calling', 'no_answer') AND email LIKE '%.example.test'`
  )
}

export interface CallbackWorldOut {
  /** Due in about 18 minutes. */
  soon: string
  /** 4 minutes past its promise. */
  overdue: string
  /** After hours: due at the next opening. */
  afterHours: string
  lead: string
  spam: string
  mailboxAddress: string
}

/**
 * S19-T04 · the call-back world (board 234): five call-backs from the website through the same processing,
 * then their promises set to the board's states (a fixed clock is not available to the dev server). A live
 * sales mailbox for the "After the call" email (the spec hands it back by its address).
 */
export async function buildCallbackWorld(i: IntakeWorldIn): Promise<CallbackWorldOut> {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const { liveMailbox } = await import('../../src/server/sourcing/testing/chasing-seed')
  try {
    await su.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = 'both'`)
    await closeStaleTestCallbacks(su)
    const people = [
      ['Hamad', 'Hose assemblies', '/products/hose-assemblies', 'hoses_fittings'],
      ['Ravi', 'Hydraulic cylinders', '/markets/saudi-arabia', 'cylinders'],
      ['Fatima', 'Fittings', '/markets/morocco', 'hoses_fittings'],
      ['Peter', 'Industrial hoses', '/markets/ghana', 'hoses_fittings'],
      ['Spammer', 'Other', '/', 'other'],
    ] as const
    const ids: string[] = []
    for (const [n, , page, category] of people) {
      const id = await outbox(su, i.tag, {
        v: 1,
        kind: 'callback',
        form: 'callback',
        contact: {
          name: `${n} Test ${i.tag}`,
          email: `${n.toLowerCase()}@${i.tag}.example.test`,
          phoneE164: `+9715${String(Date.now() + ids.length).slice(-8)}`,
          phoneCountry: 'AE',
        },
        lines: [],
        callback: {
          category,
          surface: 'D',
          trigger: 'exit',
          deskOpen: true,
          requestedAt: new Date().toISOString(),
        },
        page: { url: `https://example.test${page}` },
        campaign: {},
        attachments: [],
        legacy: { table: 'callback_leads', id: randomUUID() },
      }).then(async (eventId) => {
        await su.$executeRawUnsafe(
          `UPDATE public.ops_intake_event SET "kind" = 'callback', "sourceTable" = 'callback_leads' WHERE id = $1::uuid`,
          eventId
        )
        return eventId
      })
      const out = await processIntakeEvent(id)
      if (out.status !== 'recorded' || !out.followUp.callbackRequestId)
        throw new Error(`callback world: ${out.status}`)
      ids.push(out.followUp.callbackRequestId)
    }
    const now = Date.now()
    const set = (id: string, received: number, due: number, extra: Record<string, unknown> = {}) =>
      opsDb.callbackRequest.update({
        where: { id },
        data: {
          receivedAt: new Date(received),
          dueAt: new Date(due),
          alertAt: new Date(due - 15 * 60_000),
          afterHours: false,
          ...extra,
        },
      })
    await set(ids[0]!, now - 42 * 60_000, now + 18 * 60_000)
    await set(ids[1]!, now - 64 * 60_000, now - 4 * 60_000)
    await set(ids[2]!, now - 26 * 3_600_000, now - 25 * 3_600_000, {
      status: 'converted_lead',
      outcome: 'spoke',
    })
    await set(ids[3]!, now - 12 * 3_600_000, now + 3 * 86_400_000, { afterHours: true })
    await set(ids[4]!, now - 6 * 3_600_000, now - 5 * 3_600_000, {
      status: 'spam',
      outcome: 'spam',
    })
    const mailbox = await liveMailbox(opsDb, 'client', i.tag)
    const m = await opsDb.mailbox.findUniqueOrThrow({
      where: { id: mailbox },
      select: { address: true },
    })
    return {
      soon: ids[0]!,
      overdue: ids[1]!,
      lead: ids[2]!,
      afterHours: ids[3]!,
      spam: ids[4]!,
      mailboxAddress: m.address,
    }
  } finally {
    await su.$disconnect()
  }
}

export interface StatesWorldOut {
  noLines: string
  spam: string
  refused: string
  mergedRfq: string
  mergedCallback: string
  mergedRef: string
  holidayCallback: string
}

/**
 * S19-T06 · one website submission in each board 238 state, through the same processing: a message with no
 * lines (and no text), spam, a file over the upload cap, an RFQ minutes after a call-back from the same visitor,
 * and a call-back due at the next working morning (its promise set to that morning, as a holiday would).
 */
export async function buildStatesWorld(i: IntakeWorldIn): Promise<StatesWorldOut> {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  try {
    await su.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = 'both'`)
    await closeStaleTestCallbacks(su)
    const base = { v: 1, lines: [], campaign: {}, attachments: [], page: {} }
    const rfq = async (who: string, over: Record<string, unknown>) => {
      const id = await outbox(su, i.tag, {
        ...base,
        kind: 'website_rfq',
        form: 'contact',
        contact: {
          name: `${who} Test ${i.tag}`,
          email: `${who.toLowerCase()}@${i.tag}.example.test`,
        },
        legacy: { table: 'rfqs', id: randomUUID() },
        ...over,
      })
      return processIntakeEvent(id, { buckets: ['product-documents'] })
    }
    const newCallback = async (who: string, phone: string) => {
      const id = await outbox(su, i.tag, {
        ...base,
        kind: 'callback',
        form: 'callback',
        contact: {
          name: `${who} Test ${i.tag}`,
          email: `${who.toLowerCase()}@${i.tag}.example.test`,
          phoneE164: phone,
          phoneCountry: 'AE',
        },
        callback: {
          surface: 'D',
          trigger: 'exit',
          deskOpen: false,
          requestedAt: new Date().toISOString(),
        },
        legacy: { table: 'callback_leads', id: randomUUID() },
      })
      await su.$executeRawUnsafe(
        `UPDATE public.ops_intake_event SET "kind" = 'callback', "sourceTable" = 'callback_leads' WHERE id = $1::uuid`,
        id
      )
      return processIntakeEvent(id)
    }
    const sub = (o: Awaited<ReturnType<typeof processIntakeEvent>>) => {
      if (o.status !== 'recorded' && o.status !== 'spam')
        throw new Error(`states world: ${o.status}`)
      return o
    }

    const noLines = sub(await rfq('Quiet', { message: undefined }))
    const spam = sub(
      await rfq('Marketer', {
        message:
          'We offer SEO services and backlinks: https://a.example https://b.example https://c.example',
      })
    )
    const refused = sub(
      await rfq('Files', {
        message: 'Please quote the parts on the attached drawings.',
        attachments: [
          {
            bucket: 'product-documents',
            path: `rfq-uploads/${i.tag}/drawings.zip`,
            filename: 'drawings.zip',
            size: 48 * 1024 * 1024,
            mime: 'application/zip',
          },
        ],
      })
    )
    const phone = `+97155${String(Date.now()).slice(-7)}`
    const cb = sub(await newCallback('Salim', phone))
    const merged = sub(
      await rfq('Salim', {
        contact: {
          name: `Salim Test ${i.tag}`,
          email: `salim@${i.tag}.example.test`,
          phoneE164: phone,
        },
        message: 'Please quote 10 x 1/2in 2SN hose assemblies.',
      })
    )
    const holiday = sub(await newCallback('Holiday', `+97154${String(Date.now()).slice(-7)}`))
    const holidayId = holiday.status === 'recorded' ? holiday.followUp.callbackRequestId! : ''
    const morning = new Date(Date.now() + 2 * 86_400_000)
    await opsDb.callbackRequest.update({
      where: { id: holidayId },
      data: {
        afterHours: true,
        dueAt: morning,
        alertAt: new Date(morning.getTime() - 15 * 60_000),
      },
    })
    const mergedEnquiry = merged.status === 'recorded' ? merged.followUp.enquiryRef! : ''
    return {
      noLines: noLines.submissionId,
      spam: spam.submissionId,
      refused: refused.submissionId,
      mergedRfq: merged.submissionId,
      mergedCallback: cb.status === 'recorded' ? cb.followUp.callbackRequestId! : '',
      mergedRef: mergedEnquiry,
      holidayCallback: holidayId,
    }
  } finally {
    await su.$disconnect()
  }
}

/** S19-T06: the intake monitor says not reaching (on) or live (off). */
export async function setIntakeHealth(down: boolean): Promise<void> {
  await opsDb.intakeMonitor.updateMany({
    where: { id: 1 },
    data: down
      ? {
          health: 'not_reaching',
          since: new Date(Date.now() - 26 * 3_600_000),
          updatedAt: new Date(),
        }
      : { health: 'live', since: null, updatedAt: new Date() },
  })
}
