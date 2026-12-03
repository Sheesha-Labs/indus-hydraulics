import { describe, expect, it } from 'vitest'
import {
  certificateSentence,
  certificatesOk,
  checkCertificates,
  defaultCertificateRequirements,
} from './certificates'

const poLines = [
  { position: 1, qty: 4, grade: 'A105' },
  { position: 2, qty: 6, grade: 'F316L' },
]
const reqs = defaultCertificateRequirements(poLines)

describe('checkCertificates', () => {
  it('passes when sets, heats and grade all agree', () => {
    const r = checkCertificates({
      poLines,
      requirements: reqs,
      packingListHeats: ['H 1001', 'h2002'],
      certificates: [
        {
          documentId: 'd1',
          kind: 'mill_test_certificate',
          heats: ['H1001'],
          linePosition: 1,
          setsCovered: 4,
          grade: 'a-105',
        },
        {
          documentId: 'd2',
          kind: 'mill_test_certificate',
          heats: ['H2002'],
          linePosition: 2,
          setsCovered: 6,
          grade: 'F316L',
        },
      ],
    })
    expect(r.map((c) => [c.against, c.checkResult, c.ok])).toEqual([
      ['Line 1', 'Covers 4 of 4 sets · Heat nos match PL', true],
      ['Line 2', 'Covers 6 of 6 sets · Heat nos match PL', true],
    ])
    expect(certificatesOk(r)).toBe(true)
    expect(certificateSentence(r)).toBe('Checked 2 MTCs against the ITP; all ok.')
  })

  it('short sets, a stray heat, a wrong grade and a missing certificate each fail', () => {
    const r = checkCertificates({
      poLines,
      requirements: [
        ...reqs,
        { kind: 'certificate_of_origin', linePosition: null, dueAt: '2026-12-20' },
      ],
      packingListHeats: ['H1001'],
      certificates: [
        {
          kind: 'mill_test_certificate',
          heats: ['H1001'],
          linePosition: 1,
          setsCovered: 4,
          grade: 'A350',
        },
        {
          kind: 'mill_test_certificate',
          heats: ['H9'],
          linePosition: 2,
          setsCovered: 5,
          grade: null,
        },
      ],
    })
    expect(r.map((c) => c.checkResult)).toEqual([
      'Grade A350 where the PO says A105',
      'Covers 5 of 6 sets · Heat H9 not on the packing list',
      'Not received',
    ])
    expect(r[2]).toMatchObject({
      status: 'missing',
      against: 'Whole PO',
      dueAt: '2026-12-20',
      documentId: null,
    })
    expect(certificatesOk(r)).toBe(false)
    expect(certificatesOk([{ ok: null, status: 'not_applicable' }])).toBe(true)
    expect(certificateSentence(r)).toBe(
      'Checked 2 MTCs against the ITP; line 1 grade A350 where the PO says A105; line 2 covers 5 of 6 sets · Heat H9 not on the packing list; whole po not received.'
    )
  })

  it('without a packing list the heats are not judged; an MTC without heats fails; other kinds just arrive', () => {
    const r = checkCertificates({
      poLines,
      packingListHeats: null,
      requirements: [
        { kind: 'mill_test_certificate', linePosition: 1 },
        { kind: 'mill_test_certificate', linePosition: 2 },
        { kind: 'test_report', linePosition: null },
      ],
      certificates: [
        {
          kind: 'mill_test_certificate',
          heats: ['H1'],
          linePosition: 1,
          setsCovered: null,
          grade: null,
        },
        {
          kind: 'mill_test_certificate',
          heats: [],
          linePosition: 2,
          setsCovered: null,
          grade: null,
        },
        { kind: 'test_report', heats: [], linePosition: null, setsCovered: null, grade: null },
      ],
    })
    expect(r.map((c) => [c.checkResult, c.ok])).toEqual([
      ['Received', true],
      ['No heat number on the certificate', false],
      ['Received', true],
    ])
    expect(certificateSentence([])).toBe('No certificate received yet; all ok.')
    expect(certificateSentence(r.slice(2))).toBe('Checked 1 Test report against the ITP; all ok.')
  })
})
