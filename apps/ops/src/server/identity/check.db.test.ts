import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildClientDenyList } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import {
  buildQueueWorld,
  cleanQueue,
  localDatabaseUrl,
  type QueueWorld,
} from '../mail-send/testing/fixture'
import type { IdentifierFindings } from '../assistant/prompts/identifier-check.v1'
import type { StructuredResult } from '@indus/ops-ai'

/**
 * The identifier check on the local database (S12-T01b, ADR-13), with a fake model: the same bytes are checked
 * once (cache); a deterministic hit blocks and can never be overridden; a model 'block' finding blocks until the
 * Owner overrides it with a reason (the Helper cannot); a model error never passes and is not stored; the send gate
 * passes only a run for the queued row's exact hash.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const TAG = `s12i${Date.now().toString(36)}`
const FACTS = {
  companyName: 'Sample Client LLC',
  domains: ['sampleclient.example'],
  sites: ['Example Refinery Site'],
}
const deny = { terms: buildClientDenyList(FACTS), facts: ['client company: Sample Client LLC'] }

function fakeModel(findings: IdentifierFindings['findings'] | 'error') {
  let calls = 0
  const call = async (): Promise<StructuredResult<IdentifierFindings>> => {
    calls++
    if (findings === 'error')
      return { ok: false, reason: 'refusal', detail: 'x', costUsd: '0', attempts: 1, callIds: [] }
    return {
      ok: true,
      value: { findings },
      usage: {} as never,
      costUsd: '0.001',
      stopReason: 'end_turn',
      model: 'claude-sonnet-5-5',
      attempts: 1,
      callIds: [],
    }
  }
  return { call, calls: () => calls }
}

const content = (body: string) => ({
  subject: `RFQ ${TAG}`,
  bodyText: body,
  bodyHtml: null,
  to: ['rfq@supplier.example.test'],
  cc: [],
  attachments: [],
})

describe.skipIf(!DB_URL)('identifier check · local database', () => {
  let check: typeof import('./check')
  let override: typeof import('./override')
  let gate: typeof import('./gate')
  let world: QueueWorld

  beforeAll(async () => {
    check = await import('./check')
    override = await import('./override')
    gate = await import('./gate')
    world = await buildQueueWorld(opsDb, TAG)
  })

  afterAll(async () => {
    await cleanQueue(opsDb, TAG)
    await opsDb.$disconnect()
  })

  it('a clean message passes and the same bytes are checked once', async () => {
    const m = fakeModel([])
    const c = content(`Please quote 4 ball valves. ${TAG}-clean`)
    const a = await check.runIdentifierCheck(
      { direction: 'to_supplier', enquiryId: null, content: c },
      { model: m.call, deny }
    )
    expect(a).toMatchObject({ passed: true, cached: false, model: { verdict: 'clear' } })
    expect(a.runId).not.toBeNull()
    const b = await check.runIdentifierCheck(
      { direction: 'to_supplier', enquiryId: null, content: c },
      { model: m.call, deny }
    )
    expect(b).toMatchObject({ passed: true, cached: true, runId: a.runId })
    expect(m.calls()).toBe(1)
  })

  it('a deterministic hit blocks, still asks the model, and can never be overridden', async () => {
    const m = fakeModel([])
    const r = await check.runIdentifierCheck(
      {
        direction: 'to_supplier',
        enquiryId: null,
        content: content(`For Sample Client LLC. ${TAG}-det`),
      },
      { model: m.call, deny }
    )
    expect(r.passed).toBe(false)
    expect(r.deterministic[0]).toMatchObject({ kind: 'company_name', where: 'body_text' })
    expect(r.reason).toContain('client name')
    expect(m.calls()).toBe(1)
    await expect(
      opsDb.$transaction((tx) =>
        override.overrideIdentifierCheck(
          tx,
          { runId: r.runId!, reason: 'The supplier knows this already.' },
          { id: world.ownerId, role: 'owner' }
        )
      )
    ).rejects.toThrow(override.OVERRIDE_DETERMINISTIC)
  })

  it('a model block finding blocks; the Owner may override it with a reason, the Helper may not', async () => {
    const body = `Needed for the shutdown at the coastal refinery up north. ${TAG}-model`
    const m = fakeModel([
      {
        quote: 'the shutdown at the coastal refinery up north',
        why: 'Points to one site.',
        severity: 'block',
      },
      { quote: 'not in the text at all', why: 'invented', severity: 'block' },
    ])
    const r = await check.runIdentifierCheck(
      { direction: 'to_supplier', enquiryId: null, content: content(body) },
      { model: m.call, deny }
    )
    expect(r).toMatchObject({ passed: false, model: { verdict: 'finding' } })
    expect(r.model.findings).toHaveLength(1)
    expect(r.reason).toContain('coastal refinery')
    await expect(
      opsDb.$transaction((tx) =>
        override.overrideIdentifierCheck(
          tx,
          { runId: r.runId!, reason: 'Every refinery on that coast buys these.' },
          { id: world.helperId, role: 'helper' }
        )
      )
    ).rejects.toThrow(/Only the Owner/)
    await opsDb.$transaction((tx) =>
      override.overrideIdentifierCheck(
        tx,
        { runId: r.runId!, reason: 'Every refinery on that coast buys these.' },
        { id: world.ownerId, role: 'owner' }
      )
    )
    const again = await check.runIdentifierCheck(
      { direction: 'to_supplier', enquiryId: null, content: content(body) },
      { model: m.call, deny }
    )
    expect(again).toMatchObject({ passed: true, overridden: true, cached: true })
  })

  it('a model error never passes and is not stored, so the next attempt asks again', async () => {
    const m = fakeModel('error')
    const c = content(`Please quote. ${TAG}-error`)
    const r = await check.runIdentifierCheck(
      { direction: 'to_supplier', enquiryId: null, content: c },
      { model: m.call, deny }
    )
    expect(r).toMatchObject({ passed: false, runId: null, reason: check.MODEL_UNAVAILABLE })
    expect(await check.runFor(r.inputSha256, 'to_supplier')).toBeNull()
  })

  it('no protected facts: the model is skipped and the deterministic half decides', async () => {
    const m = fakeModel([])
    const r = await check.runIdentifierCheck(
      { direction: 'to_supplier', enquiryId: null, content: content(`x ${TAG}-skip`) },
      { model: m.call, deny: { terms: [], facts: [] } }
    )
    expect(r).toMatchObject({ passed: true, model: { verdict: 'skipped' } })
    expect(m.calls()).toBe(0)
  })

  describe('send gate', () => {
    async function outbound(body: string) {
      const row = await opsDb.outboundEmail.create({
        data: {
          channel: 'gmail',
          kind: 'supplier_rfq',
          mailboxId: world.purchaseId,
          toAddresses: ['rfq@supplier.example.test'],
          ccAddresses: [],
          subject: `RFQ ${TAG}`,
          bodyHtml: '',
          bodyText: body,
          status: 'scheduled',
          idempotencyKey: `s04q:${TAG}:${body.length}:${Math.random()}`,
        },
        select: { id: true },
      })
      return row.id
    }

    it('stops a row with no run, or a run for different bytes; passes the exact hash', async () => {
      const body = `Please quote 2 valves. ${TAG}-gate`
      const id = await outbound(body)
      expect(
        await gate.identifierGate({ outboundId: id, kind: 'supplier_rfq', basisHash: null })
      ).toEqual({
        passed: false,
        reason: gate.IDENTIFIER_STOP_REASON,
      })
      // A check of the body before an edit does not cover the edited row.
      await check.runIdentifierCheck(
        {
          direction: 'to_supplier',
          enquiryId: null,
          content: { ...content(`${body} (old)`), bodyHtml: '' },
        },
        { model: fakeModel([]).call, deny }
      )
      expect(
        (await gate.identifierGate({ outboundId: id, kind: 'supplier_rfq', basisHash: null }))
          .passed
      ).toBe(false)
      await check.runIdentifierCheck(
        { direction: 'to_supplier', enquiryId: null, content: { ...content(body), bodyHtml: '' } },
        { model: fakeModel([]).call, deny }
      )
      expect(
        await gate.identifierGate({ outboundId: id, kind: 'supplier_rfq', basisHash: null })
      ).toEqual({
        passed: true,
      })
    })

    it('a planted client name blocks at the gate even though a check exists for that hash', async () => {
      const body = `For Sample Client LLC, please quote. ${TAG}-planted`
      const id = await outbound(body)
      await check.runIdentifierCheck(
        { direction: 'to_supplier', enquiryId: null, content: { ...content(body), bodyHtml: '' } },
        { model: fakeModel([]).call, deny }
      )
      expect(
        (await gate.identifierGate({ outboundId: id, kind: 'supplier_rfq', basisHash: null }))
          .passed
      ).toBe(false)
    })

    it('keeps the S10 rule for kinds not yet run-backed, and leaves internal kinds alone', async () => {
      const id = await outbound(`Reminder ${TAG}`)
      await opsDb.outboundEmail.update({
        where: { id },
        data: { kind: 'supplier_document_reminder', identifierCheck: { passed: true } },
      })
      expect(
        await gate.identifierGate({
          outboundId: id,
          kind: 'supplier_document_reminder',
          basisHash: null,
        })
      ).toEqual({ passed: true })
      expect(
        await gate.identifierGate({ outboundId: id, kind: 'morning_brief', basisHash: null })
      ).toEqual({
        passed: true,
      })
      expect(gate.directionForKind('quotation')).toBe('to_client')
      expect(gate.directionForKind('forwarder_request')).toBe('to_supplier')
    })
  })
})
