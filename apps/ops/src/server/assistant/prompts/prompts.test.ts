import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { buildSystem } from '@indus/ops-ai'
import * as classify from './classify-mail.v1'
import * as importClassify from './import-classify.v1'
import * as importCompany from './import-company.v1'
import * as importEnquiry from './import-enquiry.v1'
import * as clientPoCapture from './client-po-capture.v1'
import * as askOpenCopy from './ask-open-copy.v1'
import * as link from './link-mail.v1'
import * as ooo from './ooo-facts.v1'
import * as resend from './resend-alternate-contact.v1'
import * as translate from './translate-mail.v1'
import * as learn from './learn-preferences.v1'
import * as extract from './extract-lines.v1'
import * as extract2 from './extract-lines.v2'
import * as createEnquiry from './create-enquiry.v1'
import * as qualify from './qualify-enquiry.v1'
import * as recommendSources from './recommend-sources.v1'
import * as supplierSummary from './supplier-reliability-summary.v1'
import * as clientQuestions from './client-questions.v1'
import * as matchAnswers from './match-client-answers.v1'
import * as identifierCheck from './identifier-check.v1'
import * as identifierCheck2 from './identifier-check.v2'
import * as groupLines from './group-lines.v1'
import * as rfqOpener from './rfq-opener.v1'
import * as researchSweep from './research-sweep.v1'
import * as researchExtract from './research-extract.v1'
import * as decideEquivalent from './decide-equivalent.v1'
import * as supplierQuestions from './extract-supplier-questions.v1'
import * as answerFromEnquiry from './answer-from-enquiry.v1'
import * as relayQuestions from './relay-supplier-questions.v1'
import * as captureQuote from './capture-supplier-quote.v1'
import * as priceQuotation from './price-quotation.v1'
import * as tenderRequirements from './tender-requirements.v1'
import * as tenderQueryDraft from './tender-query-draft.v1'
import * as approvedMakesCheck from './approved-makes-check.v1'
import * as reportInsights from './report-insights.v1'

/**
 * Prompts are versioned code (CLAUDE.md §9.9): the text of a released version never changes. A different
 * hash means the prompt changed: write `<action>.v<N+1>.ts`, run the evals, and add its hash here instead
 * of editing this one.
 */
const RELEASED: Record<string, string> = {
  // S22-T03: #24 reads a client's PO.
  'client_po_capture@1': '7a47f34d972f8ed8e2bf8386e10a89b885da23752a64d718f49997d151fa7646',
  // S20-T02b: the history import (Message Batches).
  'import-classify@1': '4fafa833b2c214b1a77d17bf75eebca56dbd3bdf8cf72dc534ccf6941b5ca397',
  'import-company@1': '0823e21de0db7fbd69cd49b15e643d1f88be2071e6ac560238c5270cf8c8a21d',
  'import-enquiry@1': '83e69744c458954b81a24af28112d9777983742bbb0e51d742fbbc520526d906',
  'classify-mail@1': '56f0e99312ab29590dece15960ed655d4423c6a30da72cb03c666d562edd8618',
  'link-mail@1': '76299dfff606b322cf7fd0b38c57f0b253bcb378e33a12f4129d81070ec288f6',
  'ooo-facts@1': '9b74beb51e4f893173fff814005af47da9538020aaf52f976b97b8ed649baad9',
  'ask-open-copy@1': 'c1ecd114a5aa013ab041776c68d92d62888b816d4ac9dea5134dc9d55fe405dc',
  'resend-alternate-contact@1': '957e3f85e14a162c8d2629c19910472c96eac09fe6c987942d64cf4372e2ba2f',
  'translate-mail@1': 'd4643fce28d6c1c47ef3efe359c8f22bac64c411e8980d8c510d6dd5a3abf32c',
  'learn-preferences@1': '4af52fc51f3b22016858511e83ab0373a16a6938c1957b527790b6ddf3a280e6',
  'extract_lines@1': 'c7bcfaa0825753c1ccf7cafc5c7d4e175a1db84f368ac85e1e606bf6a4379438',
  // S09-T04: adds the issuer (letterhead) to the document facts; synthetic extract eval 48/48, USD 0.29.
  'extract_lines@2': 'e7ff1287395ce827fd83ef3251369f512a71b2eb500526357af011b16a3f65a4',
  'create_enquiry@1': '60f63da2c62d293f9b4c5ffe5ddfaf1983ea8e786b95f8f1d89eb4b3c0964ce7',
  // S09-T06: the quick read (board 167); synthetic eval suite `qualify`.
  'qualify_enquiry@1': 'e2f162af505e410093105421acb0062b4aaaa36ca308f362ce778dae4f92c3f1',
  // S10-T03: the supplier reliability paragraph (board 129); placeholders only, code fills every figure.
  'supplier_summary@1': 'bf680aa38230ab199f47ebb85bc5607da2351139340e94866ad737b0ac305054',
  // S09-T07: the questions before sourcing (#7) and the answers read against them (board 171).
  'client_questions@1': '5487a9618159a537e027244e76332c2177887103344b7f65fabf61aa5fea1f7a',
  'match_client_answers@1': '17a1d1728e12c381e2c27888064aa13b8195c1ad08b70816f2defb8da7754309',
  // S12-T01b: the model half of the identifier check; synthetic eval 120 cases, recall 100%, FP 0%, USD 0.18.
  // S12-T02: action #9, asked only when more than a fifth of the lines have no trade.
  'group_lines@1': 'f20f202095f0168da76d84827e806edb4b7c5c290934d867b612333891fdd05f',
  // S12-T04: the RFQ opener, from one page of the supplier's own site, with a verbatim quote.
  'rfq_opener@1': 'bbd28c88697d1b5fa6417c97822f0760aeeb985fa2453a9e6689def640db731e',
  'identifier_check@1': '16dbe68930dea5908bf914d57e7636666108106b454699fc81618988eb53d510',
  'identifier_check@2': '8ecf222aa9579719238587368908e91246cb0f12dbff627f2462c847590d4756',
  // S13-T01: one research sweep (Opus, web search + fetch, note_candidate) and its structured pass (Sonnet).
  'research_sweep@1': '8a7749c1fe2ec09a16da2d4f717edec7a45ceb022254e0b07972defd2362476a',
  'research_extract@1': '5158fbd116626506e9197be208e71b4b20ccfe4f9e29d6f83fbe013792952002',
  // S13-T06: the equivalents question (board 125); the model lists, code suggests.
  'decide_equivalent@1': '2fafc071c4d1d2093b1e75956bdf4564410e9dabc3cdd16cf19fa85835891ccb',
  // S14-T05: supplier questions read from an RFQ reply (board 64), and an answer the enquiry already holds.
  'extract_supplier_questions@1':
    '44b6c618197fb8fc3986ae8f79bf3f067124c7f6718388936a08c7a478d23a71',
  'answer_from_enquiry@1': 'c9db2f131369a6073ea9ec357f6f60ce7e18b4e74feca5aa3978a79a830dd41a',
  // S14-T06: #14, supplier questions rewritten for the client (board 108); never sees a supplier's identity.
  'relay_supplier_questions@1': '23e0a318f191df8526b824310135e590a31095e3735220161852f79bc2f7f6ec',
  // S15-T01a: #17, a supplier reply read into printed values with verbatim quotes; code parses every number.
  'capture_supplier_quote@1': '5fda928a2cc5457adef41e6b46c05fa24c8a2c3be07c2818367e3a623167ce0a',
  // S16-T04: #18, a pick and a reason per line among code-ranked candidates; placeholders only.
  'recommend_sources@1': 'c9ad2864dccdbc66c3e26124a45658da0f5d1a4cb46e51c5eba1206ce29b8bc4',
  // S17-T02: #19, one paragraph and a reason per line for code-computed prices; placeholders only.
  'price_quotation@1': '131af33a29ad23241d6845d37e8c953111f396444e88e3dd9abc45256d8322b9',
  // S32-T02: tender requirements with verbatim quotes; synthetic eval 17/17, pages 100%, quotes 100%, USD 0.12.
  // S32-T03: a TQ in the buyer's frame; the model never sees who asked. Synthetic eval 5/5, USD 0.01.
  'tender_query_draft@1': 'f9f5f8819a29e44d6e373887f39a9f4af9c3947c17376c7e879c3397eeb8ac34',
  // S32-T04: commodity mapping for the approved-make check (Haiku); synthetic eval 6/6, USD 0.0002.
  'approved_makes_check@1': '8f3c43a13e6ea2dc56c8c5a963cb9c0b8615455310cac93c010a2549d94d58ba',
  'tender_requirements@1': '48171e110fb19dc948a191e5379b6f95c475613f4e8d882d33af60187457c39d',
  // S33-T03: narrates computed report facts with citations (Sonnet, low effort).
  'report_insights@1': '4593bd564a1c34b1ba7bdfd567fc90d95b399a39217499ab0615eaf8dbef653f',
}

describe('released prompts are byte-stable', () => {
  it.each([
    classify,
    link,
    ooo,
    askOpenCopy,
    resend,
    translate,
    learn,
    extract,
    extract2,
    createEnquiry,
    qualify,
    supplierSummary,
    clientQuestions,
    matchAnswers,
    identifierCheck,
    identifierCheck2,
    groupLines,
    rfqOpener,
    researchSweep,
    researchExtract,
    decideEquivalent,
    supplierQuestions,
    answerFromEnquiry,
    relayQuestions,
    captureQuote,
    recommendSources,
    priceQuotation,
    importClassify,
    importCompany,
    importEnquiry,
    clientPoCapture,
    tenderRequirements,
    tenderQueryDraft,
    approvedMakesCheck,
    reportInsights,
  ])('$PROMPT_VERSION', (m) => {
    const hash = createHash('sha256').update(JSON.stringify(m.SYSTEM_PARTS)).digest('hex')
    expect(hash).toBe(RELEASED[m.PROMPT_VERSION])
    // and cacheable: no timestamps or ids in system text, one 1 h breakpoint on the last part
    const blocks = buildSystem(m.SYSTEM_PARTS)
    expect(blocks.at(-1)?.cache_control).toEqual({ type: 'ephemeral', ttl: '1h' })
  })

  it('the user turn carries the per-message values, not the system', () => {
    const u = classify.classifyUser({
      today: 'Tuesday, 24 November 2026',
      mailboxRole: 'client',
      senderRole: 'client',
      senderCompany: 'Sample Client LLC',
      previousClass: null,
      referenceFound: null,
      from: 'buyer@client.example',
      to: ['sales@example.test'],
      cc: [],
      subject: 'RFQ',
      newText: 'Please quote',
      attachments: [],
    })
    expect(u).toContain('Today: Tuesday, 24 November 2026')
    // the company's name is not passed to the model, only that it is known
    expect(u).not.toContain('Sample Client LLC')
  })
})
