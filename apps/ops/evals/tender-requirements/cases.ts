/**
 * Synthetic tender documents for the tender_requirements suite (S32-T02). Neutral buyer ("Sample Buyer Co"),
 * fictional tender refs and makes. Each case is rendered at eval time (a PDF with a text layer, a scanned page,
 * an XLSX schedule); nothing generated is committed.
 */
export interface Expected {
  /** Categories that count as right for this demand. */
  categories: readonly string[]
  match: RegExp
  /** 1-based page for PDFs and images; omitted for a spreadsheet. */
  page?: number
}

export interface TenderCase {
  id: string
  format: 'pdf' | 'scan' | 'xlsx'
  filename: string
  /** Lines per page (pdf, scan) or rows (xlsx: one page, cells split on " | "). */
  pages: string[][]
  expected: Expected[]
}

export const TENDER_CASES: TenderCase[] = [
  {
    id: 'main-itb',
    format: 'pdf',
    filename: 'ITB TND-TEST-001.pdf',
    pages: [
      [
        'SAMPLE BUYER CO - INVITATION TO BID',
        'Tender No. TND/TEST/001 - Supply of rig spares',
        'Bid closing: Thursday 20 November 2025 at 12:00 hours GST.',
        'Bidders are invited to submit sealed bids for the items in the Schedule of Requirements.',
        'The Company reserves the right to accept or reject any bid.',
      ],
      [
        'SECTION 2 - INSTRUCTIONS TO BIDDERS',
        '2.1 Bidders shall submit the priced schedule in the Annex C format without alteration.',
        '2.2 Bids shall remain valid for 90 days from the bid closing date.',
        '2.3 All prices shall be quoted in UAE Dirhams (AED), excluding VAT.',
        '2.4 A bid bond of 2% of the bid value is not required for this tender.',
        '2.5 Delivery terms: DAP Company warehouse, Abu Dhabi.',
      ],
      [
        'SECTION 3 - SUBMISSION AND QUALIFICATION',
        '3.1 The bid shall be submitted through the procurement portal as one merged PDF and the Excel schedule.',
        '3.2 Bidders shall attach a valid trade licence and VAT registration certificate.',
        '3.3 Bidders shall provide three past performance letters from oil and gas clients.',
        '3.4 Late bids will not be considered.',
      ],
    ],
    expected: [
      { categories: ['commercial', 'submission'], match: /annex c|priced schedule/i, page: 2 },
      { categories: ['commercial'], match: /valid.*90|90.*valid/i, page: 2 },
      { categories: ['commercial'], match: /aed|dirham/i, page: 2 },
      { categories: ['commercial'], match: /dap|delivery/i, page: 2 },
      { categories: ['submission'], match: /portal|merged pdf/i, page: 3 },
      { categories: ['other'], match: /trade licen[cs]e/i, page: 3 },
      { categories: ['other'], match: /vat/i, page: 3 },
      { categories: ['other'], match: /past performance/i, page: 3 },
    ],
  },
  {
    id: 'annex-b-technical',
    format: 'pdf',
    filename: 'Annex B Technical.pdf',
    pages: [
      [
        'ANNEX B - TECHNICAL REQUIREMENTS',
        'B.1 Wellhead parts shall be manufactured to API 6A, PSL 2, with the API monogram.',
        'B.2 Bidders shall hold a valid ISO 9001 quality management certificate.',
      ],
      [
        'B.3 Bearings shall be supplied with EN 10204 3.1 mill test certificates.',
        'B.4 Electrical items for hazardous areas shall carry ATEX Zone 1 certification.',
      ],
    ],
    expected: [
      { categories: ['technical'], match: /api 6a/i, page: 1 },
      { categories: ['other', 'technical'], match: /iso 9001/i, page: 1 },
      { categories: ['technical'], match: /10204|mill test/i, page: 2 },
      { categories: ['technical'], match: /atex/i, page: 2 },
    ],
  },
  {
    id: 'annex-d-makes',
    format: 'pdf',
    filename: 'Annex D Approved Makes.pdf',
    pages: [
      [
        'ANNEX D - APPROVED MAKES',
        'Only the following makes will be accepted. Offers of other makes will be rejected.',
        'Bearings: Alpha Bearing Works, Brightline Rolling, Cobalt Precision',
        'Limit switches: Delta Controls Works, Eastgate Switchgear',
      ],
    ],
    expected: [
      { categories: ['approved_makes'], match: /bearing/i, page: 1 },
      { categories: ['approved_makes'], match: /switch/i, page: 1 },
    ],
  },
  {
    id: 'forms',
    format: 'pdf',
    filename: 'Tender Forms.pdf',
    pages: [
      [
        'FORM F-3 - BIDDER DECLARATION',
        'The bidder shall complete, sign and stamp this declaration and include it in the bid.',
      ],
      [
        'FORM F-7 - LOCAL CONTENT',
        'To be completed only by bidders offering goods manufactured in the UAE.',
      ],
    ],
    expected: [{ categories: ['form'], match: /f-3|declaration/i, page: 1 }],
  },
  {
    id: 'scanned-form',
    format: 'scan',
    filename: 'Form F-5 scan.jpg',
    pages: [
      [
        'FORM F-5 - POWER OF ATTORNEY',
        'The bidder shall submit a notarised power of attorney',
        'for the person signing the bid.',
      ],
    ],
    expected: [{ categories: ['form', 'other'], match: /attorney/i, page: 1 }],
  },
  {
    id: 'annex-c-schedule',
    format: 'xlsx',
    filename: 'Annex C Schedule.xlsx',
    pages: [
      [
        'Item | Description | Qty | Unit price (AED, excl. VAT) | Delivery (weeks)',
        '1 | Ball bearing 6316 C3 | 40 | |',
        '2 | Gate valve 2 inch API 6A | 2 | |',
        'Note: Bidders shall state the delivery period in weeks for every item. | | | |',
      ],
    ],
    expected: [{ categories: ['commercial'], match: /deliver|weeks/i }],
  },
]
