/**
 * Runs one capture step, or one Assistant action, outside Inngest, for e2e on a machine where the Inngest stub
 * drops events (S08-T05/T06):
 *
 *   bun --conditions react-server tests/support/run-step.ts map-sheet <intakeFileId>
 *   bun --conditions react-server tests/support/run-step.ts same-as-before <intakeFileId>
 *   bun --conditions react-server tests/support/run-step.ts route-classified <messageId>
 *   bun --conditions react-server tests/support/run-step.ts action <request.json> [<model-answer.json>]
 *
 * `action` takes the runner's own path — resolve, gather, propose, verify, decide, effect or on-proposed — with
 * the model's answer read from a fixture file instead of the API (no network, no cost). The same server code.
 */
import { readFileSync } from 'node:fs'

// Outside a Next request there is no incremental cache: settings are read straight through. This script is
// run by bun (tests/support/steps.ts), never by the app, so the Bun global is there.
// eslint-disable-next-line no-restricted-globals -- run by bun in e2e only, never part of the Node app
Bun.plugin({
  name: 'next-cache-outside-next',
  setup(build) {
    build.module('next/cache', () => ({
      loader: 'object',
      exports: {
        unstable_cache: <T>(fn: T) => fn,
        revalidateTag: () => undefined,
        revalidatePath: () => undefined,
        unstable_noStore: () => undefined,
      },
    }))
  },
})

process.on('uncaughtException', (e) => {
  console.error(e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e))
  process.exit(1)
})
process.on('unhandledRejection', (e) => {
  console.error(e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e))
  process.exit(1)
})

const [step, arg, answerPath] = process.argv.slice(2)
if (!step || !arg)
  throw new Error(
    'usage: run-step.ts <map-sheet|same-as-before|action> <id|request.json> [answer.json]'
  )
if (step === 'map-sheet') {
  const { mapSheetFile } = await import('../../src/server/intake/sheet-map')
  console.log(JSON.stringify(await mapSheetFile(arg)))
} else if (step === 'same-as-before') {
  const { annotateSameAsBefore } = await import('../../src/server/intake/past-line')
  console.log(JSON.stringify({ annotated: await annotateSameAsBefore(arg) }))
} else if (step === 'route-classified') {
  // ops.mail.route's step for a classified message (the S05 router): a client enquiry opens its intake.
  await import('../../src/server/assistant/actions')
  const { routeClassified } = await import('../../src/server/mail/router')
  console.log(
    JSON.stringify(
      await routeClassified({ messageId: arg, class: 'client_enquiry', origin: 'live' })
    )
  )
} else if (step === 'action') {
  await import('../../src/server/assistant/actions')
  const { actionRequestEvent } = await import('../../src/server/assistant/request')
  const r = await import('../../src/server/assistant/runner')
  const data = actionRequestEvent(JSON.parse(readFileSync(arg, 'utf8'))).data
  const stage = async <T>(name: string, f: () => Promise<T>): Promise<T> => {
    try {
      return await f()
    } catch (e) {
      throw new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`, { cause: e })
    }
  }
  const resolved = await stage('resolve', () => r.resolveRun(data))
  if (resolved.blocked) throw new Error(`blocked: ${resolved.blocked}`)
  const gathered = await stage('gather', () => r.gatherRun(data))
  const answer = answerPath ? (JSON.parse(readFileSync(answerPath, 'utf8')) as unknown) : null
  const proposed = await stage('propose', () =>
    r.proposeRun(data, gathered.input, {
      call: async () =>
        ({
          ok: true,
          value: answer,
          costUsd: '0.000000',
          model: 'fixture',
          callIds: [],
          usage: null,
        }) as never,
    })
  )
  if (!proposed.ok) throw new Error(`propose: ${proposed.reason}`)
  const verified = await stage('verify', () => r.verifyRun(data, proposed.out, gathered.input))
  const decided = await stage('decide', () =>
    r.decideRun({
      data,
      resolved,
      basisHash: gathered.basisHash,
      input: gathered.input,
      proposal: {
        ok: true,
        verified: verified as never,
        costUsd: proposed.costUsd,
        model: proposed.model,
        promptVersion: proposed.promptVersion,
        callIds: proposed.callIds,
      },
    })
  )
  if (decided.created && decided.state === 'running') await r.effectRun(decided.actionId)
  if (decided.created && decided.state === 'proposed') await r.proposedRun(decided.actionId)
  console.log(
    JSON.stringify({ actionId: decided.actionId, ref: decided.ref, state: decided.state })
  )
} else if (step === 'chase-plan') {
  // ops.chase.schedule's work for one RFQ (S14): plan, draft and check each due chaser (the identifier check's
  // model answers "clear" from here: no network), then request each card down the runner's own path.
  await import('../../src/server/assistant/actions')
  const { planChasers, draftChasers } = await import('../../src/server/sourcing/chasers')
  const { runActionForTest } = await import('../../src/server/assistant/testing/run-action')
  const { opsDb } = await import('@indus/ops-db')
  const clear = async () =>
    ({
      ok: true,
      value: { findings: [] },
      usage: {},
      costUsd: '0',
      stopReason: 'end_turn',
      model: 'fixture',
      attempts: 1,
      callIds: [],
    }) as never
  const rfq = await opsDb.supplierRfq.findUniqueOrThrow({
    where: { id: arg },
    select: { enquiryId: true },
  })
  const mailbox = await opsDb.mailbox.findFirst({
    where: { role: 'supplier', status: 'live', canSend: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  const plan = await planChasers(new Date(), { rfqId: arg })
  const cards: unknown[] = []
  for (const g of plan.groups) {
    await draftChasers(g.rfqId, g.n, g.recipientIds, { model: clear })
    cards.push(
      await runActionForTest({
        actionKey: 'chase_suppliers',
        subjectType: 'supplier_rfq',
        subjectId: g.rfqId,
        enquiryId: rfq.enquiryId,
        trigger: 'test',
        origin: 'live',
        sourceVersion: `n${g.n}`,
        mailboxId: mailbox?.id ?? null,
      })
    )
  }
  for (const id of plan.escalations)
    cards.push(
      await runActionForTest({
        actionKey: 'chase_suppliers',
        subjectType: 'supplier_rfq_recipient',
        subjectId: id,
        enquiryId: rfq.enquiryId,
        trigger: 'test',
        origin: 'live',
        sourceVersion: 'escalate',
        mailboxId: mailbox?.id ?? null,
      })
    )
  console.log(JSON.stringify({ cards }))
} else if (step === 'lines-change') {
  // S14-T03: a person's line change and ops.rfq.change's work (record, draft and check, request the cards), with
  // the identifier check's model answering "clear" from here (no network).
  await import('../../src/server/assistant/actions')
  const { changeEnquiryLines } = await import('../../src/server/enquiry/lines')
  const { recordRfqChanges, draftRfqChange } = await import('../../src/server/sourcing/rfq-change')
  const { runActionForTest } = await import('../../src/server/assistant/testing/run-action')
  const input = JSON.parse(readFileSync(arg, 'utf8')) as {
    enquiryId: string
    userId: string
    mailboxId: string | null
    edits: Parameters<typeof changeEnquiryLines>[0]['edits']
  }
  const clear = async () =>
    ({
      ok: true,
      value: { findings: [] },
      usage: {},
      costUsd: '0',
      stopReason: 'end_turn',
      model: 'fixture',
      attempts: 1,
      callIds: [],
    }) as never
  const out = await changeEnquiryLines({
    enquiryId: input.enquiryId,
    edits: input.edits,
    actor: { kind: 'user', id: input.userId },
  })
  const rec = await recordRfqChanges({ enquiryId: input.enquiryId, changes: out.changes })
  const cards: unknown[] = []
  for (const c of rec.changes) {
    await draftRfqChange(c.changeId, { model: clear })
    cards.push(
      await runActionForTest({
        actionKey: 'rfq_change_followup',
        subjectType: 'supplier_rfq',
        subjectId: c.rfqId,
        enquiryId: input.enquiryId,
        trigger: 'test',
        origin: 'live',
        sourceVersion: `change:${c.changeId}`,
        mailboxId: input.mailboxId,
      })
    )
  }
  const { prepareWithdrawal } = await import('../../src/server/sourcing/withdraw')
  for (const rfqId of rec.withdraw) {
    await prepareWithdrawal({
      scope: { rfqId },
      version: out.version,
      reasonSentence: 'Our client no longer needs these items.',
      deps: { model: clear },
    })
    cards.push(
      await runActionForTest({
        actionKey: 'withdraw_rfq',
        subjectType: 'supplier_rfq',
        subjectId: rfqId,
        enquiryId: input.enquiryId,
        trigger: 'test',
        origin: 'live',
        sourceVersion: `dropped:${out.version}`,
        mailboxId: input.mailboxId,
      })
    )
  }
  console.log(JSON.stringify({ cards, untouched: rec.untouched }))
} else if (step === 'question-world' || step === 'relay-card') {
  // S14-T06: boards 64 and 108 built down the real path with fixture model answers (tests/support/question-world.ts).
  const { buildQuestionWorld } = await import('./question-world')
  const input = JSON.parse(readFileSync(arg, 'utf8'))
  console.log(
    JSON.stringify(
      await buildQuestionWorld({ ...input, stopAtRelay: step === 'relay-card' }, input.tag)
    )
  )
} else if (step === 'quote-world') {
  // S15: boards 142–146 built down the real capture path with recorded model answers (tests/support/quote-world.ts).
  const { buildQuoteWorld } = await import('./quote-world')
  const world = await buildQuoteWorld(JSON.parse(readFileSync(arg, 'utf8')))
  // A client mailbox the seed had to create would outlive this process and take board 85's Cc: hand it back.
  const { releaseSeedMailboxes } = await import('../../src/server/sourcing/testing/chasing-seed')
  const { opsDb } = await import('@indus/ops-db')
  await releaseSeedMailboxes(opsDb)
  console.log(JSON.stringify(world))
} else if (step === 'compare-world') {
  // S16: board 148 (and 149–152) built with confirmed quotes landed in AED (tests/support/compare-world.ts).
  const { buildCompareWorld } = await import('./compare-world')
  const world = await buildCompareWorld(JSON.parse(readFileSync(arg, 'utf8')))
  const { releaseSeedMailboxes } = await import('../../src/server/sourcing/testing/chasing-seed')
  const { opsDb } = await import('@indus/ops-db')
  await releaseSeedMailboxes(opsDb)
  console.log(JSON.stringify(world))
} else if (step === 'quotation-world') {
  // S17: the compare world priced into a draft quotation (tests/support/quotation-world.ts).
  const { buildQuotationWorld } = await import('./quotation-world')
  // The sales@ the seed may have created stays live for the spec (the quotation goes out from it); the spec hands
  // it back in afterAll by its address (sales-<tag>@example.test).
  const world = await buildQuotationWorld(JSON.parse(readFileSync(arg, 'utf8')))
  console.log(JSON.stringify(world))
} else if (step === 'quotation-sequence') {
  // S17: the fictional local INDUS/Q block, on or off (`arg` = on | off).
  const { setQuotationSequence } = await import('./quotation-world')
  await setQuotationSequence(arg === 'on')
  console.log(JSON.stringify({ seeded: arg === 'on' }))
} else if (step === 'client-link-world') {
  // S18: the quotation world issued as INDUS/Q, sent and shared online (tests/support/client-link-world.ts).
  const { buildClientLinkWorld } = await import('./client-link-world')
  const world = await buildClientLinkWorld(JSON.parse(readFileSync(arg, 'utf8')))
  console.log(JSON.stringify(world))
} else if (step === 'client-link-states') {
  // S18-T05: one link in every state (tests/support/client-link-world.ts).
  const { buildLinkStates } = await import('./client-link-world')
  console.log(JSON.stringify(await buildLinkStates(JSON.parse(readFileSync(arg, 'utf8')))))
} else if (step === 'intake-world') {
  // S19: website submissions processed by the server code (tests/support/intake-world.ts).
  const { buildIntakeWorld } = await import('./intake-world')
  console.log(JSON.stringify(await buildIntakeWorld(JSON.parse(readFileSync(arg, 'utf8')))))
} else if (step === 'callback-world') {
  // S19-T04: call-backs in the board's states (tests/support/intake-world.ts).
  const { buildCallbackWorld } = await import('./intake-world')
  console.log(JSON.stringify(await buildCallbackWorld(JSON.parse(readFileSync(arg, 'utf8')))))
} else if (step === 'intake-sweep') {
  // S19: what ops.intake.sweep does, once (the local stub runs no function): every unconsumed outbox row.
  const { listUnconsumed } = await import('../../src/server/intake/inbox')
  const { processIntakeEvent } = await import('../../src/server/intake/process')
  const rows = await listUnconsumed(new Date(Date.now() + 60_000), 50)
  const out = []
  for (const r of rows) out.push((await processIntakeEvent(r.id)).status)
  console.log(JSON.stringify({ swept: out }))
} else if (step === 'states-world') {
  // S19-T06: one submission in each board 238 state (tests/support/intake-world.ts).
  const { buildStatesWorld } = await import('./intake-world')
  console.log(JSON.stringify(await buildStatesWorld(JSON.parse(readFileSync(arg, 'utf8')))))
} else if (step === 'intake-health') {
  // S19-T06: the monitor not reaching (`arg` = down) or live (anything else).
  const { setIntakeHealth } = await import('./intake-world')
  await setIntakeHealth(arg === 'down')
  console.log(JSON.stringify({ down: arg === 'down' }))
} else if (step === 'intake-route') {
  // S19: the website route back to 'admin' (`arg` is ignored).
  const { resetIntakeRoute } = await import('./intake-world')
  await resetIntakeRoute()
  console.log(JSON.stringify({ route: 'admin' }))
} else throw new Error(`unknown step ${step}`)
process.exit(0)
