import { describe, expect, it } from 'vitest'
import { group, sortRows, tabSeparated } from './data'

describe('카탈로그 분류', () => {
  it('원천과 마트의 기존 표시 이름을 유지한다', () => {
    expect(group({ kind: 'source', isMart: false })).toBe('SOURCE')
    expect(group({ kind: 'model', isMart: true })).toBe('DATA MART')
    expect(group({ kind: 'model', isMart: false })).toBe('DATA MODEL')
  })
})

describe('미리보기', () => {
  const rows = [
    [2, 'Aa'],
    [null, 'b'],
    [10, 'aB'],
    [0, 'ccc'],
  ]
  it('문자열 검색 후 원본을 바꾸지 않고 숫자를 정렬한다', () => {
    expect(sortRows(rows, 0, false, ' a ')).toEqual([
      [10, 'aB'],
      [2, 'Aa'],
    ])
    expect(rows[0][0]).toBe(2)
  })
  it('양방향 정렬에서 NULL은 마지막에 둔다', () => {
    expect(sortRows(rows, 0, true, '').map((r) => r[0])).toEqual([0, 2, 10, null])
    expect(sortRows(rows, 0, false, '').map((r) => r[0])).toEqual([10, 2, 0, null])
  })
  it('탭과 개행, 인용 부호를 포함한 셀을 보존한다', () => {
    expect(
      tabSeparated([
        [0, false, null],
        ['a\tb', 'a\nb', '"'],
      ]),
    ).toBe('0\tfalse\t\n"a\tb"\t"a\nb"\t""""')
  })
})
