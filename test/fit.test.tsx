import { afterEach, describe, expect, test } from 'bun:test'
import { cleanup, render } from '@testing-library/react'

import { Mark, Row, type RowProps } from '../src/components/parts.tsx'
import { DROPS, MESSAGE_SHARE, fitLine, toDrop, type Widths } from '../src/fit.ts'

afterEach(cleanup)

const widths = (has: number, wants: number, place: Widths['place'] = []): Widths => ({ line: 400, message: { has, wants }, place })

describe('how much goes', () => {
  /** `has` with nothing out, and after each thing that goes. */
  const of = (wants: number, has: number[], place: Widths['place'] = []) => toDrop((dropped) => widths(has[dropped]!, wants, place))

  test('as little as draws the message whole, even where less would give it its share', () => {
    expect(of(60, [60, 60, 60, 60, 60, 60])).toBe(0)
    expect(of(250, [190, 200, 210, 250, 300, 360])).toBe(3)
    /* The button does not go for that: only for the share. */
    expect(of(350, [190, 200, 210, 250, 300, 360])).toBe(0)
  })

  test('else as little as gives it its share of the line', () => {
    expect(MESSAGE_SHARE).toBe(0.45)
    expect(of(900, [179, 180, 190, 200, 250, 300])).toBe(1)
    expect(of(900, [10, 20, 30, 40, 50, 60])).toBe(5)
  })

  test('ancestors and the kehikko only where the place is whole; without them it may be cut', () => {
    expect(of(300, [300, 300, 300, 300, 300, 300], [{ has: 50, wants: 70 }])).toBe(2)
    /* Two roundings of one width are one width. */
    expect(of(300, [300, 300, 300, 300, 300, 300], [{ has: 70, wants: 71 }])).toBe(0)
  })
})

describe('what a line leaves out', () => {
  /** A line whose message gains `gain` pixels of 400 with each thing left out. */
  const fitted = (start: number, gain: number) => {
    const line = document.createElement('div')
    fitLine(line, (at) => widths(start + gain * at.dataset.drop!.split(' ').filter(Boolean).length, 900))
    return line.dataset.drop
  }

  test('as little as lets it read, in order', () => {
    expect([...DROPS]).toEqual(['kehikko', 'above', 'name', 'urgent', 'press'])
    expect(fitted(200, 0)).toBe('')
    expect(fitted(170, 10)).toBe('kehikko')
    expect(fitted(150, 10)).toBe('kehikko above name')
    expect(fitted(140, 10)).toBe('kehikko above name urgent')
    expect(fitted(10, 10)).toBe('kehikko above name urgent press')
  })

  test('a wider line never leaves out more', () => {
    const at = (line: number) => {
      const row = document.createElement('div')
      fitLine(row, (one) => ({ line, message: { has: line - 330 + 50 * one.dataset.drop!.split(' ').filter(Boolean).length, wants: 900 }, place: [] }))
      return row.dataset.drop!.length
    }
    const all = Array.from({ length: 60 }, (_, n) => at(200 + n * 10))
    expect(all).toEqual([...all].sort((a, b) => b - a))
    expect(new Set(all).size).toBe(6)
  })

  test('nothing, before it is laid out', () => {
    const line = document.createElement('div')
    line.dataset.drop = 'kehikko above'
    fitLine(line)
    expect(line.dataset.drop).toBe('')
  })
})

test('each thing that goes is drawn so on the row, and said elsewhere', () => {
  const props: RowProps = {
    rowKey: 'k', mark: <Mark state="attention" urgent />, by: 'Claude', state: 'needs you', label: 'Which?', urgent: true, asks: true, open: false, onToggle() {}, go: { label: 'Go', title: 'Go', run() {} },
    place: { project: '', above: ['Auth'], leaf: 'Errors', kehikko: 'Wide' }, at: { short: 'now', exact: 'x', iso: '' },
  }
  const { container } = render(<ul><Row {...props} /></ul>)
  const of = (selector: string) => container.querySelector(selector)!.className.split(' ')
  expect(container.querySelector('[data-line]')!.getAttribute('data-drop')).toBe('')
  expect(of('[data-line]')).toContain('group/line')
  expect(of('[data-place-kehikko]')).toContain('group-data-[drop~=kehikko]/line:hidden')
  expect(of('[data-place-above]')).toContain('group-data-[drop~=above]/line:hidden')
  expect(of('[data-by] span:last-child')).toContain('group-data-[drop~=name]/line:sr-only')
  expect(of('[data-urgent]')).toContain('group-data-[drop~=urgent]/line:hidden')
  for (const press of ['[data-answer]', '[data-go]']) expect(of(press)).toContain('group-data-[drop~=press]/line:hidden')
  expect(container.querySelector('[data-mark]')!.getAttribute('aria-label')).toBe('needs you, urgent')
  expect(container.querySelector('[data-line] button')!.getAttribute('title')).toContain('urgent')
})

test('a resized line is fitted again, and so is one whose words change', () => {
  const was = globalThis.ResizeObserver
  let resized: () => void = () => {}
  globalThis.ResizeObserver = class { constructor(said: () => void) { resized = said } observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver
  try {
    const props: RowProps = { rowKey: 'k', mark: null, by: 'A', state: 's', label: 'one', open: false, onToggle() {}, place: { project: '', above: [], leaf: 'E', kehikko: '' }, at: { short: 'now', exact: 'x', iso: '' } }
    const { container, rerender } = render(<ul><Row {...props} /></ul>)
    const line = container.querySelector<HTMLElement>('[data-line]')!
    const refitted = (act: () => void) => {
      line.dataset.drop = 'stale'
      act()
      return line.dataset.drop === ''
    }
    expect(refitted(() => resized())).toBe(true)
    expect(refitted(() => rerender(<ul><Row {...props} label="two" /></ul>))).toBe(true)
  } finally {
    globalThis.ResizeObserver = was
  }
})
