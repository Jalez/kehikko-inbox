import { afterEach, describe, expect, mock, test } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { InboxItem, InboxLogRow, InboxReadResult } from 'kehikot-module-protocol'

import { Screen, type Signal } from '../src/app.tsx'
import { DEFAULT_FILTER, arrange, heardWords, isDismissable, nextUp, quietWords, shortTime, tallyOf } from '../src/inbox.ts'
import { inboxApi, readInbox, readLog } from '../src/wire/inbox-api.ts'
import type { Host } from '../src/wire/use-kehikot.ts'
import { MANIFEST } from '../manifest.ts'
import { item, readOf } from './fixtures.ts'

/** Protocol 2.113.0: how fresh an item is (`heard`, `quiet`), and Earlier's places and icons. */

afterEach(cleanup)

const NOW = new Date(2026, 10, 25, 15, 0).getTime()
const HEARD = new Date(2026, 10, 25, 14, 5).getTime()
const SAID = 'last heard 14:05, not running'
const OTHER = { id: 7, name: 'Other' }

const quiet = (over: Partial<InboxItem> & Pick<InboxItem, 'id'>) => item({ quiet: true, heard: HEARD, entered: HEARD, ...over })
const ids = (read: InboxReadResult, section: 'needs' | 'working' | 'finished' = 'needs') => arrange(read, DEFAULT_FILTER)[section].map((one) => one.item.id)

describe('the words', () => {
  test('when it was last heard and that it is not running; without a time, that it may be out of date', () => {
    expect(quietWords({ quiet: true, heard: HEARD }, NOW)).toBe(SAID)
    expect(quietWords({ quiet: true }, NOW)).toBe('not running, may be out of date')
    expect(quietWords({ quiet: true, heard: 9e15 }, NOW)).toBe('not running, may be out of date')
    expect(quietWords({ heard: HEARD }, NOW)).toBeNull()
    expect(quietWords({}, NOW)).toBeNull()
  })

  test('a clock time, also a moment ago and over midnight; its day when that is not today', () => {
    const at = (...parts: [number, number, number, number, number]) => heardWords({ heard: new Date(...parts).getTime() }, NOW)
    expect(heardWords({}, NOW)).toBeNull()
    expect(heardWords({ heard: NOW - 20_000 }, NOW)).toBe('last heard 14:59')
    expect(at(2026, 10, 25, 0, 5)).toBe('last heard 00:05')
    expect(at(2026, 10, 24, 23, 59)).toBe('last heard Tue 23:59')
    expect(at(2026, 10, 18, 9, 5)).toBe('last heard 18 Nov 09:05')
    expect(at(2025, 10, 18, 9, 5)).toBe('last heard 18 Nov 2025 09:05')
    expect(shortTime(new Date(2026, 10, 25, 0, 2).getTime(), new Date(2026, 10, 24, 23, 58).getTime())).toBe('4 min')
  })

  test('none says its work ended, and the help says an item stays', () => {
    for (const said of [SAID, quietWords({ quiet: true }, NOW)!]) expect(said).not.toMatch(/finish|done|end|stopp|clos/i)
    expect(JSON.stringify(MANIFEST.help)).toContain('An item stays when its module is not running')
  })

  test('read as the host says them; one that does not parse costs the field, not the item', () => {
    const one = readInbox({ ...readOf(), items: [quiet({ id: 'a' }), { ...item({ id: 'b' }), heard: 'soon', quiet: 'yes' }] })
    expect(one.items.map(({ heard, quiet: is }) => [heard, is])).toEqual([[HEARD, true], [undefined, undefined]])
  })
})

describe('the order, as the host has it', () => {
  test('priority, then live before quiet, then the longest waiting', () => {
    const list = [
      quiet({ id: 'quiet-old', entered: 1 }),
      item({ id: 'live-new', entered: 9_000 }),
      item({ id: 'live-old', entered: 5_000 }),
      item({ id: 'low', entered: 2, priority: 'low' }),
      quiet({ id: 'quiet-urgent', entered: 9_999, priority: 'urgent' }),
    ]
    const order = ['quiet-urgent', 'live-old', 'live-new', 'quiet-old', 'low']
    expect(ids(readOf({ items: list }))).toEqual(order)
    expect(ids(readOf({ items: [...list].reverse() }))).toEqual(order)
    expect(nextUp(arrange(readOf({ items: list }), DEFAULT_FILTER), { module: 'kehikot.claude', id: 'live-new' })?.item.id).toBe('quiet-old')
  })

  test('across projects: live before quiet, whichever project; this one first only where two press alike', () => {
    const read = readOf({
      items: [quiet({ id: 'mine-quiet', entered: 1 }), item({ id: 'z-mine', entered: 500 })],
      elsewhere: [{ project: OTHER, items: [item({ id: 'a-theirs', entered: 500 }), item({ id: 'older', entered: 400 }), quiet({ id: 'a-quiet', entered: 1 })] }],
    })
    expect(ids(read)).toEqual(['older', 'z-mine', 'a-theirs', 'mine-quiet', 'a-quiet'])
  })

  test('and two other projects pressing alike: by key, then by project, whatever order they come in', () => {
    const of = (id: number, name: string) => ({ project: { id, name }, items: [item({ id: 'same' }), item({ id: name })] })
    const said = (elsewhere: InboxReadResult['elsewhere']) => arrange(readOf({ elsewhere }), DEFAULT_FILTER).needs.map((one) => `${one.item.id} ${one.project!.id}`)
    const order = ['a 9', 'b 3', 'same 3', 'same 9']
    expect(said([of(9, 'a'), of(3, 'b')])).toEqual(order)
    expect(said([of(3, 'b'), of(9, 'a')])).toEqual(order)
  })

  test('Working too; Finished is by time alone', () => {
    const read = readOf({
      items: [quiet({ id: 'wq', state: 'working', entered: 1 }), item({ id: 'w', state: 'working', entered: 2 }), quiet({ id: 'dq', state: 'done', entered: 9 }), item({ id: 'd', state: 'done', entered: 2 })],
    })
    expect(ids(read, 'working')).toEqual(['w', 'wq'])
    expect(ids(read, 'finished')).toEqual(['dq', 'd'])
  })

  test('a quiet item keeps its section and is counted', () => {
    expect(tallyOf(arrange(readOf({ items: [quiet({ id: 'a' }), quiet({ id: 'w', state: 'working' })] }), DEFAULT_FILTER))).toEqual({ needs: 1, working: 1, finished: 0, elsewhere: 0 })
  })

  test('what may be put away', () => {
    expect([isDismissable({ state: 'working' }), isDismissable({ state: 'working', quiet: true }), isDismissable({ state: 'attention' }), isDismissable({ state: 'done', quiet: true })]).toEqual([false, true, true, true])
  })
})

function show(read: InboxReadResult, { rows = [] as Partial<InboxLogRow>[], height = 600 } = {}) {
  const asked: { method: string; params: Record<string, unknown> }[] = []
  const now = { read }
  const request = async (method: string, params: Record<string, unknown> = {}) => {
    asked.push({ method, params })
    if (method === 'inbox.read') return now.read
    if (method === 'inbox.log') return { rows, more: false, total: rows.length }
    if (method === 'inbox.notices') return { rev: 1, notices: [] }
    if (method === 'inbox.open') return { outcome: 'opened', why: '' }
    return { outcome: 'done', changed: 1, why: '' }
  }
  const host = { where: 'hosted', projectPath: '/w', project: 'Kehikot', answers: null, drawsFooter: true, visible: true, request, header() {}, footer() {}, ready() {} } as unknown as Host
  const api = inboxApi(request as never)
  const view = (signal: Signal | null) => <Screen host={host} api={api} filter={DEFAULT_FILTER} signal={signal} box={{ height }} now={clock} />
  const drawn = render(view(null))
  return {
    asked,
    now,
    /** The host says `changed`; done once what was read again is drawn. */
    reread: (n: number) => act(async () => drawn.rerender(view({ kind: 'changed', next: null, n }))),
    acts: () => asked.filter(({ method }) => !['inbox.read', 'inbox.log', 'inbox.notices'].includes(method)),
  }
}
const clock = () => NOW
const rowOf = async (label: string) => (await screen.findByText(label, { selector: '[data-label]' })).closest('li')!
const body = () => document.querySelector('[data-body]') as HTMLElement | null
const open = async (label: string) => fireEvent.click(await screen.findByRole('button', { name: `More of ${label}` }))

describe('a quiet row', () => {
  test('says so in words, on the line, in its tooltip, in its name and opened; its state stays', async () => {
    show(readOf({ items: [quiet({ id: 'a', label: 'ask' })] }))
    const row = await rowOf('ask')
    const line = row.querySelector('button')!
    expect(within(row).getByRole('img', { name: 'needs you' })).toBeTruthy()
    expect(within(row).getByRole('img', { name: SAID }).querySelector('svg')).not.toBeNull()
    expect(row.querySelector('[data-quiet-words]')!.textContent).toBe(SAID)
    expect(row.querySelector('[data-quiet-short]')!.textContent).toBe('not running')
    expect(line.title.split('\n')).toContain(SAID)
    expect(screen.getAllByRole('button').some((one) => one === line)).toBe(true)
    await open('ask')
    expect(body()!.querySelector('[data-fresh]')!.textContent).toBe(SAID)
    expect(body()!.querySelector('[data-byline]')!.textContent).toContain('Claude · needs you')
  })

  test('without a time of it: that it may be out of date', async () => {
    show(readOf({ items: [item({ id: 'a', label: 'ask', quiet: true })] }))
    expect(within(await rowOf('ask')).getByRole('img', { name: 'not running, may be out of date' })).toBeTruthy()
    await open('ask')
    expect(body()!.querySelector('[data-fresh]')!.textContent).toBe('not running, may be out of date')
  })

  test('its place, not its message, makes the room for the mark', async () => {
    show(readOf({ items: [quiet({ id: 'q', here: false }), item({ id: 'l', here: false })], elsewhere: [{ project: OTHER, items: [quiet({ id: 'oq' }), item({ id: 'o' })] }] }))
    const limits = [] as string[]
    for (const id of ['l', 'q', 'o', 'oq']) limits.push((await rowOf(`item ${id}`)).querySelector('[data-place]')!.className.match(/max-w-\[(\d+%)\]/)![1]!)
    expect(limits).toEqual(['30%', '20%', '38%', '30%'])
  })

  test('its mark is a shape of its own, no state’s', async () => {
    /* Finished a minute ago: one that finished a day ago would be Earlier's. */
    show(readOf({ items: [quiet({ id: 'a' }), item({ id: 'w', state: 'working' }), item({ id: 'd', state: 'done', entered: NOW - 60_000 })] }))
    await rowOf('item a')
    /* What finished is folded into one line; unfolded, its row is drawn. */
    fireEvent.click(screen.getByRole('button', { name: '1 finished' }))
    const shapes = [...document.querySelectorAll('[data-mark] svg, [data-quiet] svg')].map((one) => one.innerHTML)
    expect(shapes).toHaveLength(4)
    expect(new Set(shapes).size).toBe(4)
  })

  test('a working one stands still and can be dismissed; a live one turns and cannot', async () => {
    const { acts } = show(readOf({ items: [item({ id: 'w', state: 'working', label: 'busy' }), quiet({ id: 'wq', state: 'working', label: 'left' })] }))
    const spins = (row: Element) => row.querySelector('[data-mark] svg')!.getAttribute('class')!.includes('animate-spin')
    const [live, left] = [await rowOf('busy'), await rowOf('left')]
    expect([spins(live), spins(left)]).toEqual([true, false])
    expect(within(left).getByRole('img', { name: 'working' })).toBeTruthy()
    expect(within(live).queryByRole('button', { name: 'dismiss busy' })).toBeNull()
    fireEvent.click(within(left).getByRole('button', { name: 'dismiss left' }))
    await waitFor(() => expect(acts()).toEqual([{ method: 'inbox.act', params: { do: 'dismiss', keys: [{ module: 'kehikot.claude', id: 'wq' }] } }]))
  })

  test('every act stays: going to its conversation, stopping to show it', async () => {
    const { acts } = show(readOf({ items: [quiet({ id: 'q', label: 'ask', mutable: true, question: { text: 'Go?', choices: ['Yes'], answered: null } })] }))
    const row = await rowOf('ask')
    for (const name of ['Go to it', 'Stop showing Claude here', 'dismiss ask']) expect(within(row).getAllByRole('button', { name }).length).toBeGreaterThan(0)
    expect(within(row).queryByRole('button', { name: 'Answer ask' })).toBeNull()
    fireEvent.click(screen.getByText('ask'))
    fireEvent.click(within(body()!).getByRole('button', { name: 'Go to it' }))
    await waitFor(() => expect(acts()).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'q' } }]))
  })

  test('folded: says it, stands still and is dismissed whole; with a live one inside it is not quiet', async () => {
    const left = ['1', '2', '3'].map((id) => quiet({ id, state: 'working' }))
    const { acts } = show(readOf({ items: left }))
    const fold = (await screen.findByRole('button', { name: 'Show all 3 from Claude' })).closest('li')!
    expect(within(fold).getByRole('img', { name: SAID })).toBeTruthy()
    expect(fold.querySelector('button')!.title).toBe(`Show all 3\n${SAID}`)
    expect(fold.querySelector('[data-mark] svg')!.getAttribute('class')).not.toContain('animate-spin')
    fireEvent.click(within(fold).getByRole('button', { name: 'dismiss 3 from Claude' }))
    await waitFor(() => expect(acts()).toHaveLength(1))
    cleanup()
    /* An urgent quiet one is its head. */
    show(readOf({ items: [quiet({ id: '3', state: 'working', priority: 'urgent' }), left[1]!, item({ id: '1', state: 'working' })] }))
    const mixed = (await screen.findByRole('button', { name: 'Show all 3 from Claude' })).closest('li')!
    expect(mixed.querySelector('[data-quiet]')).toBeNull()
    expect(mixed.querySelector('[data-mark] svg')!.getAttribute('class')).toContain('animate-spin')
    expect(within(mixed).queryByRole('button', { name: /^dismiss/ })).toBeNull()
  })

  test('one seen, in Earlier, too', async () => {
    show(readOf({ items: [quiet({ id: 's', state: 'done', seen: true, label: 'was seen' })] }))
    fireEvent.click(await screen.findByRole('button', { name: /Earlier/ }))
    expect(within(await rowOf('was seen')).getByRole('img', { name: SAID })).toBeTruthy()
  })

  test('in a small container: its mark, its words in the tooltip, and no turning', async () => {
    show(readOf({ items: [quiet({ id: 'w', state: 'working', label: 'left' })] }), { height: 56 })
    const line = (await screen.findByText('left')).closest('button')!
    expect(within(line).getByRole('img', { name: SAID })).toBeTruthy()
    expect(line.title.split('\n')).toContain(SAID)
    expect(line.querySelector('[data-mark] svg')!.getAttribute('class')).not.toContain('animate-spin')
  })

  test('an offer in a small container says it as well', async () => {
    show(readOf({ items: [quiet({ id: 'o', state: 'done', label: 'come see', go: {} })] }), { height: 56 })
    const said = await screen.findByText('come see')
    expect(said.closest('button')!.title).toBe(`Claude · offers to show you: come see\n${SAID}`)
    expect(within(document.querySelector('[data-small-line]') as HTMLElement).getByRole('img', { name: SAID })).toBeTruthy()
  })
})

describe('when it was last heard, of one that is not quiet', () => {
  test('in the opened row only: another project’s, a tracker’s; nothing when the host does not say', async () => {
    show(
      readOf({
        items: [item({ id: 't', module: 'kehikko.trackers', by: 'Tracker', label: 'PR merged', heard: HEARD }), item({ id: 'n', label: 'no time' })],
        elsewhere: [{ project: OTHER, items: [item({ id: 'o', label: 'theirs', heard: HEARD })] }],
      }),
    )
    for (const label of ['PR merged', 'theirs']) {
      const row = await rowOf(label)
      expect(row.outerHTML).not.toContain('last heard')
      expect(row.querySelector('[data-quiet]')).toBeNull()
      await open(label)
      expect(body()!.querySelector('[data-fresh]')!.textContent).toBe('last heard 14:05')
    }
    await open('no time')
    expect(body()!.querySelector('[data-fresh]')).toBeNull()
  })
})

describe('Earlier', () => {
  const row = (over: Partial<InboxLogRow>): Partial<InboxLogRow> => ({ key: 'k', module: 'kehikot.queue', id: 'i', by: 'Queue', label: 'old', what: 'finished', where: 'as words', at: HEARD, ...over })

  test('a row draws its place by name and its icon', async () => {
    show(readOf({ earlier: 1 }), { rows: [row({ icon: 'lucide:list-todo', place: { space: [{ id: 'raw-id', name: 'Auth' }, { id: 'raw-2', name: 'Errors' }], kehikko: 'Wide' } })] })
    fireEvent.click(await screen.findByRole('button', { name: /Earlier/ }))
    const got = await rowOf('old')
    expect(got.querySelector('[data-place]')!.textContent).toBe('Auth › Errors · Wide')
    expect(got.querySelector('[data-module-icon]')!.getAttribute('data-module-icon')).toBe('lucide:list-todo')
    expect(got.outerHTML).not.toContain('raw-')
  })

  test('without them, or with ones that do not read, the host’s words and the neutral icon', async () => {
    const odd = readLog({ rows: [{ ...row({}), place: 'Auth', icon: 4 }], more: false, total: 1 }).rows[0]!
    expect([odd.place, odd.icon]).toEqual([undefined, undefined])
    show(readOf({ earlier: 1 }), { rows: [row({})] })
    fireEvent.click(await screen.findByRole('button', { name: /Earlier/ }))
    const got = await rowOf('old')
    expect(got.querySelector('[data-place]')!.textContent).toBe('as words')
    expect(got.querySelector('[data-module-icon]')!.getAttribute('data-module-icon')).toBe('letter')
  })
})

test('changed with the same revision is read again and drawn: an item gone quiet, and heard again', async () => {
  const at = show(readOf({ rev: 4, items: [item({ id: 'a', label: 'ask' })] }))
  await rowOf('ask')
  /* Counted, not the element itself: a failed expect of one prints all of the document, which takes seconds. */
  const said = () => screen.queryAllByRole('img', { name: SAID }).length
  expect(said()).toBe(0)
  at.now.read = readOf({ rev: 4, items: [quiet({ id: 'a', label: 'ask' })] })
  await at.reread(1)
  expect(said()).toBe(1)
  at.now.read = readOf({ rev: 4, items: [item({ id: 'a', label: 'ask' })] })
  await at.reread(2)
  expect(said()).toBe(0)
  expect(at.asked.map(({ method }) => method)).toEqual(['inbox.read', 'inbox.notices', 'inbox.read', 'inbox.read'])
})

test('an item gone quiet makes no sound, no pop-up and no act', async () => {
  const play = mock(() => Promise.resolve())
  const popup = mock(() => {})
  const was = { Audio: globalThis.Audio, Notification: globalThis.Notification }
  Object.assign(globalThis, { Audio: class { play = play }, Notification: class { constructor() { popup() } } })
  try {
    const at = show(readOf({ items: [item({ id: 'a' })] }))
    await rowOf('item a')
    at.now.read = readOf({ items: [quiet({ id: 'a' })] })
    await at.reread(1)
    expect(screen.queryAllByRole('img', { name: SAID })).toHaveLength(1)
    expect([play.mock.calls.length, popup.mock.calls.length, at.acts().length, document.querySelectorAll('[role=status],[role=alert]').length]).toEqual([0, 0, 0, 0])
  } finally {
    Object.assign(globalThis, was)
  }
})
