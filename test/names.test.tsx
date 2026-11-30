import { afterEach, describe, expect, mock, test } from 'bun:test'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MODULE_ICONS, inboxItemSchema, inboxReadResult, type InboxItem, type InboxReadResult } from 'kehikot-module-protocol'
import { renderToStaticMarkup } from 'react-dom/server'

import { Screen, type Signal } from '../src/app.tsx'
import { ModuleIcon } from '../src/components/module-icon.tsx'
import { DEFAULT_FILTER, findItem, goTitle, nameOf, placeOf, placeSaid } from '../src/inbox.ts'
import { inboxApi, readInbox, readLog } from '../src/wire/inbox-api.ts'
import type { Host } from '../src/wire/use-kehikot.ts'
import { item, readOf } from './fixtures.ts'

/** Protocol 2.112.0: a row's place in pieces, its module's icon, its by-line alone, and a Next in another project. */

afterEach(cleanup)

const space = (...names: string[]) => names.map((name, at) => ({ id: `id-${at}`, name }))
const at = (place: InboxItem['place'], over: Partial<InboxItem> = {}) => item({ id: 'x', where: 'as words', here: false, place, ...over })
const PORTAL = { name: 'Portal' }

describe('a place in pieces', () => {
  test('the path by name, its space apart from its ancestors, and the kehikko; never an id, never `where`', () => {
    const one = at({ space: space('Auth', 'Sign-in', 'Errors'), kehikko: 'Wide' })
    expect(placeOf(one)).toEqual({ project: '', above: ['Auth', 'Sign-in'], leaf: 'Errors', kehikko: 'Wide' })
    expect(placeSaid(one)).toBe('Auth › Sign-in › Errors · Wide')
    expect(placeSaid(at({ space: [{ id: 'raw-id', name: ' ' }, { id: 'p', name: 'Parser' }] } as InboxItem['place']))).toBe('Parser')
  })

  test('the kehikko only where its name adds something: not this one, not the project’s or a space’s name', () => {
    const spaces = space('Auth', 'Errors')
    expect(placeOf(at({ space: spaces, kehikko: 'Wide' }, { here: true })).kehikko).toBe('')
    expect(placeOf(at({ kehikko: 'Wide' }, { here: true })).leaf).toBe('')
    /* Another project's is never the one this page stands on, whatever it says. */
    expect(placeOf(at({ space: spaces, kehikko: 'Wide' }, { here: true }), PORTAL).kehikko).toBe('Wide')
    expect(placeOf(at({ space: spaces, kehikko: 'auth ' })).kehikko).toBe('')
    expect(placeOf(at({ space: spaces, kehikko: 'kehikot' }), undefined, 'Kehikot').kehikko).toBe('')
    expect(placeOf(at({ space: spaces, kehikko: 'Portal' }), PORTAL).kehikko).toBe('')
    expect(placeOf(at({ kehikko: 'Wide' }))).toEqual({ project: '', above: [], leaf: 'Wide', kehikko: '' })
  })

  test('the project once: first on another’s row, never on the open one’s; a root space called as it is left out', () => {
    expect(placeSaid(at({ space: space('Kiosk', 'Errors') }), PORTAL)).toBe('Portal · Kiosk › Errors')
    expect(placeSaid(at({ space: space('portal', 'Errors') }), PORTAL)).toBe('Portal · Errors')
    expect(placeSaid(at({ space: space('Portal') }), PORTAL)).toBe('Portal')
    expect(placeSaid(at({ space: space('Kehikot', 'Errors') }), undefined, 'Kehikot')).toBe('Errors')
    /* A space deeper down called so is a space. */
    expect(placeSaid(at({ space: space('Auth', 'Kehikot', 'Errors') }), undefined, 'Kehikot')).toBe('Auth › Kehikot › Errors')
  })

  test('without pieces, the host’s words', () => {
    expect(placeSaid(at(undefined))).toBe('as words')
    expect(placeSaid(at({}))).toBe('as words')
    expect(placeSaid(at(undefined), PORTAL)).toBe('Portal · as words')
    expect(placeSaid(at(undefined, { where: 'Portal' }), PORTAL)).toBe('Portal')
  })

  test('an offer’s button says it too', () => {
    expect(goTitle(at({ space: space('Kiosk', 'Errors') }, { go: {} }), PORTAL)).toContain('— Portal · Kiosk › Errors.')
  })
})

describe('the by-line is the name', () => {
  test('a host before 2.112.0 ended it with " says"', () => {
    expect(['Queue', 'Queue says', 'says', 'He says things'].map(nameOf)).toEqual(['Queue', 'Queue', 'says', 'He says things'])
  })

  test('so it is read: this project’s items, others’, and Earlier’s rows', () => {
    const by = 'Queue says'
    const read = readInbox({ ...readOf(), items: [item({ id: 'a', by })], elsewhere: [{ project: { id: 2, name: 'Portal' }, items: [item({ id: 'b', by })] }] })
    expect([read.items[0]!.by, read.elsewhere[0]!.items[0]!.by]).toEqual(['Queue', 'Queue'])
    expect(readLog({ rows: [{ key: 'k', module: 'm', id: 'i', by, label: 'L', what: 'finished', where: '', at: 1 }], more: false, total: 1 }).rows[0]!.by).toBe('Queue')
  })
})

describe('the module’s icon', () => {
  test('every key the protocol names is drawn, and no two alike', () => {
    const drawn = MODULE_ICONS.map((icon) => renderToStaticMarkup(<ModuleIcon icon={icon} by="Queue" />))
    drawn.forEach((one, n) => expect(one).toContain(`data-module-icon="${MODULE_ICONS[n]}"`))
    expect(new Set(drawn.map((one) => one.replace(/data-module-icon="[^"]*"|class="[^"]*"/g, ''))).size).toBe(MODULE_ICONS.length)
  })

  test('none, an unknown one or a URL is the letter, and nothing is fetched', () => {
    for (const icon of [undefined, 'lucide:nope', 'https://example.org/x.svg', '../x.svg']) {
      const drawn = renderToStaticMarkup(<ModuleIcon icon={icon} by="queue" />)
      expect(drawn).toContain('>Q</span>')
      expect(drawn).not.toContain('example.org')
    }
  })
})

/* `x` is in both projects, and `y` only in Portal: the same module and id name two items. */
const twice = () =>
  readOf({
    items: [item({ id: 'x', label: 'mine' })],
    elsewhere: [
      { project: { id: 2, name: 'Portal' }, items: [item({ id: 'x', label: 'portal x' }), item({ id: 'y', label: 'portal y' })] },
      { project: { id: 3, name: 'Third' }, items: [item({ id: 'x', label: 'third x' })] },
    ],
  })
const key = (id: string, project?: number) => ({ module: 'kehikot.claude', id, ...(project === undefined ? {} : { project }) })

describe('a Next in another project', () => {
  test('is that project’s item, and no other’s; without a project, as before', () => {
    const found = (id: string, project?: number) => findItem(twice(), key(id, project))?.item.label ?? null
    expect([found('x', 2), found('x', 3), found('y', 2)]).toEqual(['portal x', 'third x', 'portal y'])
    expect([found('y', 3), found('x', 9)]).toEqual([null, null])
    expect([found('x'), found('y'), found('z')]).toEqual(['mine', 'portal y', null])
  })

  test('its project is read with the key; one that is no number names nothing', () => {
    expect(readInbox({ ...readOf(), next: key('x', 2) }).next).toEqual(key('x', 2))
    expect(readInbox({ ...readOf(), next: key('x') }).next).toEqual(key('x'))
    expect(readInbox({ ...readOf(), next: { ...key('x'), project: 'two' } }).next).toBeNull()
  })

  async function nextSaid(read: InboxReadResult, next: Signal['next']) {
    const asked: Record<string, unknown>[] = []
    const request = async (method: string, params: Record<string, unknown> = {}) => {
      if (method === 'inbox.read') return read
      if (method === 'inbox.notices') return { rev: 1, notices: [] }
      asked.push({ method, ...params })
      return { outcome: 'opened', why: '' }
    }
    const host = { where: 'hosted', projectPath: '/w', project: 'Kehikot', answers: null, drawsFooter: true, visible: true, request, header: mock(() => {}), footer: mock(() => {}), ready: mock(() => {}) } as unknown as Host
    const api = inboxApi(host.request)
    const view = (signal: Signal | null) => <Screen host={host} api={api} filter={DEFAULT_FILTER} signal={signal} box={{ height: 600 }} now={() => 120_000} />
    const drawn = render(view(null))
    await screen.findByText('mine')
    act(() => drawn.rerender(view({ kind: 'next', next, n: 1 })))
    await waitFor(() => expect(asked).toHaveLength(1))
    return asked[0]
  }

  test('is opened with its project, and lit', async () => {
    expect(await nextSaid(twice(), key('x', 2))).toEqual({ method: 'inbox.open', ...key('x', 2) })
    expect(document.querySelector('[data-highlighted]')?.textContent).toContain('portal x')
  })

  test('this project’s is opened without one', async () => {
    expect(await nextSaid(twice(), key('x'))).toEqual({ method: 'inbox.open', ...key('x') })
    expect(document.querySelector('[data-highlighted]')?.textContent).toContain('mine')
  })

  test('one not read yet is still opened in the project the host named', async () => {
    expect(await nextSaid(twice(), key('new', 2))).toEqual({ method: 'inbox.open', ...key('new', 2) })
  })
})

describe('on its row', () => {
  const draw = async (read: InboxReadResult) => {
    const request = async () => read
    const host = { where: 'hosted', projectPath: '/w', project: 'Kehikot', answers: null, drawsFooter: true, visible: true, request, header() {}, footer() {}, ready() {} } as unknown as Host
    render(<Screen host={host} api={inboxApi(request as never)} filter={DEFAULT_FILTER} box={{ height: 600 }} now={() => 120_000} />)
    return waitFor(() => {
      const row = document.querySelector('[data-line]')
      if (!row) throw new Error('not yet')
      return row
    })
  }
  const part = (row: Element, name: string) => row.querySelector(`[data-place-${name}]`)

  test('the icon, and the place: ancestors and kehikko can be left out, the space cannot', async () => {
    const row = await draw(readOf({ items: [at({ space: space('Auth', 'Errors'), kehikko: 'Wide' }, { icon: 'lucide:list-todo', by: 'Queue says' })] }))
    expect(row.querySelector('[data-module-icon]')?.getAttribute('data-module-icon')).toBe('lucide:list-todo')
    expect(row.querySelector('[data-by]')?.textContent).toBe('Queue')
    expect(row.querySelector('[data-place]')?.textContent).toBe('Auth › Errors · Wide')
    for (const gone of ['above', 'kehikko']) expect(part(row, gone)!.className.split(' ')).toContain(`group-data-[drop~=${gone}]/line:hidden`)
    expect(part(row, 'leaf')!.className).not.toContain('hidden')
    expect(part(row, 'leaf')!.className.split(' ')).toContain('shrink-0')
    expect(row.querySelector('button')!.title).toContain('Auth › Errors · Wide')
    expect(document.body.innerHTML).not.toContain('id-0')
  })

  test('another project’s name stays at any width', async () => {
    const row = await draw(readOf({ elsewhere: [{ project: { id: 2, name: 'Portal' }, items: [at({ space: space('Kiosk') })] }] }))
    expect(row.querySelector('[data-place]')?.textContent).toBe('Portal · Kiosk')
    expect(part(row, 'project')!.className.split(' ')).not.toContain('hidden')
  })

  test('an item that is about nowhere else says no place', async () => {
    const row = await draw(readOf({ items: [at({ kehikko: 'Wide' }, { here: true })] }))
    expect(row.querySelector('[data-place]')).toBeNull()
  })

  test('a folded row and a seen one have the icon too', async () => {
    await draw(readOf({ items: ['1', '2', '3'].map((id) => item({ id, icon: 'lucide:bell' })) }))
    expect(document.querySelector('[data-module-icon]')?.getAttribute('data-module-icon')).toBe('lucide:bell')
    cleanup()
    await draw(readOf({ items: [item({ id: 'w', state: 'working' }), item({ id: 's', state: 'done', seen: true, icon: 'lucide:bell' })] }))
    act(() => screen.getByRole('button', { name: /Earlier/ }).click())
    expect(document.querySelector('[data-earlier] [data-module-icon]')?.getAttribute('data-module-icon')).toBe('lucide:bell')
  })
})

test('the fixtures are what the protocol reads', () => {
  expect(inboxItemSchema.safeParse(at({ space: space('A') })).success).toBe(true)
  expect(inboxReadResult.safeParse({ ...readOf(), next: key('x', 2) }).success).toBe(true)
})
