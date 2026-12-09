import { describe, expect, test } from 'bun:test'
import { render } from '@testing-library/react'
import type { InboxItem } from 'kehikot-module-protocol'

import { Row, type RowProps } from '../src/components/parts.tsx'
import { footerItems } from '../src/footer.ts'
import { goingOf } from '../src/inbox.ts'
import { revealBy } from '../src/reveal.ts'
import { item } from './fixtures.ts'

/** Where an item's button says it goes, and how far an opened row scrolls. */

const PORTAL = { name: 'Portal' }
const space = (...names: string[]) => names.map((name, at) => ({ id: `id-${at}`, name }))
const at = (place: InboxItem['place'], over: Partial<InboxItem> = {}) => item({ id: 'x', where: '', here: false, place, ...over })
const label = (...of: Parameters<typeof goingOf>) => goingOf(...of)?.label ?? null

describe('the words of going there', () => {
  test('the space, its kehikko when it is another, and the project when it is another', () => {
    expect(label(at({ space: space('Kiosk', 'Errors') }), PORTAL)).toBe('Go to Errors in Portal')
    expect(label(at({ space: space('Kiosk', 'Errors'), kehikko: 'Wide' }), PORTAL)).toBe('Go to Errors on Wide in Portal')
    expect(label(at({ space: space('Kiosk', 'Errors'), kehikko: 'Wide' }))).toBe('Go to Errors on Wide')
    expect(label(at({ space: space('Kiosk', 'Errors'), kehikko: 'Wide' }, { here: true }))).toBe('Go to Errors')
    /* A kehikko is not a space: an item naming no space has nowhere to be gone to (#561). */
    expect(label(at({ kehikko: 'Wide' }))).toBeNull()
    expect(label(at({ space: space('Kehikot', 'Errors') }), undefined, 'Kehikot')).toBe('Go to Errors')
  })

  test('Root is a place like any other: an item in it goes to Root (protocol 2.142.0)', () => {
    /* Through the protocol's own parse (`item` parses with `inboxItemSchema`): `[]` is Root, kept, not dropped as no space. */
    expect(at({ space: [] }).place).toEqual({ space: [] })
    expect(label(at({ space: [] }), PORTAL)).toBe('Go to Root in Portal')
    expect(label(at({ space: [], kehikko: 'Wide' }))).toBe('Go to Root on Wide')
    /* No space at all is still no place: no button. */
    expect(label(at({ kehikko: 'Wide' }))).toBeNull()
  })

  test('the project alone; and never "Go to <module>": an item naming no space offers no way there (#561)', () => {
    expect(label(at({ space: space('Portal') }), PORTAL)).toBe('Go to Portal')
    expect(label(at(undefined, { where: 'Kehikot · place unknown', by: 'Queue' }), undefined, 'Kehikot')).toBeNull()
    /* The same for a module's question: Go to it only where it has a space. */
    expect(label(at(undefined, { where: 'Kehikot · place unknown', asks: { text: 'Merge?', count: 1 } }), undefined, 'Kehikot')).toBeNull()
    expect(label(at({ space: space('Kiosk', 'Errors') }, { asks: { text: 'Merge?', count: 1 } }))).toBe('Go to it')
  })

  test('the title says the place whole, what is shown there, and that a finished one is then seen', () => {
    expect(goingOf(at({ space: space('Kiosk', 'Errors'), kehikko: 'Wide' }, { by: 'Queue' }), PORTAL)!.title).toBe('Goes to Portal · Kiosk › Errors · Wide, and shows Queue there.')
    expect(goingOf(at({ space: space('Errors') }, { by: 'Queue', state: 'done' }))!.title).toBe('Goes to Errors, and shows Queue there. Marks it as seen.')
    expect(goingOf(at({ space: space('Errors') }, { module: 'kehikko.trackers', by: 'Tracker' }))!.title).toBe('Goes to Errors, and picks the change there, or opens its page where no module there takes it.')
  })

  test('a change no space names opens its page, and says so; another project’s says that it is gone to', () => {
    const change = at(undefined, { module: 'kehikko.trackers', adoptable: true, where: 'Not in any space · github.com' })
    expect(label(change)).toBe('Open its page')
    expect(goingOf(change)!.title).toContain('else in your browser')
    expect(label(change, PORTAL)).toBe('Go to Portal and open its page')
  })

  test('the host’s own lists: what it opens, and no way where it opens nothing', () => {
    expect(label(at(undefined, { module: 'kehikko.settings' }))).toBe('Open Settings')
    expect(label(at(undefined, { module: 'kehikko.whatsnew', state: 'done' }))).toBe('Open What’s new')
    expect(goingOf(at(undefined, { module: 'kehikko.notices' }))).toBeNull()
  })

  test('an offer’s is its own', () => {
    expect(label(at({ space: space('Errors') }, { go: {} }))).toBe('Take me there')
    expect(label(at({ space: space('Errors') }, { go: { label: 'Show me' } }))).toBe('Show me')
  })
})

test('Go to next says where, and without one that nothing needs you; its tooltip fits', () => {
  const next = (where: string | null) => footerItems({ tally: { needs: 1, working: 0, finished: 0, elsewhere: 0 }, next: where, trouble: null }).find((one) => one.id === 'next') as { label: string; tooltip: string; disabled: string | null }
  expect(next('Go to Errors in Portal')).toMatchObject({ label: 'Go to next', disabled: null })
  expect(next('Go to Errors in Portal').tooltip).toStartWith('Go to Errors in Portal: ')
  expect(next(null).disabled).toBe('Nothing needs you.')
  expect(next('x'.repeat(600)).tooltip.length).toBeLessThanOrEqual(240)
})

describe('how far an opened row scrolls', () => {
  test('what is below the fold, and nothing when none is', () => {
    expect(revealBy({ below: 40, toControl: 60, above: 200 })).toBe(40)
    expect(revealBy({ below: -10, toControl: 60, above: 200 })).toBe(0)
  })

  test('never so far that a control comes under the press, and the line stays in view', () => {
    expect(revealBy({ below: 100, toControl: 60, above: 200 })).toBe(60)
    expect(revealBy({ below: 100, toControl: 60, above: 25 })).toBe(25)
  })

  /** A list of `view` height, its row's line at `top`, 24 high, its body 100 high with its first control 44 down. */
  function opened({ top, view, controls = true, first = false }: { top: number; view: number; controls?: boolean; first?: boolean }) {
    const props: RowProps = {
      rowKey: 'k', mark: null, by: 'A', state: 's', label: 'one', open: first, onToggle() {}, place: { project: '', above: [], leaf: 'E', kehikko: '' }, at: { short: 'now', exact: 'x', iso: '' },
      ...(controls ? { go: { label: 'Go to E', title: 'Go to E', offered: false, run() {} } } : {}),
    }
    const was = Element.prototype.getBoundingClientRect
    const rect = (from: number, height: number) => ({ top: from, bottom: from + height, height }) as DOMRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.hasAttribute('data-kehikot-scroll')) return rect(0, view)
      if (this.hasAttribute('data-body')) return rect(top + 24, 100)
      if (this.hasAttribute('data-go-there')) return rect(top + 24 + 44, 24)
      return rect(top, 24)
    }
    try {
      const list = (open: boolean) => <main data-kehikot-scroll=""><ul><Row {...props} open={open} /></ul></main>
      const { container, rerender, unmount } = render(list(first))
      const scroller = container.querySelector('main')!
      rerender(list(true))
      const by = scroller.scrollTop
      rerender(list(false))
      const after = scroller.scrollTop
      scroller.scrollTop = 0
      rerender(list(true))
      const again = scroller.scrollTop
      unmount()
      return [by, after, again]
    } finally {
      Element.prototype.getBoundingClientRect = was
    }
  }

  test('a row opened at the foot of the list: to its first control, and closing it scrolls nothing', () => {
    expect(opened({ top: 376, view: 400 })).toEqual([44, 44, 44])
    expect(opened({ top: 376, view: 400, controls: false })).toEqual([100, 100, 100])
    expect(opened({ top: 10, view: 400 })).toEqual([0, 0, 0])
  })

  test('the line stays in view, but where the list is too short for both', () => {
    expect(opened({ top: 20, view: 90 })).toEqual([20, 20, 20])
    expect(opened({ top: 0, view: 40 })).toEqual([44, 44, 44])
  })

  test('one that is open as it is first drawn scrolls nothing', () => {
    expect(opened({ top: 376, view: 400, first: true })).toEqual([0, 0, 44])
  })
})
