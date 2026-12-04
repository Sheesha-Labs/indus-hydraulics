import { describe, expect, it } from 'vitest'
import { csvCell, exportFilename, toCsv, visibleColumns, type CsvColumn } from './csv'

describe('report CSV', () => {
  it('quotes per RFC 4180 and writes ISO dates and plain numbers', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
    expect(csvCell(new Date('2026-12-04T10:00:00Z'))).toBe('2026-12-04T10:00:00.000Z')
    expect(csvCell(1234.5)).toBe('1234.5')
    expect(csvCell(-8.6)).toBe('-8.6')
    expect(csvCell(null)).toBe('')
    expect(csvCell(true)).toBe('yes')
  })

  it('neutralises cells that a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('+1')).toBe("'+1")
    expect(csvCell('-cmd')).toBe("'-cmd")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('\tx')).toBe("'\tx")
  })

  it('starts with a BOM, ends lines with CRLF and drops sensitive columns for a masked viewer', () => {
    const cols: CsvColumn<{ a: number; m: number }>[] = [
      { key: 'a', header: 'Value AED', value: (r) => r.a },
      { key: 'm', header: 'Margin %', value: (r) => r.m, sensitive: true },
    ]
    expect(toCsv(cols, [{ a: 1, m: 2 }])).toBe('﻿Value AED,Margin %\r\n1,2\r\n')
    expect(toCsv(visibleColumns(cols, false), [{ a: 1, m: 2 }], 'Truncated')).toBe(
      '﻿Value AED\r\n1\r\nTruncated\r\n'
    )
    expect(exportFilename('overdue', 'everyone', '2026-12-04')).toBe(
      'indus-overdue-everyone-2026-12-04.csv'
    )
  })
})
