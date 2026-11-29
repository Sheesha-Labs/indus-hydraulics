import * as fc from 'fast-check'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  buildClientDenyList,
  buildSupplierFactsDenyList,
  costVariants,
  FUZZY_THRESHOLD,
  htmlToScannable,
  scanFileName,
  scanHtml,
  scanImageExif,
  scanOfficeMeta,
  scanPdfMeta,
  scanQuery,
  scanSurface,
  type IdentityTerm,
} from '.'
import { canonicalOutboundContent, outboundContentHash } from './content-hash'
import { foldHomoglyphs, HOMOGLYPHS, skeleton } from './homoglyphs'
import {
  compactForMatch,
  digitsOnly,
  levenshtein,
  matchTokens,
  nameSimilarity,
  normaliseIdentity,
  tokenWindows,
} from './normalise'
import { runDeterministicCheck } from './run'

/**
 * The deterministic identifier check (S12-T01a). Invented, neutral facts only: Sample Client LLC, its domain
 * sampleclient.example, a +971 4 000 0000 phone, reference SC/PR-0001, a site, a vessel and a project.
 */
const CLIENT = buildClientDenyList({
  companyName: 'Sample Client LLC',
  aliases: ['Samplico'],
  domains: ['sampleclient.example'],
  emails: ['jordan.reyes@sampleclient.example', 'procurement@sampleclient.example'],
  contactNames: ['Jordan Reyes'],
  phones: ['+971 4 000 0000'],
  clientRefs: ['SC/PR-0001'],
  clientPartNos: ['SC-ITEM-77821'],
  sites: ['Example Refinery Site'],
  vessels: ['MV Northern Example'],
  projects: ['Project Bluewater'],
  enquiryRef: 'ENQ-2026-0444',
})

const SUPPLIER = buildSupplierFactsDenyList({
  suppliers: [
    {
      name: 'Example Bearing Co',
      aliases: ['Exbear'],
      domains: ['examplebearing.example'],
      emails: ['quotes@examplebearing.example', 'mika.tanaka@examplebearing.example'],
      contactNames: ['Mika Tanaka'],
    },
  ],
  supplierRefs: ['EB-Q-55120'],
  rfqRefs: ['IH-RFQ-2611-P04'],
  costs: [{ amount: '1690.5', currency: 'USD' }],
  margins: ['18%'],
  internalNotes: ['Slow to reply in summer. Ask for the stock list first.'],
})

const kindsIn = (text: string, deny: readonly IdentityTerm[] = CLIENT) =>
  scanSurface(text, deny, 'body_text').map((f) => f.kind)
const termsIn = (text: string, deny: readonly IdentityTerm[] = CLIENT) =>
  scanSurface(text, deny, 'body_text').map((f) => f.term)
const matchIn = (text: string, term: string, deny: readonly IdentityTerm[] = CLIENT) =>
  scanSurface(text, deny, 'body_text').find((f) => f.term === term)?.match

describe('normalisation', () => {
  it.each([
    ['Ｓａｍｐｌｅ', 'sample'],
    ['Sämple', 'sample'],
    ['Sаmple', 'sample'],
    ['S​ample', 'sample'],
    ['SC/PR-0001', 'sc pr 0001'],
    ['  Sample\n\tClient  ', 'sample client'],
    ['Ångström', 'angstrom'],
  ])('%j → %j', (input, out) => {
    expect(normaliseIdentity(input)).toBe(out)
  })

  it('joins letter-spaced runs of three or more letters', () => {
    expect(matchTokens('s a m p l e client')).toEqual(['sample', 'client'])
    expect(matchTokens('a b client')).toEqual(['a', 'b', 'client'])
    expect(matchTokens('')).toEqual([])
  })

  it('windows, digits, compact, distance', () => {
    expect(tokenWindows(['a', 'b', 'c'], 2)).toEqual([
      ['a', 'b'],
      ['b', 'c'],
    ])
    expect(digitsOnly('+971 (4) 000-0000')).toBe('97140000000')
    expect(compactForMatch('SC/PR-0001')).toBe('scpr0001')
    expect(levenshtein('kitten', 'sitting')).toBe(3)
    expect(levenshtein('reyes', 'reyse')).toBe(1)
    expect(levenshtein('', 'ab')).toBe(2)
    expect(levenshtein('ab', '')).toBe(2)
    expect(nameSimilarity('', '')).toBe(1)
  })

  it('folds look-alikes; the skeleton maps rn→m, 0→o, 1/i→l', () => {
    expect(Object.keys(HOMOGLYPHS).length).toBeGreaterThanOrEqual(40)
    expect(foldHomoglyphs('ѕаmрlе')).toBe('sample')
    expect(skeleton('sarnple')).toBe('sample'.replace('i', 'l'))
    expect(skeleton('c1ient')).toBe(skeleton('client'))
    expect(skeleton('s0lid')).toBe('solld')
  })
})

describe('client deny list', () => {
  it('builds every way the client can be named, and skips generic words and short terms', () => {
    const terms = CLIENT.map((t) => `${t.kind}:${t.term}`)
    expect(terms).toContain('company_name:Sample Client LLC')
    expect(terms).toContain('company_name:sample')
    expect(terms).toContain('domain:sampleclient.example')
    expect(terms).toContain('domain:sampleclient')
    expect(terms).toContain('email:jordan.reyes')
    expect(terms).not.toContain('email:procurement')
    expect(terms).toContain('phone:+971 4 000 0000')
    expect(terms).toContain('enquiry_ref:ENQ-2026-0444')
    const extra = buildClientDenyList({
      companyName: 'XY',
      aliases: ['Trading', 'LLC'],
      phones: ['12345'],
      domains: ['https://www.other.example/path'],
    })
    expect(extra.map((t) => t.term)).toEqual(['other.example', 'other'])
  })

  it('never lists the same term twice for one kind', () => {
    const d = buildClientDenyList({ companyName: 'Sample Client', aliases: ['SAMPLE CLIENT'] })
    expect(d.filter((t) => t.kind === 'company_name')).toHaveLength(2)
  })
})

describe('client identifiers in supplier-bound text', () => {
  it.each<[string, string, string]>([
    ['company name, exact', 'We supply Sample Client LLC with valves.', 'company_name'],
    ['company name without the suffix', 'Our customer Sample Client needs it.', 'company_name'],
    ['company name, upper case', 'FOR SAMPLE CLIENT LLC', 'company_name'],
    ['company name, accented', 'for Sämple Clïent', 'company_name'],
    ['company name, Cyrillic а and е', 'for Sаmplе Client', 'company_name'],
    ['company name, zero-width inside', 'for Sam​ple Client', 'company_name'],
    ['company name, letter-spaced', 'for S a m p l e Client', 'company_name'],
    ['company name, split across a line', 'for Sample\nClient', 'company_name'],
    ['company name, full-width', 'for Ｓａｍｐｌｅ Ｃｌｉｅｎｔ', 'company_name'],
    ['first word alone', 'Sample needs the valves', 'company_name'],
    ['alias', 'Samplico would like a price', 'alias'],
    ['domain in prose', 'see sampleclient.example for details', 'domain'],
    ['domain in a URL', 'https://www.sampleclient.example/rfq', 'domain'],
    ['domain label alone', 'the sampleclient portal', 'domain'],
    ['email', 'write to jordan.reyes@sampleclient.example', 'email'],
    ['email local part alone', 'ask jordan.reyes', 'email'],
    ['contact name', 'Jordan Reyes asked for this', 'contact_name'],
    ['contact name, typo', 'Jordan Reyse asked', 'contact_name'],
    ['phone +971', 'call +971 4 000 0000', 'phone'],
    ['phone 00971', 'call 00971-4-000-0000', 'phone'],
    ['phone local 04', 'call 04-000 0000', 'phone'],
    ['phone spaced', 'call 0 4 0 0 0 0 0 0 0', 'phone'],
    ['client ref with slash', 'their ref SC/PR-0001', 'client_ref'],
    ['client ref with dots', 'their ref SC.PR.0001', 'client_ref'],
    ['client ref compact', 'their ref SCPR0001', 'client_ref'],
    ['client ref slashes', 'their ref SC/PR/0001', 'client_ref'],
    ['client part number', 'item SC-ITEM-77821', 'client_part_no'],
    ['client part number compact', 'item SCITEM77821', 'client_part_no'],
    ['site', 'deliver to Example Refinery Site', 'site'],
    ['site, upper case', 'DELIVER TO EXAMPLE REFINERY SITE', 'site'],
    ['vessel', 'for MV Northern Example', 'vessel'],
    ['project', 'for Project Bluewater', 'project'],
    ['enquiry ref', 'our ENQ-2026-0444', 'enquiry_ref'],
    ['enquiry ref compact', 'our ENQ20260444', 'enquiry_ref'],
  ])('%s', (_label, text, kind) => {
    expect(kindsIn(text)).toContain(kind)
  })

  it.each([
    'We are unable to offer the items requested.',
    'Please quote 4 ball valves, 2 inch, class 300.',
    'Samples are available on request.',
    'Our trading company in Dubai.',
    'The client needs it soon.',
    'Phone 1234',
    'Ref SC/PR-0002 is another one',
    'Sampled at the plant.',
    'Exampled refinery steps',
  ])('clean: %j', (text) => {
    expect(termsIn(text)).toEqual([])
  })

  it('reports how each hit was made', () => {
    expect(matchIn('Sample Client LLC', 'Sample Client LLC')).toBe('exact')
    expect(matchIn('Sample Client', 'Sample Client LLC')).toBe('ngram')
    expect(matchIn('Sаmple Client LLC', 'Sample Client LLC')).toBe('homoglyph')
    expect(matchIn('Sarnple Client', 'Sample Client LLC')).toBe('homoglyph')
    expect(matchIn('call 04-000 0000', '+971 4 000 0000')).toBe('digits')
    expect(matchIn('ref SCPR0001', 'SC/PR-0001')).toBe('digits')
    expect(matchIn('Jordan Reyse', 'Jordan Reyes')).toBe('fuzzy')
  })

  it('fuzzy: a hit at 0.9 similarity, a miss below it', () => {
    const deny: IdentityTerm[] = [{ term: 'Bluewaterline', kind: 'project' }]
    // 13 letters: one edit = 0.923 (hit); two edits = 0.846 (miss).
    expect(scanSurface('the Bluewaterlins job', deny, 'body_text')).toHaveLength(1)
    expect(scanSurface('the Bluewatorlins job', deny, 'body_text')).toHaveLength(0)
    expect(FUZZY_THRESHOLD).toBe(0.9)
  })

  it('a three-letter name is matched exactly, never fuzzily', () => {
    const deny: IdentityTerm[] = [{ term: 'Zqx', kind: 'company_name' }]
    expect(scanSurface('for Zqx today', deny, 'body_text')).toHaveLength(1)
    expect(scanSurface('for Zqy today', deny, 'body_text')).toHaveLength(0)
  })

  it('a stop-word-only overlap is not a hit', () => {
    const deny = buildClientDenyList({ companyName: 'Northwind Trading LLC' })
    expect(scanSurface('Example Trading LLC quoted', deny, 'body_text')).toEqual([])
  })

  it('a domain inside a longer host is not that domain', () => {
    const deny: IdentityTerm[] = [{ term: 'client.example', kind: 'domain', minFuzzyLen: 0 }]
    expect(scanSurface('see otherclient.example.org', deny, 'body_text')).toEqual([])
    expect(scanSurface('see client.example.', deny, 'body_text')).toHaveLength(1)
  })

  it('gives an excerpt of the text around the hit', () => {
    const [f] = scanSurface('Please quote for Sample Client LLC by Friday', CLIENT, 'body_text')
    expect(f!.excerpt).toContain('sample client llc')
    expect(f!.excerpt.length).toBeLessThanOrEqual(60)
  })

  it('empty text or an empty list finds nothing', () => {
    expect(scanSurface('', CLIENT, 'body_text')).toEqual([])
    expect(scanSurface(null, CLIENT, 'body_text')).toEqual([])
    expect(scanSurface('Sample Client', [], 'body_text')).toEqual([])
  })
})

describe('HTML, file names, queries and metadata', () => {
  it('scans visible HTML text and the attributes a reader sees', () => {
    expect(scanHtml('<p>For <b>Sample</b> Client</p>', CLIENT).map((f) => f.kind)).toContain(
      'company_name'
    )
    expect(
      scanHtml('<a href="https://sampleclient.example/x">link</a>', CLIENT).map((f) => f.kind)
    ).toContain('domain')
    expect(scanHtml('<img alt="Jordan Reyes" src="x.png">', CLIENT).map((f) => f.kind)).toContain(
      'contact_name'
    )
    expect(scanHtml('<span data-client="Samplico">x</span>', CLIENT).map((f) => f.kind)).toContain(
      'alias'
    )
    expect(scanHtml('<p>Sample&nbsp;Client &amp; co</p>', CLIENT)).not.toEqual([])
    expect(htmlToScannable('<p>&#x53;ample &#67;lient</p><script>x</script>')).toContain(
      'Sample Client'
    )
    expect(htmlToScannable('&unknown; &#xZZ;')).toContain('&unknown;')
    expect(scanHtml(null, CLIENT)).toEqual([])
  })

  it('splits file names on _ - . and camelCase', () => {
    expect(scanFileName('SampleClient_datasheet_v2.pdf', CLIENT).map((f) => f.kind)).toContain(
      'company_name'
    )
    expect(scanFileName('SCPR0001-drawing.pdf', CLIENT).map((f) => f.kind)).toContain('client_ref')
    expect(scanFileName('datasheet_v2.pdf', CLIENT)).toEqual([])
    expect(scanFileName('SampleClient.pdf', CLIENT)[0]!.where).toBe('file_name')
  })

  it('scans a research query', () => {
    expect(scanQuery('ball valve stockist Example Refinery Site', CLIENT)[0]!.where).toBe('query')
    expect(scanQuery('ball valve stockist Dubai', CLIENT)).toEqual([])
  })

  it('scans PDF Info and XMP, Office properties and EXIF', () => {
    expect(scanPdfMeta({ author: 'Jordan Reyes' }, CLIENT)[0]!.where).toBe('pdf_meta')
    expect(
      scanPdfMeta(
        {
          xmp: '<x:xmpmeta><dc:creator pdf:Company="Sample Client LLC">x</dc:creator></x:xmpmeta>',
        },
        CLIENT
      ).map((f) => f.kind)
    ).toContain('company_name')
    expect(scanPdfMeta({ title: 'Valve datasheet' }, CLIENT)).toEqual([])
    expect(scanOfficeMeta({ Company: 'Samplico', Manager: '' }, CLIENT)[0]!.where).toBe(
      'office_meta'
    )
    expect(scanOfficeMeta({ 'custom:Project': 'Project Bluewater' }, CLIENT)[0]!.kind).toBe(
      'project'
    )
    expect(scanImageExif({ Artist: 'Jordan Reyes' }, CLIENT)[0]!.where).toBe('image_exif')
  })
})

describe('supplier identifiers in client-bound text', () => {
  it.each<[string, string, string]>([
    ['supplier name', 'Example Bearing Co can deliver', 'supplier_name'],
    ['supplier first word', 'Example quoted', 'supplier_name'],
    ['supplier alias', 'Exbear quoted', 'supplier_name'],
    ['supplier contact', 'Mika Tanaka confirmed', 'supplier_name'],
    ['supplier domain', 'see examplebearing.example', 'supplier_domain'],
    ['supplier email', 'from quotes@examplebearing.example', 'supplier_email'],
    ['supplier email local part', 'from mika.tanaka', 'supplier_email'],
    ['supplier quote ref', 'their quote EB-Q-55120', 'supplier_ref'],
    ['supplier quote ref compact', 'their quote EBQ55120', 'supplier_ref'],
    ['RFQ ref', 'our IH-RFQ-2611-P04', 'rfq_ref'],
    ['cost, grouped', 'they asked 1,690.50 for it', 'cost'],
    ['cost, with currency', 'they asked USD 1690.50', 'cost'],
    ['cost, short form', 'they asked 1690.5', 'cost'],
    ['internal note', 'Note: slow to reply in summer.', 'internal_note'],
  ])('%s', (_label, text, kind) => {
    expect(kindsIn(text, SUPPLIER)).toContain(kind)
  })

  it('cost variants and the small-amount floor', () => {
    expect(costVariants('1690.5', 'usd')).toEqual([
      '1,690.50',
      'USD 1,690.50',
      '1690.50',
      'USD 1690.50',
      '1690.5',
      'USD 1690.5',
    ])
    expect(costVariants('2000', 'AED')).toContain('2,000')
    const small = buildSupplierFactsDenyList({ costs: [{ amount: '12', currency: 'USD' }] })
    expect(small).toEqual([])
  })

  it('a quotation that states no supplier detail is clean', () => {
    expect(
      termsIn('Please find our quotation for 4 ball valves, delivery 3 weeks.', SUPPLIER)
    ).toEqual([])
  })
})

describe('runDeterministicCheck', () => {
  it('scans every surface and says what it scanned', () => {
    const r = runDeterministicCheck({
      direction: 'to_supplier',
      deny: CLIENT,
      surfaces: {
        subject: 'RFQ IH-RFQ-2611-P04 — Valves',
        bodyText: 'Please quote.',
        bodyHtml: '<p>Please quote.</p>',
        to: ['quotes@examplebearing.example'],
        cc: ['sales@indus.example'],
        query: 'valve stockist',
        attachments: [
          {
            fileName: 'IH-RFQ-2611-P04.pdf',
            text: 'Line 1',
            pdfMeta: { title: 'IH-RFQ-2611-P04' },
            officeMeta: { Company: '' },
            exif: { Artist: '' },
          },
        ],
      },
    })
    expect(r.passed).toBe(true)
    expect(r.checkVersion).toBe('identity-det@1')
    expect(r.scanned.map((s) => s.surface).sort()).toEqual(
      [
        'attachment_text',
        'body_html',
        'body_text',
        'cc',
        'file_name',
        'image_exif',
        'office_meta',
        'pdf_meta',
        'query',
        'subject',
        'to',
      ].sort()
    )
  })

  it('fails on a client contact in Cc, a name in an attachment and its file name', () => {
    const r = runDeterministicCheck({
      direction: 'to_supplier',
      deny: CLIENT,
      surfaces: {
        subject: 'RFQ',
        cc: ['jordan.reyes@sampleclient.example'],
        attachments: [{ fileName: 'SampleClient_spec.pdf', text: 'For Example Refinery Site' }],
      },
    })
    expect(r.passed).toBe(false)
    expect([...new Set(r.findings.map((f) => f.where))].sort()).toEqual([
      'attachment_text',
      'cc',
      'file_name',
    ])
  })

  it('an empty message passes and scans nothing', () => {
    const r = runDeterministicCheck({ direction: 'query', deny: CLIENT, surfaces: {} })
    expect(r).toMatchObject({ passed: true, findings: [], scanned: [] })
  })

  it('refuses a malformed surface object', () => {
    expect(() =>
      runDeterministicCheck({
        direction: 'to_supplier',
        deny: CLIENT,
        surfaces: { body: 'x' } as never,
      })
    ).toThrow()
  })
})

describe('outboundContentHash', () => {
  const sha = (s: string) => createHash('sha256').update(s).digest('hex')
  const A = 'a'.repeat(64)
  const B = 'b'.repeat(64)
  const base = {
    subject: 'RFQ',
    bodyText: 'Please quote',
    bodyHtml: '<p>Please quote</p>',
    to: ['X@Example.example', 'y@example.example'],
    cc: [],
    attachments: [
      { fileName: 'b.pdf', sha256: B },
      { fileName: 'a.pdf', sha256: A },
    ],
  }

  it('is stable under attachment order, address order and case', () => {
    const h = outboundContentHash(base, sha)
    expect(
      outboundContentHash(
        {
          ...base,
          to: ['y@example.example', 'x@example.example '],
          attachments: [...base.attachments].reverse(),
        },
        sha
      )
    ).toBe(h)
    expect(h).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes with one character of the body, a Cc or an attachment', () => {
    const h = outboundContentHash(base, sha)
    expect(outboundContentHash({ ...base, bodyText: 'Please quote.' }, sha)).not.toBe(h)
    expect(outboundContentHash({ ...base, cc: ['z@example.example'] }, sha)).not.toBe(h)
    expect(
      outboundContentHash({ ...base, attachments: [{ fileName: 'a.pdf', sha256: B }] }, sha)
    ).not.toBe(h)
  })

  it('treats a missing body as empty and sorts same-named files by hash', () => {
    const c = canonicalOutboundContent({
      ...base,
      bodyHtml: null,
      attachments: [
        { fileName: 'a.pdf', sha256: B },
        { fileName: 'a.pdf', sha256: A },
      ],
    })
    expect(c).toContain(`["a.pdf","${A}"],["a.pdf","${B}"]`)
    expect(c).toContain('["bodyHtml",""]')
  })
})

describe('property: an inserted deny term is always found', () => {
  const cyr: Record<string, string> = { a: 'а', e: 'е', o: 'о', c: 'с', p: 'р' }
  const transforms: Array<(s: string) => string> = [
    (s) => s,
    (s) => s.toUpperCase(),
    (s) => s.replace(/[aeocp]/, (c) => cyr[c]!),
    (s) => s.replace(/(\w)(\w)/, '$1​$2'),
    (s) => s.replace(/ /g, '\n'),
    (s) => s.replace(/ /g, '  '),
    (s) =>
      s
        .normalize('NFKC')
        .replace(/[A-Za-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)),
  ]
  const names = [
    'Sample Client LLC',
    'Example Refinery Site',
    'Project Bluewater',
    'Jordan Reyes',
    'Samplico',
  ]
  const filler = fc.array(
    fc.constantFrom('please', 'quote', 'valves', '2', 'inch', 'by', 'friday', 'for', 'the'),
    {
      maxLength: 12,
    }
  )

  it('under every transformation, anywhere in random text', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...names),
        fc.integer({ min: 0, max: transforms.length - 1 }),
        fc.integer({ min: 0, max: transforms.length - 1 }),
        filler,
        filler,
        (name, t1, t2, before, after) => {
          const term = transforms[t2]!(transforms[t1]!(name))
          const text = `${before.join(' ')} ${term} ${after.join(' ')}`
          const found = scanSurface(text, CLIENT, 'body_text')
          return found.length > 0
        }
      ),
      { numRuns: 400 }
    )
  })
})

describe('addresses and other clients', () => {
  it('To and Cc match only addresses and domains, never a name word', () => {
    const r = runDeterministicCheck({
      direction: 'to_supplier',
      deny: CLIENT,
      surfaces: { to: ['sales@sample-seiki.example'], cc: ['jordan.reyes@sampleclient.example'] },
    })
    expect(r.findings.every((f) => f.where === 'cc')).toBe(true)
    expect([...new Set(r.findings.map((f) => f.kind))].sort()).toEqual(['domain', 'email'])
  })

  it("another client's first word is not a term", () => {
    const other = buildClientDenyList(
      { companyName: 'Northwind Offshore WLL' },
      { firstWord: false }
    )
    expect(other.map((t) => t.term)).toEqual(['Northwind Offshore WLL'])
    expect(
      buildClientDenyList(
        { companyName: 'Northwind Offshore WLL', aliases: ['NOS Marine'] },
        { firstWord: false }
      ).map((t) => t.term)
    ).toEqual(['Northwind Offshore WLL', 'NOS Marine'])
  })
})
