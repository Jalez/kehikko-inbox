import { afterEach, describe, expect, mock, test } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { HostRefused } from 'kehikot-module-protocol/client'
import type { InboxReadResult } from 'kehikot-module-protocol'

import { Screen } from '../src/app.tsx'
import { DEFAULT_FILTER, dismissableOf, fold, foldSaid, whereSaid } from '../src/inbox.ts'
import { inboxApi } from '../src/wire/inbox-api.ts'
import type { Host } from '../src/wire/use-kehikot.ts'
import { item, readOf } from './fixtures.ts'

/** Putting many away in one press, and taking it back; rows that say alike; where an opened row says it is. */

afterEach(cleanup)

const WAITS = 'waiting for you: a permission or an answer'

describe('rows that say alike', () => {
  const shown = (over: Parameters<typeof item>[0], project?: { id: number; name: string }) => ({ item: item(over), ...(project ? { project } : {}) })

  test('two of one module are one, with what each is called', () => {
    const rows = fold([shown({ id: 'a', label: 'Fix the login', detail: WAITS }), shown({ id: 'b', label: 'Move the footer', detail: WAITS })])
    expect(rows).toHaveLength(1)
    expect(foldSaid(rows[0]!.members)).toBe('Fix the login, Move the footer')
    expect(foldSaid([shown({ id: 'a', label: 'same' }), shown({ id: 'b', label: 'same' })])).toBe('same')
  })

  test('not across projects or states, nor one that asks something of its own or says nothing more', () => {
    const other = { id: 7, name: 'Other' }
    expect(fold([shown({ id: 'a', detail: WAITS }), shown({ id: 'b', detail: WAITS }, other)])).toHaveLength(2)
    expect(fold([shown({ id: 'a', detail: WAITS }), shown({ id: 'b', detail: WAITS, state: 'done' })])).toHaveLength(2)
    expect(fold([shown({ id: 'a', detail: WAITS }), shown({ id: 'b', detail: WAITS, question: { text: 'Which?', choices: [], answered: null } })])).toHaveLength(2)
    expect(fold([shown({ id: 'a' }), shown({ id: 'b' })])).toHaveLength(2)
  })

  test('what "Dismiss all" reaches is one module’s, in one project, and nothing that is going on', () => {
    const other = { id: 7, name: 'Other' }
    const list = [shown({ id: 'a' }), shown({ id: 'b', state: 'done' }), shown({ id: 'w', state: 'working' }), shown({ id: 'q', module: 'kehikot.other', by: 'Other' }), shown({ id: 'z' }, other)]
    expect(dismissableOf(list, 'kehikot.claude').map((one) => one.id)).toEqual(['a', 'b'])
    expect(dismissableOf(list, 'kehikot.claude', 7).map((one) => one.id)).toEqual(['z'])
  })
})

describe('where an opened row says it is', () => {
  test('never nothing: the kehikko it is on, or the project', () => {
    expect(whereSaid({ where: 'main', here: true, place: { space: [], kehikko: 'main' } } as never, undefined, 'Portal')).toBe('main · Portal')
    expect(whereSaid({ where: 'Portal' }, undefined, 'Portal')).toBe('Portal')
    expect(whereSaid({ where: 'Portal' }, { name: 'Portal' }, 'Other')).toBe('Portal')
  })
})

function show(read: () => InboxReadResult, answers: Record<string, (params: Record<string, unknown>) => unknown> = {}) {
  const asked: { method: string; params: Record<string, unknown> }[] = []
  const all: typeof answers = { 'inbox.read': read, 'inbox.log': () => ({ rows: [], more: false, total: 0 }), 'inbox.act': () => ({ outcome: 'done', changed: 1, why: '' }), 'inbox.undo': () => ({ outcome: 'done', changed: 1, why: '' }), ...answers }
  const host: Host = {
    where: 'hosted',
    projectPath: '/work/portal',
    project: 'Portal',
    answers: null,
    drawsFooter: true,
    visible: true,
    request: async (method, params = {}) => {
      asked.push({ method, params })
      const answer = all[method]
      if (!answer) throw new HostRefused({ reason: 'unknown-method', error: `no ${method}` })
      return answer(params)
    },
    header: () => {},
    footer: () => {},
    ready: mock(() => {}),
  }
  render(<Screen host={host} api={inboxApi(host.request)} filter={DEFAULT_FILTER} signal={null} box={{ height: 600 }} now={() => 120_000} />)
  return (method: string) => asked.filter((one) => one.method === method).map((one) => one.params)
}

const key = (id: string) => ({ module: 'kehikot.claude', id })
const undo = () => document.querySelector('[data-undo-dismiss]')

describe('dismissing', () => {
  test('all a module has, from one row, in one press and one ask; Undo takes it back with one', async () => {
    let items = [item({ id: 'a', label: 'first' }), item({ id: 'd', label: 'done one', state: 'done' }), item({ id: 'w', label: 'busy', state: 'working' }), item({ id: 'q', label: 'other', module: 'kehikot.other', by: 'Other' })]
    const asked = show(() => readOf({ items }))
    fireEvent.click(await screen.findByRole('button', { name: 'More of first' }))
    const all = screen.getByRole('button', { name: 'Dismiss all 2 from Claude' })
    expect(asked('inbox.act')).toEqual([])
    items = items.slice(2)
    fireEvent.click(all)
    await waitFor(() => expect(asked('inbox.act')).toEqual([{ do: 'dismiss', keys: [key('a'), key('d')] }]))
    await screen.findByText('Dismissed 2 from Claude')
    fireEvent.click(undo()!)
    await waitFor(() => expect(asked('inbox.undo')).toEqual([key('a')]))
    expect(asked('inbox.undo')).toHaveLength(1)
    await waitFor(() => expect(undo()).toBeNull())
  })

  test('another project’s is dismissed and taken back there', async () => {
    const asked = show(() => readOf({ elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'z', label: 'theirs' }), item({ id: 'y', label: 'theirs too' })] }] }))
    fireEvent.click(await screen.findByRole('button', { name: 'More of theirs' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss all 2 from Claude' }))
    await waitFor(() => expect(undo()).not.toBeNull())
    expect(asked('inbox.act')[0]).toMatchObject({ do: 'dismiss', project: 7 })
    fireEvent.click(undo()!)
    await waitFor(() => expect(asked('inbox.undo')[0]).toMatchObject({ project: 7 }))
  })

  test('one row has its Undo too, even when nothing is left; it is said when the host did not', async () => {
    let items = [item({ id: 'a', label: 'first' })]
    const asked = show(() => readOf({ items }), { 'inbox.undo': () => ({ outcome: 'declined', changed: 0, why: 'There is nothing to take back.' }) })
    fireEvent.click(await screen.findByRole('button', { name: 'More of first' }))
    /* Alone, there is no "all" to dismiss. */
    expect(within(document.querySelector('[data-acts]') as HTMLElement).queryByText(/Dismiss all/)).toBeNull()
    items = []
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await screen.findByText('Dismissed: first')
    await waitFor(() => expect(document.querySelector('[data-empty]')).not.toBeNull())
    fireEvent.click(undo()!)
    await screen.findByText('There is nothing to take back.')
    expect(asked('inbox.undo')).toEqual([key('a')])
  })

  test('a dismissal the host did not do has no Undo', async () => {
    show(() => readOf({ items: [item({ id: 'a', label: 'first' })] }), { 'inbox.act': () => ({ outcome: 'declined', changed: 0, why: 'No press.' }) })
    fireEvent.click(await screen.findByRole('button', { name: 'More of first' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await screen.findByText('No press.')
    expect(undo()).toBeNull()
  })

  test('two alike are one row that dismisses both', async () => {
    const asked = show(() => readOf({ items: [item({ id: 'a', label: 'Fix the login', detail: WAITS }), item({ id: 'b', label: 'Move the footer', detail: WAITS })] }))
    await screen.findByText('Fix the login, Move the footer')
    fireEvent.click(screen.getByRole('button', { name: 'dismiss 2 from Claude' }))
    await waitFor(() => expect(asked('inbox.act')).toEqual([{ do: 'dismiss', keys: [key('a'), key('b')] }]))
  })
})
