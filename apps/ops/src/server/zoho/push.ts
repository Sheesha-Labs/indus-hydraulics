import 'server-only'
import { raiseNotification } from '../notify/raise'
import { createHash } from 'node:crypto'
import { opsDb, type Prisma } from '@indus/ops-db'
import {
  buildContactPayload,
  buildEstimatePayload,
  matchZohoContact,
  parseIndusQ,
  type ZohoContactPayload,
  type ZohoEstimatePayload,
} from '@indus/ops-core'
import { getSetting } from '../settings/get'
import { zohoClient, type ZohoClient } from './client'
import { companyForZoho, estimateContextFor, quotationForZoho } from './mappers'
import { ZohoError } from './types'

/**
 * Zoho pushes (S20-T01, 08-map-integrations §4.3, §4.5–4.6). One event per (type, id, version), one function
 * per organisation at a time. Check before create:
 *
 *   estimate  mapped to this quotation → update · present but not ours → fail "INDUS/Qnnnnn already exists in Zoho"
 *             (board 214 "Will fail on push") · absent → create with ignore_auto_number_generation
 *   contact   already linked → nothing · one match by domain, TRN, then name → link · none → create
 *
 * `zoho.pushMode` decides: dry_run (until S21) builds and checks the payload, reads Zoho when connected, writes
 * one zoho_sync_log row with status dry_run, the payload and its hash, and calls nothing that writes. live is
 * refused while the connection is read-only. Ops never pushes over a document edited in Zoho: an unchanged payload
 * hash sends nothing, and a different estimate already holding the number is a visible failure.
 */
export type PushType = 'estimate' | 'contact'
export { ZOHO_PUSH_REQUESTED } from './outbox'

export type PushOutcome =
  | { status: 'dry_run' | 'done' | 'unchanged'; summary: string; logId: string | null }
  | { status: 'error'; summary: string; logId: string | null }

/** S27-T01: every push goes through the outbox (zoho_push_item), one row per (kind, record, version). */
export async function requestZohoPush(input: {
  type: PushType
  id: string
  version: number
}): Promise<void> {
  const { enqueueZohoPush } = await import('./outbox')
  await enqueueZohoPush({ kind: input.type, localId: input.id, version: input.version })
}

const hashOf = (payload: unknown) =>
  createHash('sha256').update(JSON.stringify(payload)).digest('hex')

async function log(row: {
  object: 'estimate' | 'contact'
  localType: 'quotation' | 'company'
  localId: string
  zohoId?: string | null
  summary: string
  status: 'dry_run' | 'done' | 'error' | 'skipped'
  error?: string
  payload?: unknown
}): Promise<string> {
  const r = await opsDb.zohoSyncLog.create({
    data: {
      direction: 'push',
      object: row.object,
      localType: row.localType,
      localId: row.localId,
      zohoId: row.zohoId ?? null,
      summary: row.summary.slice(0, 500),
      status: row.status,
      error: row.error?.slice(0, 500) ?? null,
      ...(row.payload !== undefined
        ? { payload: row.payload as Prisma.InputJsonValue, payloadHash: hashOf(row.payload) }
        : {}),
    },
    select: { id: true },
  })
  return r.id
}

async function readyClient(): Promise<ZohoClient | null> {
  try {
    const c = await zohoClient()
    return c.organisationId ? c : null
  } catch (error) {
    if (
      error instanceof ZohoError &&
      (error.code === 'ZOHO_NOT_CONNECTED' || error.code === 'ZOHO_NOT_CONFIGURED')
    )
      return null
    throw error
  }
}

export async function runZohoPush(
  input: { type: PushType; id: string },
  deps: { client?: ZohoClient | null; mode?: 'dry_run' | 'live' } = {}
): Promise<PushOutcome> {
  const mode = deps.mode ?? (await getSetting('zoho')).pushMode
  const client = deps.client !== undefined ? deps.client : await readyClient()
  return input.type === 'estimate'
    ? pushEstimate(input.id, mode, client)
    : pushContact(input.id, mode, client)
}

async function pushEstimate(
  quotationId: string,
  mode: 'dry_run' | 'live',
  client: ZohoClient | null
): Promise<PushOutcome> {
  let meta = await estimateContextFor(quotationId)
  const fail = async (summary: string, payload?: ZohoEstimatePayload) => ({
    status: 'error' as const,
    summary,
    logId: await log({
      object: 'estimate',
      localType: 'quotation',
      localId: quotationId,
      summary,
      status: 'error',
      error: summary,
      ...(payload ? { payload } : {}),
    }),
  })
  // S21-T03: a live estimate needs its Zoho customer; a client not linked yet is pushed (linked or created) first.
  if (mode === 'live' && client && !client.readOnly && !meta.ctx.customerId && meta.clientId) {
    const contact = await pushContact(meta.clientId, mode, client)
    if (contact.status === 'error')
      return fail(`The client could not be linked in Zoho first: ${contact.summary}`)
    meta = await estimateContextFor(quotationId)
  }
  const built = buildEstimatePayload(await quotationForZoho(quotationId), meta.ctx)
  if (!built.ok) return fail(built.error)
  const payload = built.payload
  const number = parseIndusQ(payload.estimate_number)?.canonical ?? payload.estimate_number

  const mapped = await opsDb.zohoObjectMap.findUnique({
    where: {
      opsType_opsId_zohoModule: {
        opsType: 'quotation',
        opsId: quotationId,
        zohoModule: 'estimates',
      },
    },
    select: { zohoId: true, payloadHash: true },
  })
  let action: 'create' | 'update' | 'unchecked' = mapped ? 'update' : 'create'
  let existingId: string | null = mapped?.zohoId ?? null
  if (client) {
    const found = await client.getEstimateByNumber(payload.estimate_number)
    if (found && (!mapped || found.estimate_id !== mapped.zohoId))
      return fail(`${number} already exists in Zoho`, payload)
    if (found) existingId = found.estimate_id
  } else if (mode === 'dry_run') action = 'unchecked'

  if (mapped?.payloadHash && mapped.payloadHash === hashOf(payload))
    return { status: 'unchanged', summary: `${number} is unchanged in Zoho`, logId: null }

  if (mode === 'dry_run') {
    const summary =
      action === 'unchecked'
        ? `Dry run: estimate ${number} built and checked; Zoho not connected, so not checked against Zoho`
        : `Dry run: would ${action} estimate ${number}`
    return {
      status: 'dry_run',
      summary,
      logId: await log({
        object: 'estimate',
        localType: 'quotation',
        localId: quotationId,
        zohoId: existingId,
        summary,
        status: 'dry_run',
        payload,
      }),
    }
  }
  if (!client) return fail('Zoho Books is not connected.')
  if (client.readOnly) return fail('Zoho Books is connected read-only; pushes start at cutover.')
  const saved = existingId
    ? await client.updateEstimate(existingId, payload)
    : await client.createEstimate(payload)
  await opsDb.$transaction([
    opsDb.zohoObjectMap.upsert({
      where: { zohoModule_zohoId: { zohoModule: 'estimates', zohoId: saved.estimate_id } },
      create: {
        opsType: 'quotation',
        opsId: quotationId,
        zohoModule: 'estimates',
        zohoId: saved.estimate_id,
        zohoNumber: saved.estimate_number,
        opsVersionPushed: meta.version,
        payloadHash: hashOf(payload),
      },
      update: {
        opsVersionPushed: meta.version,
        payloadHash: hashOf(payload),
        updatedAt: new Date(),
      },
    }),
    opsDb.quotation.update({
      where: { id: quotationId },
      data: { zohoEstimateId: saved.estimate_id },
    }),
  ])
  const summary = `${existingId ? 'Updated' : 'Created'} estimate ${number}`
  return {
    status: 'done',
    summary,
    logId: await log({
      object: 'estimate',
      localType: 'quotation',
      localId: quotationId,
      zohoId: saved.estimate_id,
      summary,
      status: 'done',
      payload,
    }),
  }
}

async function pushContact(
  companyId: string,
  mode: 'dry_run' | 'live',
  client: ZohoClient | null
): Promise<PushOutcome> {
  const company = await companyForZoho(companyId)
  const fail = async (summary: string, payload?: ZohoContactPayload) => ({
    status: 'error' as const,
    summary,
    logId: await log({
      object: 'contact',
      localType: 'company',
      localId: companyId,
      summary,
      status: 'error',
      error: summary,
      ...(payload ? { payload } : {}),
    }),
  })
  if (!company) return fail('The company does not exist.')
  const built = buildContactPayload(company)
  if (!built.ok) return fail(built.error)
  const payload = built.payload
  const linked = await opsDb.company.findUnique({
    where: { id: companyId },
    select: { zohoContactId: true },
  })
  if (linked?.zohoContactId)
    return {
      status: 'unchanged',
      summary: `${company.name} is already linked to Zoho`,
      logId: null,
    }

  let match: ReturnType<typeof matchZohoContact> = null
  if (client) {
    const probes = [...company.domains.slice(0, 2), company.name]
    const seen = new Map<string, Awaited<ReturnType<ZohoClient['searchContacts']>>[number]>()
    for (const text of probes)
      for (const c of await client.searchContacts(text)) seen.set(c.contact_id, c)
    match = matchZohoContact(company, [...seen.values()])
  }
  if (match?.kind === 'ambiguous')
    return fail(
      `${company.name} matches ${match.zohoIds.length} Zoho contacts by ${match.level}; link it by hand`,
      payload
    )

  if (mode === 'dry_run') {
    const summary = !client
      ? `Dry run: contact ${company.name} built; Zoho not connected, so not checked against Zoho`
      : match
        ? `Dry run: would link ${company.name} to an existing Zoho contact (by ${match.kind})`
        : `Dry run: would create contact ${company.name}`
    return {
      status: 'dry_run',
      summary,
      logId: await log({
        object: 'contact',
        localType: 'company',
        localId: companyId,
        zohoId: match && 'zohoId' in match ? match.zohoId : null,
        summary,
        status: 'dry_run',
        payload,
      }),
    }
  }
  if (!client) return fail('Zoho Books is not connected.')
  if (client.readOnly) return fail('Zoho Books is connected read-only; pushes start at cutover.')
  const zohoId =
    match && 'zohoId' in match ? match.zohoId : (await client.createContact(payload)).contact_id
  await opsDb.$transaction([
    opsDb.company.update({ where: { id: companyId }, data: { zohoContactId: zohoId } }),
    opsDb.zohoObjectMap.upsert({
      where: { zohoModule_zohoId: { zohoModule: 'contacts', zohoId } },
      create: {
        opsType: 'company',
        opsId: companyId,
        zohoModule: 'contacts',
        zohoId,
        payloadHash: hashOf(payload),
      },
      update: {
        opsType: 'company',
        opsId: companyId,
        payloadHash: hashOf(payload),
        updatedAt: new Date(),
      },
    }),
  ])
  const summary = match
    ? `Linked ${company.name} to Zoho (by ${match.kind})`
    : `Created contact ${company.name}`
  return {
    status: 'done',
    summary,
    logId: await log({
      object: 'contact',
      localType: 'company',
      localId: companyId,
      zohoId,
      summary,
      status: 'done',
      payload,
    }),
  }
}

/** S21-T03: a failed push never blocks or reverses the send; it is a sync error for the Owner. */
export async function notifyPushFailed(
  input: { type: PushType; id: string },
  summary: string
): Promise<void> {
  await raiseNotification({
    event: 'sync_error',
    severity: 'warning',
    title: `Zoho ${input.type === 'estimate' ? 'estimate' : 'contact'} not pushed`,
    body: `${summary}. Settings › Integrations shows the log; push it again from there or fix it in Zoho.`,
    dedupeKey: `zoho:push:${input.type}:${input.id}`,
    actionUrl: '/settings/integrations',
    ...(input.type === 'estimate'
      ? { subjectType: 'quotation' as const, subjectId: input.id }
      : {}),
  })
}
