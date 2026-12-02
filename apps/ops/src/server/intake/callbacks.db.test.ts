import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The call-back queue's services on the local database (S19-T04):
 *   - a call-back from the website gets its promise from desk hours (dueAt, alertAt, afterHours)
 *   - Calling, then "spoke" with a note: called, the note kept, the alerts stopped (ops/callback.called), and
 *     the "After the call" card requested; converting makes a lead (source callback) and closes the loop
 *   - "no answer" twice: counted, and the visitor's "We tried to call you" requested each time
 *   - an enquiry from the call: received via callback, the note queued for #5
 *   - the reminder and the overdue notice: raised only while open, once each (dedupe), resolved by the call
 *   - a refused transition says why
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const h = vi.hoisted(() => ({
  emitted: [] as Array<{ name: string; id?: string; data: Record<string, unknown> }>,
}))
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; id?: string; data: Record<string, unknown> }) =>
    void h.emitted.push(e),
  emitEvent: async (e: { name: string; id?: string; data: Record<string, unknown> }) => (
    h.emitted.push(e),
    true
  ),
}))
vi.mock('../mail/system-email', () => ({
  sendSystemEmail: async () => ({ id: 'x', status: 'suppressed_preview' }),
}))

const { processIntakeEvent } = await import('./process')
const { markCalling, logCallOutcome, convertToLead, convertToEnquiry, remindCallback } =
  await import('./callbacks')

const TAG = `s19c${Date.now()}`
const PHONE = () => `+97156${String(Date.now()).slice(-7)}`

describe.skipIf(!DB_URL)('call-back queue · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let owner = ''

  async function newCallback(name: string): Promise<{ id: string; submissionId: string }> {
    const payload = {
      v: 1,
      kind: 'callback',
      form: 'callback',
      contact: {
        name,
        email: `${name.toLowerCase()}@${TAG}.example.test`,
        phoneE164: PHONE(),
        phoneCountry: 'AE',
      },
      lines: [],
      callback: {
        category: 'hoses_fittings',
        surface: 'D',
        trigger: 'exit',
        deskOpen: true,
        requestedAt: new Date().toISOString(),
      },
      page: { url: 'https://example.test/products/hose-assemblies' },
      campaign: {},
      attachments: [],
      legacy: { table: 'callback_leads', id: randomUUID() },
    }
    const rows = await su.$queryRawUnsafe<Array<{ id: string }>>(
      `INSERT INTO public.ops_intake_event ("kind", "sourceTable", "sourceId", "payload")
       VALUES ('callback', 'callback_leads', $1, $2::jsonb) RETURNING "id"::text`,
      `${TAG}-${randomUUID()}`,
      JSON.stringify(payload)
    )
    const out = await processIntakeEvent(rows[0]!.id)
    if (out.status !== 'recorded' || !out.followUp.callbackRequestId) throw new Error(out.status)
    return { id: out.followUp.callbackRequestId, submissionId: out.submissionId }
  }

  async function clean() {
    const emails = `%@${TAG}.example.test`
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const cbs = `SELECT id FROM ops.callback_request WHERE email LIKE '${emails}'`
      await t.$executeRawUnsafe(`DELETE FROM ops.notification WHERE "subjectId" IN (${cbs})`)
      await t.$executeRawUnsafe(`DELETE FROM ops.activity_event WHERE "subjectId" IN (${cbs})`)
      const enquiries = `SELECT "enquiryId" FROM ops.callback_request WHERE email LIKE '${emails}' AND "enquiryId" IS NOT NULL`
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" IN (${enquiries})`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.stored_file WHERE id IN (SELECT "storedFileId" FROM ops.intake_file WHERE "batchId" IN (SELECT id FROM ops.intake_batch WHERE "enquiryId" IN (${enquiries})))`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.intake_batch WHERE "enquiryId" IN (${enquiries})`)
      await t.$executeRawUnsafe(`CREATE TEMP TABLE s19c_e ON COMMIT DROP AS ${enquiries}`)
      const leads = `SELECT "leadId" FROM ops.callback_request WHERE email LIKE '${emails}' AND "leadId" IS NOT NULL`
      await t.$executeRawUnsafe(`CREATE TEMP TABLE s19c_l ON COMMIT DROP AS ${leads}`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" IN (SELECT "leadId" FROM s19c_l)`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.website_submission WHERE "payload"->'contact'->>'email' LIKE '${emails}'`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.callback_request WHERE email LIKE '${emails}'`)
      await t.$executeRawUnsafe(`DELETE FROM ops.lead WHERE id IN (SELECT "leadId" FROM s19c_l)`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.enquiry WHERE id IN (SELECT "enquiryId" FROM s19c_e)`
      )
      await t.$executeRawUnsafe(
        `CREATE TEMP TABLE s19c_co ON COMMIT DROP AS SELECT "companyId" FROM ops.contact WHERE email LIKE '${emails}'`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE email LIKE '${emails}'`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.company WHERE id IN (SELECT "companyId" FROM s19c_co)`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM public.ops_intake_event WHERE "sourceId" LIKE '${TAG}-%'`
      )
    })
  }

  beforeAll(async () => {
    await clean()
    owner = (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id
  })

  afterAll(async () => {
    await clean()
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('a website call-back gets its promise from desk hours', async () => {
    const { id } = await newCallback('Promise')
    const cb = await opsDb.callbackRequest.findUniqueOrThrow({
      where: { id },
      select: {
        dueAt: true,
        alertAt: true,
        afterHours: true,
        receivedAt: true,
        status: true,
        companyId: true,
      },
    })
    expect(cb.status).toBe('new')
    expect(cb.companyId).toBeTruthy()
    expect(cb.alertAt!.getTime()).toBeLessThanOrEqual(cb.dueAt.getTime())
    expect(cb.dueAt.getTime()).toBeGreaterThan(cb.receivedAt.getTime())
    // The 45-minute reminder is 15 working minutes before the 60-minute promise, unless desk hours split them.
    if (!cb.afterHours)
      expect(cb.dueAt.getTime() - cb.alertAt!.getTime()).toBeLessThanOrEqual(15 * 60_000 + 59_000)
    expect(h.emitted.some((e) => e.name === 'ops/callback.created' && e.data.id === id)).toBe(false) // announce is a later step
  })

  it('calling, then spoke with a note: called, alerts stopped, the After-the-call card requested, a lead', async () => {
    const { id } = await newCallback('Spoke')
    await markCalling(id, { id: owner })
    h.emitted.length = 0
    const r = await logCallOutcome(
      {
        id,
        outcome: 'spoke',
        note: 'JIC and ORFS fittings price list for a plant near the port. Promised the catalogue.',
      },
      { id: owner }
    )
    expect(r.status).toBe('called')
    expect(h.emitted.map((e) => e.name)).toEqual(['ops/callback.called', 'ops/action.requested'])
    expect(h.emitted[1]!.data.actionKey).toBe('log_call_follow_up')
    const lead = await convertToLead(
      { id, interest: 'JIC and ORFS fittings price list' },
      { id: owner }
    )
    const cb = await opsDb.callbackRequest.findUniqueOrThrow({
      where: { id },
      select: { status: true, outcome: true, callNotes: true, leadId: true, calledById: true },
    })
    expect(cb).toMatchObject({
      status: 'converted_lead',
      outcome: 'spoke',
      leadId: lead.leadId,
      calledById: owner,
    })
    expect(cb.callNotes).toContain('JIC and ORFS')
    const l = await opsDb.lead.findUniqueOrThrow({
      where: { id: lead.leadId },
      select: { source: true, interest: true },
    })
    expect(l).toEqual({ source: 'callback', interest: 'JIC and ORFS fittings price list' })
  })

  it('no answer twice: counted, and "We tried to call you" requested each time', async () => {
    const { id, submissionId } = await newCallback('Missed')
    h.emitted.length = 0
    await logCallOutcome({ id, outcome: 'no_answer', note: '' }, { id: owner })
    await logCallOutcome({ id, outcome: 'no_answer', note: 'Voicemail full' }, { id: owner })
    const cb = await opsDb.callbackRequest.findUniqueOrThrow({
      where: { id },
      select: { status: true, noAnswerCount: true },
    })
    expect(cb).toEqual({ status: 'no_answer', noAnswerCount: 2 })
    const asks = h.emitted
      .filter((e) => e.name === 'ops/action.requested')
      .map((e) => e.data.sourceVersion)
    expect(asks).toEqual([`missed:${submissionId}:1`, `missed:${submissionId}:2`])
  })

  it('an enquiry from the call: received via callback, the note read by #5', async () => {
    const { id } = await newCallback('Enquiry')
    await logCallOutcome(
      { id, outcome: 'spoke', note: '4 x 1/2in 2SN hose assemblies, 1.5 m, JIC both ends' },
      { id: owner }
    )
    h.emitted.length = 0
    const e = await convertToEnquiry({ id }, { id: owner })
    const enquiry = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: e.enquiryId },
      select: {
        receivedVia: true,
        intakeBatches: {
          select: { source: true, files: { select: { kind: true, filename: true } } },
        },
      },
    })
    expect(enquiry.receivedVia).toBe('callback')
    expect(enquiry.intakeBatches[0]).toEqual({
      source: 'website',
      files: [{ kind: 'paste', filename: 'Call note' }],
    })
    expect(h.emitted.map((x) => x.name)).toEqual([
      'ops/document.capture.requested',
      'ops/enquiry.created',
    ])
    expect(
      (await opsDb.callbackRequest.findUniqueOrThrow({ where: { id }, select: { status: true } }))
        .status
    ).toBe('converted_enquiry')
  })

  it('reminder and overdue notices: once each while open, resolved by the call', async () => {
    const { id } = await newCallback('Remind')
    expect(await remindCallback(id, 'soon')).toEqual({ raised: true })
    expect(await remindCallback(id, 'soon')).toEqual({ raised: true })
    expect(await remindCallback(id, 'overdue')).toEqual({ raised: true })
    const open = await opsDb.notification.findMany({
      where: { subjectId: id, resolvedAt: null },
      select: { dedupeKey: true, severity: true, title: true },
    })
    const owners = await opsDb.user.count({ where: { role: 'owner', status: 'active' } })
    expect(open).toHaveLength(2 * owners)
    expect(open.find((n) => n.dedupeKey.endsWith(':overdue'))?.severity).toBe('urgent')
    expect(open.find((n) => n.dedupeKey.endsWith(':soon'))?.title).toMatch(
      /^Call-back due in \d+ min · Remind · \+9715/
    )
    await logCallOutcome({ id, outcome: 'wrong_number', note: '' }, { id: owner })
    expect(await opsDb.notification.count({ where: { subjectId: id, resolvedAt: null } })).toBe(0)
    expect(await remindCallback(id, 'overdue')).toEqual({ raised: false })
  }, 30_000)

  it('a refused transition says why', async () => {
    const { id } = await newCallback('Refused')
    await expect(convertToLead({ id, interest: 'x' }, { id: owner })).rejects.toThrow(
      /cannot move to Lead/
    )
  })
})
