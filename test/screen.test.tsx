import { journey, journeyFeature } from './journey.ts'
import { defineSteps, runFeatures } from 'kehikot-module-protocol/testing/gherkin'
import { afterEach, describe, expect, mock, test } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createRef } from 'react'

import { HostRefused } from 'kehikot-module-protocol/client'
import type { FooterItemInput, HeaderItemInput, InboxItem, InboxReadResult } from 'kehikot-module-protocol'

import { Screen, type Presses, type Signal } from '../src/app.tsx'
import { DEFAULT_FILTER, OLD_HOST, type Filter } from '../src/inbox.ts'
import { inboxApi, type InboxApi } from '../src/wire/inbox-api.ts'
import type { Host } from '../src/wire/use-kehikot.ts'
import { item, readOf } from './fixtures.ts'

afterEach(cleanup)

/** A host that frames the page, records what it is told, and answers the Inbox's methods from `answers`. */
function fakeHost(answers: Record<string, (params: Record<string, unknown>) => unknown>, over: Partial<Host> = {}) {
  const asked: { method: string; params: Record<string, unknown> }[] = []
  const headers: HeaderItemInput[][] = []
  const footers: FooterItemInput[][] = []
  const ready = mock(() => {})
  const host: Host = {
    where: 'hosted',
    projectPath: '/work/kehikot',
    answers: null,
    drawsFooter: true,
    visible: true,
    request: async (method, params = {}) => {
      asked.push({ method, params })
      const answer = answers[method]
      if (!answer) throw new HostRefused({ reason: 'unknown-method', error: `no ${method}` })
      return answer(params)
    },
    header: (items) => void headers.push(items),
    footer: (items) => void footers.push(items),
    ready,
    ...over,
  }
  return { host, asked, headers, footers, ready, api: inboxApi(host.request) }
}

const done = () => ({ outcome: 'done', changed: 1, why: '' })

function show(read: InboxReadResult, extra: Record<string, (params: Record<string, unknown>) => unknown> = {}, props: { filter?: Filter; signal?: Signal | null; box?: { height: number; width?: number }; presses?: Presses; host?: Partial<Host>; onFilter?: (filter: Filter) => void } = {}) {
  const fake = fakeHost(
    {
      'inbox.read': () => read,
      'inbox.act': done,
      'inbox.open': () => ({ outcome: 'opened', why: '' }),
      'inbox.answer': () => ({ outcome: 'sent', why: '' }),
      'inbox.use': done,
      'inbox.log': () => ({ rows: [], more: false, total: 0 }),
      ...extra,
    },
    props.host,
  )
  const view = (signal: Signal | null = props.signal ?? null, api: InboxApi = fake.api) => (
    <Screen host={fake.host} api={api} filter={props.filter ?? DEFAULT_FILTER} onFilter={props.onFilter} signal={signal} box={props.box ?? { height: 600 }} presses={props.presses} now={() => 120_000} />
  )
  const rendered = render(view())
  return { ...fake, rendered, rerender: (signal: Signal | null) => rendered.rerender(view(signal)) }
}

/** A container at Space, standing in Auth. */
const AUTH_SPACE = { id: 'auth', path: [{ id: 'auth', name: 'Auth' }], picked: [] }

const bodyNow = () => within(document.querySelector('[data-body]') as HTMLElement)
/** Where every fixture's item is, as its button says it. */
const GO = 'Go to part 1 · Wide · Auth'

/** Open the row of the item labelled so. */
const expand = async (label: string) => fireEvent.click(await screen.findByRole('button', { name: `More of ${label}` }))

/** One of the host's own questions, the only kind answered from the Inbox: a retired module's uninstall. */
const hostAsk = (over: Partial<InboxItem>) => item({ module: 'kehikko.modules', id: 'retired-installed', by: 'Kehikot', ...over })
const HOST_KEY = { module: 'kehikko.modules', id: 'retired-installed' }

const acts = (asked: { method: string; params: Record<string, unknown> }[]) => asked.filter((one) => one.method !== 'inbox.read' && one.method !== 'inbox.log' && one.method !== 'inbox.notices')

describe('the list', () => {
  test('reads on the greeting, says WHO before what, and says it is drawn', async () => {
    const { ready, asked } = show(readOf({ items: [item({ id: 'q', by: 'Claude', label: 'Which branch?', priority: 'urgent' }), item({ id: 'w', by: 'Queue', state: 'working', label: 'bun test' })] }))
    const needs = await screen.findByRole('region', { name: 'needs you' })
    expect(needs.querySelector('[data-by]')?.textContent).toContain('Claude')
    expect(within(needs).getByRole('img', { name: 'needs you, urgent' })).toBeTruthy()
    expect(needs.textContent).toContain('urgent')
    expect(needs.textContent).toContain('Which branch?')
    expect(needs.textContent).toContain('part 1 · Wide · Auth')
    expect(needs.querySelector('time')?.textContent).toBe('1 min')
    expect(within(screen.getByRole('region', { name: 'working' })).getByRole('img', { name: 'working' })).toBeTruthy()
    await expand('bun test')
    expect(document.querySelector('[data-byline]')?.textContent).toContain('Queue · working')
    expect(asked[0]?.method).toBe('inbox.read')
    await waitFor(() => expect(ready).toHaveBeenCalled())
  })

  test('a state is a shape of its own, named in words, never colour alone', async () => {
    show(readOf({ items: [item({ id: 'a' }), item({ id: 'w', state: 'working' }), item({ id: 'd', state: 'done' })] }))
    await screen.findByRole('img', { name: 'needs you' })
    fireEvent.click(screen.getByRole('button', { name: '1 finished' }))
    const marks = [...document.querySelectorAll('[data-mark]')]
    expect(marks.map((one) => one.getAttribute('aria-label'))).toEqual(['needs you', 'working', 'finished'])
    expect(new Set(marks.map((one) => one.innerHTML.replace(/class="[^"]*"/g, ''))).size).toBe(3)
  })

  test('a module’s strings are text, never markup', async () => {
    show(readOf({ items: [item({ id: 'x', label: '<b>bold</b> <a href="https://evil.example">link</a>' })] }))
    await screen.findByText('<b>bold</b> <a href="https://evil.example">link</a>')
    expect(document.querySelector('a')).toBeNull()
    expect(document.querySelector('b')).toBeNull()
  })

  test('All projects: another project’s rows are in the same sections, naming it first', async () => {
    show(readOf({ items: [item({ id: 'h', label: 'here', entered: 5_000 })], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o', label: 'over there' }), item({ id: 'ow', state: 'working', label: 'busy there' })] }] }))
    const needs = await screen.findByRole('region', { name: 'needs you' })
    expect([...needs.querySelectorAll('[data-label]')].map((one) => one.textContent)).toEqual(['over there', 'here'])
    expect(needs.textContent).toContain('Other · part 1 · Wide · Auth')
    expect(screen.getByRole('region', { name: 'working' }).textContent).toContain('Other · part 1')
    expect(document.querySelector('[data-elsewhere]')).toBeNull()
  })

  test('This project: other projects are left out, and one line says what needs you there and goes to All projects', async () => {
    const onFilter = mock((_: Filter) => {})
    const { asked, footers } = show(readOf({ elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o', label: 'one' }), item({ id: 'p', label: 'two' })] }] }), {}, { filter: { show: 'needs', where: 'project' }, onFilter })
    const line = await screen.findByText('2 need you in other projects')
    expect(screen.queryByText('one')).toBeNull()
    expect(document.querySelector('[data-slot="empty-title"]')?.textContent).toBe('Nothing needs you in this project')
    expect(JSON.stringify(footers.at(-1))).toContain('Nothing needs you here · 2 need you in other projects')
    expect((footers.at(-1)!.find((one) => one.id === 'next') as { disabled: string }).disabled).toBe('Nothing needs you in this project. 2 need you in other projects.')
    /* Said, not a press: the container's scope This computer is what shows every project. */
    expect(line.tagName).toBe('P')
    expect(onFilter).not.toHaveBeenCalled()
    expect(acts(asked)).toEqual([])
  })

})

describe('acts are the person’s presses, with the right params', () => {

  test('the host’s own question: whole, its choices and a reply; answered says so', async () => {
    const { asked } = show(
      readOf({
        items: [
          hostAsk({ label: 'item q', question: { text: 'Merge it?\nIt is green.', choices: ['Yes', 'No'], answered: null } }),
          item({ id: 'done-q', module: 'kehikot.codex', question: { text: 'Old?', choices: [], answered: 'Yes' } }),
        ],
      }),
    )
    expect(screen.queryByText(/Merge it\?/)).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Answer item q' }))
    expect((await screen.findByText(/Merge it\?/)).textContent).toBe('Merge it?\nIt is green.')
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.answer', params: { ...HOST_KEY, choice: 'Yes' } }]))
    const reply = screen.getAllByLabelText('Your answer')[0]!
    fireEvent.change(reply, { target: { value: 'Rebase first' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Send' })[0]!)
    await waitFor(() => expect(acts(asked)[1]).toEqual({ method: 'inbox.answer', params: { ...HOST_KEY, answer: 'Rebase first' } }))
    expect(screen.queryByRole('button', { name: 'Answer item done-q' })).toBeNull()
    await expand('item done-q')
    expect(screen.getByText('Answered: Yes')).toBeTruthy()
  })

  test('a module’s question is text with Go to it: no choices, no reply, never answered from here', async () => {
    const { asked } = show(
      readOf({
        items: [
          /* From a host before 2.120.0: `question` on a module's item, which is text here too. */
          item({ id: 'old', label: 'old way', question: { text: 'Merge it?', choices: ['Yes', 'No'], answered: null } }),
          /* From a host since: `asks`. A module calling itself the host's list name is not the host's either. */
          item({ id: 'new', label: 'new way', asks: { text: 'Rebase it?\n<b>now</b> https://x.example', count: 1 } }),
          item({ id: 'retired-installed', module: 'kehikko.modulesx', label: 'look-alike', question: { text: 'Uninstall?', choices: ['Uninstall'], answered: null } }),
        ],
      }),
    )
    await screen.findByText('old way')
    expect(screen.queryByRole('button', { name: /^Answer / })).toBeNull()
    for (const label of ['old way', 'new way', 'look-alike']) {
      await expand(label)
      expect(document.querySelector('[data-asks-text]')).not.toBeNull()
      expect(screen.queryByLabelText('Your answer')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Uninstall' })).toBeNull()
      if (label === 'new way') {
        expect(document.querySelector('[data-asks-text]')!.textContent).toBe('Rebase it?\n<b>now</b> https://x.example')
        expect(document.querySelector('[data-asks] b, [data-asks] a')).toBeNull()
      }
    }
    fireEvent.click(within(screen.getAllByText('old way')[0]!.closest('li')!).getAllByRole('button', { name: 'Go to it' })[0]!)
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'old' } }]))
    expect(asked.some((one) => one.method === 'inbox.answer')).toBe(false)
  })

  test('one conversation’s questions are one row: all readable inside, one Go to it, one Dismiss, counted once', async () => {
    const asks = (id: string, text: string, entered: number) => item({ id, label: text, entered, asks: { text, count: 3, thread: 't1' } })
    const { asked } = show(readOf({ items: [asks('a', 'First?', 1_000), asks('b', 'Second?', 3_000), asks('c', 'Third?', 2_000), item({ id: 'z', module: 'kehikot.codex', label: 'other' })] }))
    /* The newest is the row's message, and the tally counts the conversation once. */
    const label = await screen.findByText('3 questions: Second?')
    expect(document.querySelectorAll('li[data-key]')).toHaveLength(2)
    expect(screen.getByRole('region', { name: 'needs you' }).querySelector('h3')?.textContent).toContain('2')
    fireEvent.click(label)
    expect([...document.querySelectorAll('[data-asks-text]')].map((one) => one.textContent)).toEqual(['First?', 'Third?', 'Second?'])
    fireEvent.click(screen.getAllByRole('button', { name: 'Go to it' })[0]!)
    fireEvent.click(screen.getByRole('button', { name: 'dismiss 3 questions from Claude' }))
    await waitFor(() =>
      expect(acts(asked)).toEqual([
        { method: 'inbox.open', params: { module: 'kehikot.claude', id: 'b' } },
        { method: 'inbox.act', params: { do: 'dismiss', keys: ['a', 'c', 'b'].map((id) => ({ module: 'kehikot.claude', id })) } },
      ]),
    )
  })

  test('a line says what it waits for after its title; the body and a question’s own words are not said twice', async () => {
    const why = 'waiting for your permission to use EnterWorktree'
    show(
      readOf({
        items: [
          item({ id: 'run', label: 'Draw the map', detail: why, asks: { text: why, count: 1, thread: 't1' } }),
          item({ id: 'ask', label: 'Merge it?', detail: 'asks you to decide', asks: { text: 'Merge it?', count: 1, thread: 't2' } }),
          item({ id: 'work', label: 'Tidy up', state: 'working', detail: 'working' }),
        ],
      }),
    )
    const line = (await screen.findByText('Draw the map')).closest('[data-line]')!
    expect(line.querySelector('[data-label]')!.textContent).toBe('Draw the map')
    expect(line.querySelector('[data-why]')!.textContent).toBe(why)
    expect(line.querySelector('[data-label]')!.compareDocumentPosition(line.querySelector('[data-why]')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(document.querySelectorAll('[data-why]')).toHaveLength(1)
  })

  test('a declined act says the host’s sentence', async () => {
    show(readOf({ items: [item({ id: 'a', label: 'ask' })] }), { 'inbox.act': () => ({ outcome: 'declined', changed: 0, why: 'Only your own press can do that.' }) })
    fireEvent.click(await screen.findByRole('button', { name: 'dismiss ask' }))
    expect((await screen.findByRole('status')).textContent).toBe('Only your own press can do that.')
  })

  test('an unsent answer says why', async () => {
    show(readOf({ items: [hostAsk({ label: 'item q', question: { text: 'Go?', choices: ['Go'], answered: null } })] }), { 'inbox.answer': () => ({ outcome: 'declined', why: 'The session is gone.' }) })
    await expand('item q')
    fireEvent.click(await screen.findByRole('button', { name: 'Go' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Not sent: The session is gone.')
  })

  test('with other projects’ finished listed, marking them as seen is this project’s, says so, and stays in it', async () => {
    const elsewhere = [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o', state: 'done' })] }]
    const { asked } = show(readOf({ items: [item({ id: 'd', state: 'done' })], elsewhere }))
    expect(screen.queryByRole('button', { name: 'Mark finished as seen' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Mark this project’s as seen' }))
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.act', params: { do: 'seen-all', scope: 'everywhere' } }]))
    cleanup()
    show(readOf({ elsewhere }))
    await screen.findByRole('region', { name: 'finished' })
    expect(screen.queryByRole('button', { name: /as seen/ })).toBeNull()
  })

  test('another project’s row: answered and dismissed with its project; a folded one dismisses its project’s only', async () => {
    const q = hostAsk({ label: 'ask', question: { text: 'Go?', choices: ['Yes'], answered: null } })
    const many = ['m1', 'm2', 'm3'].map((id) => item({ id, module: 'kehikot.many', by: 'Many' }))
    const { asked } = show(readOf({ items: [item({ id: 'mine', module: 'kehikot.many', by: 'Many' })], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [q, ...many] }] }))
    await expand('ask')
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'dismiss ask' }))
    fireEvent.click(screen.getByRole('button', { name: 'dismiss 3 from Many in Other' }))
    await waitFor(() =>
      expect(acts(asked)).toEqual([
        { method: 'inbox.answer', params: { ...HOST_KEY, choice: 'Yes', project: 7 } },
        { method: 'inbox.act', params: { do: 'dismiss', keys: [HOST_KEY], project: 7 } },
        { method: 'inbox.act', params: { do: 'dismiss', keys: ['m1', 'm2', 'm3'].map((id) => ({ module: 'kehikot.many', id })), project: 7 } },
      ]),
    )
  })

})

describe('Next', () => {

  test('next: null says nothing needs you, and opens nothing', async () => {
    const shown = show(readOf({ items: [item({ id: 'w', state: 'working' })] }))
    await screen.findByRole('region', { name: 'working' })
    act(() => shown.rerender({ kind: 'next', next: null, n: 1 }))
    expect((await screen.findByRole('status')).textContent).toBe('Nothing needs you.')
    expect(acts(shown.asked)).toEqual([])
  })

  test('next: null from a host that keeps to this project: says so, shows what waits elsewhere, opens nothing', async () => {
    const shown = show(readOf({ elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o', label: 'over there' })] }] }))
    await screen.findByText('over there')
    act(() => shown.rerender({ kind: 'next', next: null, n: 1 }))
    expect((await screen.findByRole('status')).textContent).toBe('Nothing needs you in this project. 1 needs you in other projects.')
    expect(document.querySelector('[data-highlighted]')?.textContent).toContain('over there')
    expect(acts(shown.asked)).toEqual([])
  })

  test('a host’s next that names another project’s item is opened with its project', async () => {
    const shown = show(readOf({ elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o', label: 'over there' })] }] }))
    await screen.findByText('over there')
    act(() => shown.rerender({ kind: 'next', next: { module: 'kehikot.claude', id: 'o' }, n: 1 }))
    await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'o', project: 7 } }]))
  })

  test('the footer’s Next goes down the list, through other projects', async () => {
    const presses: Presses = createRef() as Presses
    const shown = show(readOf({ items: [item({ id: 'a', entered: 5_000 })], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o' })] }], next: { module: 'kehikot.claude', id: 'a' } }), {}, { presses })
    await screen.findByRole('region', { name: 'needs you' })
    expect(JSON.stringify(shown.footers.at(-1))).toContain('2 need you')
    act(() => presses.current?.next())
    act(() => presses.current?.next())
    await waitFor(() =>
      expect(acts(shown.asked)).toEqual([
        { method: 'inbox.open', params: { module: 'kehikot.claude', id: 'o', project: 7 } },
        { method: 'inbox.open', params: { module: 'kehikot.claude', id: 'a' } },
      ]),
    )
  })

  test('changed: read again', async () => {
    const shown = show(readOf())
    await waitFor(() => expect(shown.asked.filter((one) => one.method === 'inbox.read')).toHaveLength(1))
    act(() => shown.rerender({ kind: 'changed', next: null, n: 1 }))
    await waitFor(() => expect(shown.asked.filter((one) => one.method === 'inbox.read')).toHaveLength(2))
  })

  test('the footer: the count and Next beside it; Next pressed there goes to the next thing', async () => {
    const presses: Presses = createRef() as Presses
    const shown = show(readOf({ items: [item({ id: 'a' }), item({ id: 'b' }), item({ id: 'w', state: 'working' })], next: { module: 'kehikot.claude', id: 'a' } }), {}, { presses })
    await screen.findByRole('region', { name: 'needs you' })
    await waitFor(() => expect(JSON.stringify(shown.footers.at(-1))).toContain('2 need you · 1 working'))
    const next = shown.footers.at(-1)!.find((one) => one.id === 'next') as { disabled: string | null; actsOn: string }
    expect(next.disabled).toBeNull()
    expect(next.actsOn).toBe('count')
    expect((next as unknown as { label: string }).label).toBe('Go to next')
    expect((next as unknown as { tooltip: string }).tooltip).toStartWith(`${GO}: the next thing in the list that needs you.`)
    act(() => presses.current?.next())
    await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'a' } }]))
  })

  test('a host that draws no footer: the page draws the count and Next itself', async () => {
    const shown = show(readOf({ items: [item({ id: 'a' })], next: { module: 'kehikot.claude', id: 'a' } }), {}, { host: { drawsFooter: false } })
    const foot = await waitFor(() => {
      const found = document.querySelector('[data-own-footer]')
      if (!found) throw new Error('no footer yet')
      return found as HTMLElement
    })
    expect(foot.textContent).toContain('1 needs you')
    expect(within(foot).getByRole('button', { name: 'Go to next' }).title).toStartWith(`${GO}: `)
    fireEvent.click(within(foot).getByRole('button', { name: 'Go to next' }))
    await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'a' } }]))
    expect(shown.footers).toEqual([])
  })
})

describe('reading in a small container', () => {
  const small = { box: { height: 56 } }
  const press = async () => within(await waitFor(() => document.querySelector('[data-small-line]') as HTMLElement)).getAllByRole('button')[0]!

  test('the host’s question is answered there, and what was typed is kept', async () => {
    const { asked } = show(readOf({ items: [hostAsk({ label: 'item q', question: { text: 'Merge it?', choices: ['Yes'], answered: null } })] }), {}, small)
    await screen.findByText('item q')
    fireEvent.click(await press())
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'half' } })
    fireEvent.click(await press())
    fireEvent.click(await press())
    expect((screen.getByLabelText('Your answer') as HTMLTextAreaElement).value).toBe('half')
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.answer', params: { ...HOST_KEY, choice: 'Yes' } }]))
  })

  test('what is read stays the one shown when another comes first; pressed again, the first is back', async () => {
    let read = readOf({ items: [item({ id: 'a', label: 'reading this' })] })
    const shown = show(read, { 'inbox.read': () => read }, small)
    await screen.findByText('reading this')
    fireEvent.click(await press())
    read = readOf({ rev: 2, items: [item({ id: 'u', label: 'more pressing', priority: 'urgent' }), item({ id: 'a', label: 'reading this' })] })
    await act(async () => shown.rerender({ kind: 'changed', next: null, n: 1 }))
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy()
    expect(bodyNow().getByText('reading this')).toBeTruthy()
    fireEvent.click(await press())
    expect((await press()).textContent).toContain('more pressing')
    expect(document.querySelector('[data-body]')).toBeNull()
  })

  test('what is read goes: the next one shown is closed, never opened by itself', async () => {
    let read = readOf({ items: [item({ id: 'a', label: 'reading this' }), item({ id: 'b', label: 'another' })] })
    const shown = show(read, { 'inbox.read': () => read }, small)
    await screen.findByText('reading this')
    fireEvent.click(await press())
    read = readOf({ rev: 2, items: [item({ id: 'b', label: 'another' })] })
    await act(async () => shown.rerender({ kind: 'changed', next: null, n: 1 }))
    expect((await press()).textContent).toContain('another')
    expect((await press()).getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('[data-body]')).toBeNull()
  })

  test('a declined act is said under what is read', async () => {
    show(readOf({ items: [item({ id: 'a' })] }), { 'inbox.act': () => ({ outcome: 'declined', changed: 0, why: 'Only your own press.' }) }, small)
    await screen.findByText('item a')
    fireEvent.click(await press())
    fireEvent.click(bodyNow().getByRole('button', { name: 'Dismiss' }))
    expect((await screen.findByRole('status')).textContent).toBe('Only your own press.')
  })
})

describe('a small container across projects', () => {
  test('its one line is the list’s first, naming its project, and its button goes there', async () => {
    const { asked } = show(readOf({ items: [item({ id: 'a', entered: 5_000 })], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o', label: 'over there' })] }], next: { module: 'kehikot.claude', id: 'a' } }), {}, { box: { height: 56 } })
    const line = await waitFor(() => {
      const found = document.querySelector('[data-small-line]')
      if (!found) throw new Error('not yet')
      return found as HTMLElement
    })
    expect(line.textContent).toContain('2 need you')
    expect(line.textContent).toContain('Other · Claude · needs you')
    fireEvent.click(within(line).getByRole('button'))
    expect(acts(asked)).toEqual([])
    fireEvent.click(bodyNow().getByRole('button', { name: `${GO} in Other` }))
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'o', project: 7 } }]))
  })
})

describe('a host older than the Inbox', () => {
  test('its greeting does not list the Inbox: one sentence, nothing read, no header items', async () => {
    const shown = show(readOf({ items: [item({ id: 'a' })] }), {}, { host: { answers: ['state.set', 'view.goto'] } })
    expect((await screen.findByText(OLD_HOST)).textContent).toBe(OLD_HOST)
    expect(shown.asked).toEqual([])
    expect(shown.headers.at(-1)).toEqual([])
    expect(JSON.stringify(shown.footers.at(-1))).toContain('Inbox is in Kehikot’s bar')
    await waitFor(() => expect(shown.ready).toHaveBeenCalled())
  })

  test('it refuses inbox.read as too old: the same sentence', async () => {
    show(readOf(), {
      'inbox.read': () => {
        throw new HostRefused({ reason: 'unknown-method', error: 'unknown method inbox.read', declined: 'host-too-old', since: '2.79.0' })
      },
    })
    expect(await screen.findByText(OLD_HOST)).toBeTruthy()
    expect(screen.queryByRole('region')).toBeNull()
  })
})

describe('the header', () => {
  test('declares its one switch, on the filter it is given: where is the container’s scope', async () => {
    const shown = show(readOf(), {}, { filter: { show: 'needs', where: 'here' } })
    await waitFor(() => expect(shown.headers.length).toBeGreaterThan(0))
    const items = shown.headers.at(-1) as { id: string; value: string }[]
    expect(items.map((one) => [one.id, one.value])).toEqual([['show', 'needs']])
  })
})

describe('an empty Inbox', () => {
  const empty = () => document.querySelector('[data-slot="empty"]') as HTMLElement | null
  const seen = async () => {
    await waitFor(() => {
      if (!empty()) throw new Error('not yet')
    })
    return empty() as HTMLElement
  }

  test('with everything shown: the icon, a title and a line, and no button', async () => {
    show(readOf())
    const shown = await seen()
    expect(shown.querySelector('[data-slot="empty-icon"] svg')).not.toBeNull()
    expect(shown.querySelector('[data-slot="empty-title"]')?.textContent).toBe('Nothing needs you')
    expect(shown.querySelector('[data-slot="empty-description"]')?.textContent).toBe('Nothing in any project right now.')
    expect(within(shown).queryByRole('button')).toBeNull()
  })

  test('because of the filter: says so, and a button shows everything', async () => {
    const onFilter = mock((_: Filter) => {})
    show(readOf({ items: [item({ id: 'w', state: 'working' })] }), {}, { filter: { show: 'needs', where: 'everywhere' }, onFilter })
    const shown = await seen()
    expect(shown.querySelector('[data-slot="empty-description"]')?.textContent).toContain('Only what needs you is shown')
    fireEvent.click(within(shown).getByRole('button', { name: 'Show everything' }))
    expect(onFilter).toHaveBeenCalledWith({ show: 'all', where: 'everywhere' })
  })

  test('because of the scope: says to set the container’s scope to Project, and offers no switch of its own', async () => {
    show(readOf({ items: [item({ id: 'o', place: { space: [{ id: 'billing', name: 'Billing' }] } })] }), {}, { host: { context: { scope: 'epic', space: AUTH_SPACE } as unknown as Host['context'] } })
    const shown = await seen()
    expect(shown.querySelector('[data-slot="empty-description"]')?.textContent).toContain('scope to Project')
    expect(within(shown).queryByRole('button')).toBeNull()
  })

  test('a small container: just "Nothing needs you" in the line', async () => {
    show(readOf(), {}, { box: { height: 56 } })
    const line = await waitFor(() => {
      const found = document.querySelector('[data-small-line]')
      if (!found) throw new Error('not yet')
      return found as HTMLElement
    })
    expect(line.textContent).toBe('Nothing needs you')
    expect(empty()).toBeNull()
  })
})

describe('an offer to take the person somewhere (go)', () => {
  const offer = (over: Partial<Parameters<typeof item>[0]> = {}) =>
    item({ id: 'offer:1', module: 'kehikot.codex', by: 'Codex', state: 'done', label: 'The failing test is in the auth epic, part 3', go: {}, ...over })

  test('a primary Take me there beside dismiss; pressing it is inbox.open', async () => {
    const { asked } = show(readOf({ items: [offer()] }))
    const go = await screen.findByRole('button', { name: 'Take me there' })
    expect(go.getAttribute('data-go')).toBe('')
    expect(screen.getByRole('button', { name: 'dismiss The failing test is in the auth epic, part 3' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'offers to show you' })).toBeTruthy()
    fireEvent.click(go)
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.codex', id: 'offer:1' } }]))
  })

  test('the host’s label, as text', async () => {
    show(readOf({ items: [offer({ go: { label: '<b>Show me</b>' } })] }))
    expect(await screen.findByRole('button', { name: '<b>Show me</b>' })).toBeTruthy()
    expect(document.querySelector('b')).toBeNull()
  })

  test('dismiss works as for any item', async () => {
    const { asked } = show(readOf({ items: [offer()] }))
    fireEvent.click(await screen.findByRole('button', { name: 'dismiss The failing test is in the auth epic, part 3' }))
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.act', params: { do: 'dismiss', keys: [{ module: 'kehikot.codex', id: 'offer:1' }] } }]))
  })

  test('pressing its row only opens it; its button is there too, primary', async () => {
    const { asked } = show(readOf({ items: [offer()] }))
    fireEvent.click(await screen.findByText('The failing test is in the auth epic, part 3'))
    expect(acts(asked)).toEqual([])
    const there = bodyNow().getByRole('button', { name: 'Take me there' })
    expect(there.className.split(' ')).toContain('bg-primary')
    expect(bodyNow().queryByRole('button', { name: 'Mark as seen' })).toBeNull()
    fireEvent.click(there)
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.codex', id: 'offer:1' } }]))
  })

  test('an ordinary item has no Take me there', async () => {
    show(readOf({ items: [item({ id: 'a', label: 'ask' })] }))
    await screen.findByText('ask')
    expect(document.querySelector('[data-go]')).toBeNull()
  })

  test('another project’s offer goes there with its project', async () => {
    const { asked } = show(readOf({ elsewhere: [{ project: { id: 7, name: 'Other' }, items: [offer()] }] }))
    fireEvent.click(await screen.findByRole('button', { name: 'Take me there' }))
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.codex', id: 'offer:1', project: 7 } }]))
  })

  test('the one-line container shows it as the press action', async () => {
    const { asked } = show(readOf({ items: [offer()] }), {}, { box: { height: 56 } })
    const line = await waitFor(() => {
      const found = document.querySelector('[data-small-line]')
      if (!found) throw new Error('not yet')
      return found as HTMLElement
    })
    expect(line.textContent).toContain('Codex · offers to show you')
    fireEvent.click(within(line).getByRole('button', { name: /offers to show you/ }))
    expect(document.querySelector('[data-full]')?.textContent).toBe('The failing test is in the auth epic, part 3')
    expect(acts(asked)).toEqual([])
    fireEvent.click(within(line).getByRole('button', { name: 'Take me there' }))
    await waitFor(() => expect(acts(asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.codex', id: 'offer:1' } }]))
  })
})

describe('one row an item', () => {
  const asking = (over = {}) => hostAsk({ label: 'ask', question: { text: 'Merge it?', choices: ['Yes', 'No'], answered: null }, ...over })
  const bodies = () => [...document.querySelectorAll('[data-body]')]
  const lineOf = (label: string) => screen.getAllByText(label).find((one) => one.hasAttribute('data-label'))!.closest('button')!

  test('closed by default in every section, Earlier too: a mark, the place, who, the message and the time, and nothing else', async () => {
    show(
      readOf({ items: [asking(), item({ id: 'w', state: 'working' }), item({ id: 'd', state: 'done' }), item({ id: 's', state: 'done', seen: true, label: 'seen thing' })], earlier: 1 }),
      { 'inbox.log': () => ({ rows: [{ key: 'k1', module: 'kehikot.claude', id: 'old', by: 'Claude', label: 'old thing', what: 'finished', where: 'Wide', at: 60_000 }], more: false, total: 1 }) },
    )
    fireEvent.click(await screen.findByRole('button', { name: /Earlier in this project/ }))
    fireEvent.click(screen.getByRole('button', { name: '1 finished' }))
    await screen.findByText('old thing')
    expect(bodies()).toEqual([])
    const rows = [...document.querySelectorAll('li[data-key]')]
    expect(rows).toHaveLength(5)
    for (const row of rows) {
      expect(row.children).toHaveLength(1)
      for (const part of ['[data-place]', '[data-by]', '[data-label]', 'time', '[data-expand]']) expect(row.querySelector(part)).not.toBeNull()
      expect(row.querySelector('time')!.getAttribute('title')).toMatch(/^\w{3} \d+ \w{3} \d{4}, \d\d:\d\d$/)
    }
  })

  test('pressing the row opens it and again closes it, one open at a time, and goes nowhere; so does its chevron', async () => {
    const { asked } = show(readOf({ items: [item({ id: 'a', label: 'first', detail: 'all of it' }), item({ id: 'b', label: 'second' })] }))
    await expand('first')
    expect(bodies()).toHaveLength(1)
    expect(bodies()[0]!.textContent).toContain('all of it')
    const chevron = screen.getByRole('button', { name: 'Less of first' })
    expect(chevron.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(chevron.getAttribute('aria-controls')!)).toBe(bodies()[0] as HTMLElement)
    await expand('second')
    expect(bodies()).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'More of first' }).getAttribute('aria-expanded')).toBe('false')
    const row = lineOf('first')
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(row.hasAttribute('aria-controls')).toBe(false)
    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(row.getAttribute('aria-controls')!)).toBe(bodies()[0] as HTMLElement)
    expect(bodies()[0]!.textContent).toContain('all of it')
    expect(screen.getByRole('button', { name: 'More of second' })).toBeTruthy()
    fireEvent.click(row)
    expect(bodies()).toEqual([])
    expect(asked.map((one) => one.method)).toEqual(['inbox.read', 'inbox.notices'])
  })

  test('no press on any row, in any section, folded, another project’s, asking or finished, asks the host anything', async () => {
    const many = ['m1', 'm2', 'm3'].map((id) => item({ id, module: 'kehikot.many', by: 'Many' }))
    const { asked } = show(
      readOf({
        items: [asking(), ...many, item({ id: 'p', project: true, label: 'project one' }), item({ id: 'w', state: 'working' }), item({ id: 'd', state: 'done' }), item({ id: 'o', module: 'kehikot.codex', state: 'done', go: {} })],
        elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'z', label: 'theirs' }), item({ id: 'zd', state: 'done', label: 'theirs done' })] }],
      }),
    )
    await screen.findByText('ask')
    for (const press of [...document.querySelectorAll<HTMLElement>('[data-row]')]) fireEvent.click(press)
    /* The fold is open now: its members too. */
    for (const label of ['m2', 'm3']) fireEvent.click(lineOf(`item ${label}`))
    expect(bodies()).toHaveLength(1)
    expect(asked.map((one) => one.method)).toEqual(['inbox.read', 'inbox.notices'])
    /* A row's press is a native button, so Enter and Space are that press. */
    for (const press of document.querySelectorAll('[data-row]')) expect([press.tagName, press.getAttribute('type'), press.hasAttribute('aria-expanded')]).toEqual(['BUTTON', 'button', true])
    /* And nothing that goes there is inside one, or on the line of anything but an offer. */
    expect(document.querySelectorAll('[data-row] [data-go-there], [data-row] [data-go], [data-line] [data-go-there]')).toHaveLength(0)
    expect(document.querySelectorAll('[data-line] [data-go]')).toHaveLength(1)
  })

  test('what finished is one folded line under what needs you; unfolding marks each seen, with its project, and keeps the rows until folded', async () => {
    const { asked } = show(readOf({ items: [item({ id: 'd', state: 'done', label: 'built' }), item({ id: 'a', label: 'ask me' })], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'zd', state: 'done', label: 'theirs' })] }] }))
    const fold = await screen.findByRole('button', { name: '2 finished' })
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('built')).toBeNull()
    const order = [...document.querySelectorAll('[data-section]')].map((one) => one.getAttribute('data-section'))
    expect(order.indexOf('finished')).toBeGreaterThan(order.indexOf('needs'))
    expect(acts(asked)).toEqual([])
    fireEvent.click(fold)
    await waitFor(() =>
      expect(acts(asked)).toEqual([
        { method: 'inbox.act', params: { do: 'seen', keys: [{ module: 'kehikot.claude', id: 'd' }] } },
        { method: 'inbox.act', params: { do: 'seen', keys: [{ module: 'kehikot.claude', id: 'zd' }], project: 7 } },
      ]),
    )
    expect(screen.getByRole('button', { name: '2 finished' }).getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(screen.getByText('built'))
    expect(bodies()[0]!.textContent).not.toContain('not seen yet')
    expect(bodyNow().queryByRole('button', { name: 'Mark as seen' })).toBeNull()
    expect(screen.getByText('theirs')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '2 finished' }))
    expect(screen.queryByText('built')).toBeNull()
    fireEvent.click(screen.getByText('ask me'))
    expect(bodyNow().queryByRole('button', { name: 'Mark as seen' })).toBeNull()
    expect(bodies()[0]!.textContent).not.toContain('not seen yet')
    /* In words in the body only: no icon of it on the line, by the pointer. */
    expect([...document.querySelectorAll('[data-act]')].map((one) => one.getAttribute('data-act')).filter((one) => one !== 'dismiss')).toEqual([])
  })

  test('a question that is the message is said once in the body', async () => {
    show(readOf({ items: [asking({ label: 'Merge it?' })] }))
    await expand('Merge it?')
    expect(bodies()[0]!.textContent!.split('Merge it?')).toHaveLength(2)
    expect(bodies()[0]!.querySelector('[data-full]')).toBeNull()
  })

  test('urgent has its own shape beside its word, for a width with no room for the word', async () => {
    show(readOf({ items: [item({ id: 'a', priority: 'urgent' }), item({ id: 'b' })] }))
    await screen.findByText('item a')
    const [urgent, plain] = [...document.querySelectorAll('[data-mark]')].map((one) => one.innerHTML)
    expect(urgent).not.toBe(plain)
    expect(document.querySelector('li[data-key]')!.textContent).toContain('urgent')
  })

  test('Right opens and Left closes, and neither goes anywhere', async () => {
    const { asked } = show(readOf({ items: [item({ id: 'a', label: 'first' })] }))
    await screen.findByText('first')
    fireEvent.keyDown(lineOf('first'), { key: 'ArrowRight' })
    expect(bodies()).toHaveLength(1)
    fireEvent.keyDown(lineOf('first'), { key: 'ArrowLeft' })
    expect(bodies()).toHaveLength(0)
    expect(acts(asked)).toEqual([])
  })

  test('the body has every act in words: go there, stop showing, dismiss', async () => {
    const { asked } = show(readOf({ items: [item({ id: 'a', label: 'first', mutable: true })] }))
    await expand('first')
    const body = within(bodies()[0] as HTMLElement)
    expect(body.getByRole('button', { name: GO })).toBeTruthy()
    expect(body.getByRole('button', { name: 'Stop showing Claude here' })).toBeTruthy()
    fireEvent.click(body.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(acts(asked)[0]?.params).toEqual({ do: 'dismiss', keys: [{ module: 'kehikot.claude', id: 'a' }] }))
  })

  test('Next opens the row it goes to, and unfolds the one it is in; folding that closes it', async () => {
    const many = ['m1', 'm2', 'm3'].map((id) => item({ id, label: id }))
    const shown = show(readOf({ items: many }))
    await screen.findByRole('button', { name: 'Show all 3 from Claude' })
    act(() => shown.rerender({ kind: 'next', next: { module: 'kehikot.claude', id: 'm2' }, n: 1 }))
    await screen.findByRole('button', { name: 'Less of m2' })
    expect(document.querySelector('[data-highlighted] [data-body]')?.textContent).toContain('m2')
    fireEvent.click(screen.getByRole('button', { name: 'Fold 3 from Claude' }))
    expect(document.querySelector('[data-body]')).toBeNull()
    expect(screen.queryByText('m2')).toBeNull()
  })

  test('a draft reply survives closing, another row, a reread in a new order and a small container', async () => {
    let read = readOf({ items: [asking(), item({ id: 'b', label: 'second' })] })
    const fake = fakeHost({ 'inbox.read': () => read, 'inbox.answer': () => ({ outcome: 'sent', why: '' }) })
    const at = (signal: Signal | null, height = 600) => <Screen host={fake.host} api={fake.api} filter={DEFAULT_FILTER} signal={signal} box={{ height }} now={() => 120_000} />
    const view = render(at(null))
    await expand('ask')
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'half a tho' } })
    await expand('second')
    expect(screen.queryByLabelText('Your answer')).toBeNull()
    read = readOf({ rev: 2, items: [item({ id: 'first-now', label: 'urgent', priority: 'urgent' }), asking(), item({ id: 'b', label: 'second' })] })
    view.rerender(at({ kind: 'changed', next: null, n: 1 }))
    await screen.findAllByText('urgent', { selector: '[data-label]' })
    view.rerender(at({ kind: 'changed', next: null, n: 1 }, 50))
    await waitFor(() => expect(document.querySelector('[data-small-line]')).not.toBeNull())
    view.rerender(at({ kind: 'changed', next: null, n: 1 }))
    /* Three of one module now: folded, and the row that is open keeps it unfolded. */
    await screen.findByRole('button', { name: 'Less of second' })
    await expand('ask')
    expect((screen.getByLabelText('Your answer') as HTMLTextAreaElement).value).toBe('half a tho')
    /* Sent, it is gone; and the same item asking something else starts empty. */
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect((screen.getByLabelText('Your answer') as HTMLTextAreaElement).value).toBe(''))
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'for the first' } })
    read = readOf({ rev: 3, items: [asking({ question: { text: 'Rebase it?', choices: [], answered: null } })] })
    view.rerender(at({ kind: 'changed', next: null, n: 2 }))
    await screen.findByText('Rebase it?')
    expect((screen.getByLabelText('Your answer') as HTMLTextAreaElement).value).toBe('')
  })

  test('the open project is not named on its own rows, another’s once', async () => {
    show(
      readOf({ items: [item({ id: 'p', label: 'mine', project: true, where: 'Kehikot', place: undefined })], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'z', label: 'theirs', where: 'Other', place: undefined })] }] }),
      {},
      { host: { project: 'Kehikot' } },
    )
    await screen.findByText('mine')
    expect([...document.querySelectorAll('[data-line]')].map((one) => one.querySelector('[data-place]')?.textContent ?? null)).toEqual([null, 'Other'])
  })
})

describe('the container’s scope is what the Inbox shows (one rule, no Inbox exemption)', () => {
  const at = (...ids: string[]) => ({ space: ids.map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1) })) })
  const read = readOf({
    items: [
      item({ id: 'a', module: 'kehikot.a', by: 'A', label: 'in auth', place: at('auth') }),
      item({ id: 'e', module: 'kehikot.e', by: 'E', label: 'deep in errors', place: at('auth', 'login', 'errors') }),
      item({ id: 'b', module: 'kehikot.b', by: 'B', label: 'in billing', place: at('billing') }),
      item({ id: 'p', module: 'kehikot.p', by: 'P', label: 'about the project', project: true }),
    ],
  })
  const spaceAt = (...ids: string[]) => ({ id: ids.at(-1)!, path: ids.map((id) => ({ id, name: id })), picked: [] })
  const labels = ['in auth', 'deep in errors', 'in billing', 'about the project']
  const shown = () => labels.filter((label) => screen.queryByText(label) !== null)

  for (const [name, ids, expected] of [
    ['Space at depth 1: Auth and everything under it', ['auth'], ['in auth', 'deep in errors']],
    ['Space at depth 3: Errors alone', ['auth', 'login', 'errors'], ['deep in errors']],
  ] as const) {
    test(name, async () => {
      show(read, {}, { host: { context: { scope: 'epic', space: spaceAt(...ids) } as unknown as Host['context'] } })
      await screen.findByText(expected[0])
      expect(shown()).toEqual([...expected])
    })
  }

  test('Project: the whole project', async () => {
    show(read, {}, { host: { context: { scope: 'project', space: null } as unknown as Host['context'] } })
    await screen.findByText('in auth')
    expect(shown()).toEqual(labels)
  })
})

const target = { module: 'kehikot.claude', session: 'source' }
const replies = async () => {
  const presses: Presses = { current: null }
  const question = (entered: number) => item({ id: 'q', entered, label: 'Branch', asks: { text: 'Which branch?', count: 1, choices: ['Main'], answerHere: true } })
  const other = item({ id: 'other', label: 'Another item' })
  let read = { ...readOf(), items: [question(2000), { ...other, writeTo: target }] }
  const view = show(read, {
    'inbox.read': () => read,
    'inbox.answer': params => {
      if (params.answer) return { outcome: 'declined', why: 'Session unavailable' }
      read = readOf({ rev: 2, items: [other] })
      return { outcome: 'sent' }
    },
    'inbox.say': () => ({ outcome: 'sent' }),
  }, { box: { width: 300, height: 500 }, presses, host: { answers: ['inbox.read', 'inbox.answer', 'inbox.say'] } })
  return {
    ...view, presses,
    group: async () => {
      const pair = ['First', 'Second'].map((label, index) => item({
        id: label, label, entered: 1000 + index,
        asks: { text: label, count: 2, thread: 'group', answerHere: true, choices: ['Yes', 'No'] },
      }))
      read = readOf({ rev: 2, items: pair })
      await act(async () => view.rerender({ kind: 'changed', next: null, n: 1 }))
      fireEvent.click(await screen.findByText('2 questions: Second'))
    },
    change: async (replace = false) => {
      if (replace) read = readOf({ rev: 2, items: [question(3000), other] })
      await act(async () => view.rerender({ kind: 'changed', next: null, n: 1 }))
    },
    end: async () => cleanup(),
  }
}
const replyField = () => screen.getByLabelText('Your answer') as HTMLTextAreaElement
const clickButton = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const typeInto = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })

runFeatures({
  ...journeyFeature('replies'),
  runner: { describe, test },
  world: replies,
  steps: defineSteps<Awaited<ReturnType<typeof replies>>>(step => {
    step('I press Write on an item without a question', async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Write Another item' }))
    })
    step('I type a message and press Enter', () => {
      typeInto('Message to Claude', 'Please check')
      fireEvent.keyDown(screen.getByLabelText('Message to Claude'), { key: 'Enter' })
    })
    step('the item stays open and only its conversation receives the message', async ({ asked }) => {
      await screen.findByText('Message sent.')
      expect(screen.getByLabelText('Message to Claude')).toBeTruthy()
      expect(acts(asked)).toEqual([{ method: 'inbox.say', params: { to: target, body: 'Please check' } }])
    })
    step('I open a question in a narrow Inbox', () => expand('Branch'))
    step('only this item, Back and both ways to reply are shown', () => {
      expect(screen.queryByText('Another item')).toBeNull()
      expect(screen.getByText('Back')).toBeTruthy()
      expect(replyField().value).toBe('')
      expect(screen.getByText('Main')).toBeTruthy()
    })
    step('I press 1 outside the editor', () => fireEvent.keyDown(document.body, { key: '1' }))
    step('I type digits and press Escape', () => {
      expect(fireEvent.keyDown(replyField(), { key: '1' })).toBe(true)
      typeInto('Your answer', '123')
      fireEvent.keyDown(replyField(), { key: 'Escape' })
    })
    step('the list returns without sending anything', ({ asked }) => {
      expect(screen.getByText('Another item')).toBeTruthy()
      expect(acts(asked)).toEqual([])
    })
    step('the digits are still in my draft', () => expect(replyField().value).toBe('123'))
    step('I press Enter in the editor', () => fireEvent.keyDown(replyField(), { key: 'Enter' }))
    step('the digits are sent as text', ({ asked }) => {
      expect(acts(asked)).toEqual([{ method: 'inbox.answer', params: { module: 'kehikot.claude', id: 'q', answer: '123' } }])
    })
    step('I compose text and use modified or repeated digits', () => {
      typeInto('Your answer', 'draft')
      fireEvent.keyDown(replyField(), { key: 'Enter', isComposing: true })
      fireEvent.keyDown(replyField(), { key: 'Escape', isComposing: true })
      for (const flags of [{ isComposing: true }, { ctrlKey: true }, { repeat: true }, { altKey: true }, { shiftKey: true }, { metaKey: true }]) {
        fireEvent.keyDown(document.body, { key: '1', ...flags })
      }
      fireEvent.keyDown(document.body, { key: '9' })
    })
    step('no answer is sent and the question stays open', ({ asked }) => {
      expect(screen.getAllByLabelText('Your answer').length).toBeGreaterThan(0)
      expect(acts(asked)).toEqual([])
    })
    step('I open two questions in one conversation', world => world.group())
    step('I press 2 on the second question', () => {
      fireEvent.keyDown(screen.getAllByRole('button', { name: 'Yes' })[1]!, { key: '2' })
    })
    step('only its second choice goes to the host', ({ asked }) => {
      expect(acts(asked)).toEqual([{ method: 'inbox.answer', params: { module: 'kehikot.claude', id: 'Second', choice: 'No' } }])
    })
    step('I press the suggestion', () => clickButton('Main'))
    step('the host receives the choice without a separate dismissal', ({ asked }) => {
      expect(acts(asked)).toEqual([{ method: 'inbox.answer', params: { module: 'kehikot.claude', id: 'q', choice: 'Main' } }])
    })
    step('the closed question disappears', async world => {
      await world.change()
      expect(screen.queryByText('Which branch?')).toBeNull()
      expect(screen.getByText('Another item')).toBeTruthy()
    })
    step('I type a reply and the host declines it', () => {
      typeInto('Your answer', 'Use a new branch')
      clickButton('Send')
    })
    step('I see the reason and my draft', async ({ asked }) => {
      expect(await screen.findByText('Not sent: Session unavailable')).toBeTruthy()
      expect(acts(asked)).toEqual([{ method: 'inbox.answer', params: { module: 'kehikot.claude', id: 'q', answer: 'Use a new branch' } }])
      expect(replyField().value).toBe('Use a new branch')
    })
    step('I go back and reopen the question', async () => {
      clickButton('Back')
      await expand('Branch')
    })
    step('my words remain', () => expect(replyField().value).toBe('Use a new branch'))
    step('a replacement arrives under the same key', world => world.change(true))
    step('the answer field is empty', () => expect(replyField().value).toBe(''))
    step('I write a separate message from the footer', ({ presses, footers }) => {
      expect(footers.at(-1)?.find(one => one.id === 'write')).toMatchObject({ label: 'Write to…' })
      act(() => presses.current?.write())
      typeInto('Module ID', 'kehikot.codex')
      typeInto('Session ID', 'example-session')
      typeInto('Message', 'Check the tests')
      clickButton('Send')
    })
    step('only that session receives the message and the question stays', async ({ asked }) => {
      await screen.findByText('Which branch?')
      expect(acts(asked)).toEqual([{ method: 'inbox.say', params: { to: { module: 'kehikot.codex', session: 'example-session' }, body: 'Check the tests' } }])
    })
  }),
})

describe('writing from an item', () => {
  const host = { answers: ['inbox.read', 'inbox.say', 'inbox.answer'] }
  const field = () => screen.getByLabelText('Message to Claude') as HTMLTextAreaElement
  const row = { ...item({ id: 'same', label: 'Here' }), writeTo: target }

  test('another agent’s request stays open, with drafts and delivery scoped by project', async () => {
    const remote = { ...row, label: 'There', asks: { text: 'Ask the other agent', count: 1, choices: ['Approve'], thread: 'opaque' } }
    const { asked } = show({ ...readOf(), items: [row], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [remote] }] },
      { 'inbox.say': () => ({ outcome: 'declined', why: 'Session unavailable' }) }, { host })
    fireEvent.click(await screen.findByRole('button', { name: 'Write Here' }))
    typeInto('Message to Claude', 'Local')
    clickButton('Write There')
    expect(field().value).toBe('')
    expect(screen.queryByText('Approve')).toBeNull()
    typeInto('Message to Claude', 'Remote')
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true })
    expect(acts(asked)).toEqual([])
    clickButton('Send')
    await screen.findByRole('alert')
    expect(field().value).toBe('Remote')
    expect(acts(asked)).toEqual([{ method: 'inbox.say', params: { to: target, body: 'Remote', project: 7 } }])
    clickButton('Write Here')
    expect(field().value).toBe('Local')
  })

  test('a new recipient never inherits the previous draft', async () => {
    let source = row
    const view = show(readOf(), { 'inbox.read': () => ({ ...readOf({ rev: source === row ? 1 : 2 }), items: [source] }) }, { host })
    await expand('Here')
    typeInto('Message to Claude', 'Private')
    source = { ...row, writeTo: { ...target, session: 'next' } }
    await act(async () => view.rerender({ kind: 'changed', next: null, n: 1 }))
    await waitFor(() => expect(field().value).toBe(''))
  })

  for (const [name, writeTo] of Object.entries({ missing: undefined, invalid: { module: 'bad module', session: 'x' }, empty: { ...target, session: ' ' } })) {
    test(name + ' address never falls back to the thread or item ID', async () => {
      const entry = { ...row, writeTo, asks: { text: 'Permission?', count: 1, thread: 'session' } }
      show({ ...readOf(), items: [entry] }, {}, { host })
      await expand('Here')
      expect(screen.queryByRole('textbox')).toBeNull()
      expect(screen.queryByText('Send')).toBeNull()
    })
  }

  test('a host without say does not offer a write action', async () => {
    show({ ...readOf(), items: [row] })
    await expand('Here')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  test('a personal question with a destination still uses answer in a short container', async () => {
    const entry = { ...row, asks: { text: 'Which?', count: 1, answerHere: true } }
    const { asked } = show({ ...readOf(), items: [entry] }, {}, { host, box: { height: 56 } })
    fireEvent.click(await screen.findByRole('button', { name: 'Answer Here' }))
    typeInto('Your answer', 'yes')
    clickButton('Send')
    expect(acts(asked)).toEqual([{ method: 'inbox.answer', params: { module: row.module, id: row.id, answer: 'yes' } }])
  })
})

test('mixed conversation keeps separate messages and personal answers on their own items', async () => {
  const asks = { text: 'First?', count: 2, thread: 'opaque', choices: ['Yes'] }
  const first = { ...item({ id: 'one', label: 'First?', asks }), writeTo: target }
  const second = { ...item({ id: 'two', label: 'Second?', entered: 2000, asks: { ...asks, text: 'Second?', answerHere: true } }), writeTo: target }
  const { asked } = show({ ...readOf(), items: [first, second] }, { 'inbox.say': () => ({ outcome: 'sent' }) },
    { host: { answers: ['inbox.read', 'inbox.say', 'inbox.answer'] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Answer 2 questions: Second?' }))
  fireEvent.keyDown(document.body, { key: '1' })
  expect(acts(asked)).toEqual([])
  typeInto('Your answer', 'Keep this')
  typeInto('Message to Claude', 'Separate')
  fireEvent.keyDown(screen.getByLabelText('Message to Claude'), { key: 'Enter' })
  await screen.findByText('Message sent.')
  expect(replyField().value).toBe('Keep this')
  fireEvent.keyDown(replyField(), { key: 'Enter' })
  expect(acts(asked)).toEqual([
    { method: 'inbox.say', params: { to: target, body: 'Separate' } },
    { method: 'inbox.answer', params: { module: target.module, id: 'two', answer: 'Keep this' } },
  ])
})

test('an unaddressed system decision offers only its own existing actions', async () => {
  const decision = item({ module: 'kehikko.decisions', id: 'decision', label: 'Review' })
  show(readOf({ items: [decision] }), {}, { host: { answers: ['inbox.read', 'inbox.say'] } })
  await expand('Review')
  expect(screen.queryByText('Send')).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()
})

journey('activity', () => {
  let shown: ReturnType<typeof show>
  let trigger: HTMLElement
  let press: HTMLElement
  return {
    'I open Auth with local and unrelated items'() {
      show(
        readOf({ items: [item({ id: 'p', project: true, label: 'Which epic?' }), item({ id: 'h', label: 'here', place: { space: [{ id: 'auth', name: 'Auth' }] } })], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o', label: 'over there' })] }] }),
        {},
        { host: { context: { scope: 'epic', space: AUTH_SPACE } as unknown as Host['context'] } },
      )
    },
    async 'I see local work and a count for other projects'() {
      await screen.findByText('here')
      expect(screen.queryByText('Which epic?')).toBeNull()
      expect(screen.queryByText('over there')).toBeNull()
      expect(screen.getByText('1 needs you in other projects')).toBeTruthy()
    },
    'I have a request here and one elsewhere'() {
      shown = show(readOf({ items: [item({ id: 'a', label: 'here one' })], elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'o', label: 'there one' })] }] }))
    },
    async 'I open the local destination'() {
      fireEvent.click(await screen.findByText('here one'))
      fireEvent.click(bodyNow().getByRole('button', { name: GO }))
    },
    'I go to the other project from its row'() {
      fireEvent.click(screen.getByText('there one'))
      fireEvent.click(bodyNow().getByRole('button', { name: `${GO} in Other` }))
    },
    async 'only the second request names the other project'() {
      await waitFor(() => expect(acts(shown.asked)).toHaveLength(2))
      expect(acts(shown.asked)).toEqual([
        { method: 'inbox.open', params: { module: 'kehikot.claude', id: 'a' } },
        { method: 'inbox.open', params: { module: 'kehikot.claude', id: 'o', project: 7 } },
      ])
    },
    'a request beside a running task'() {
      shown = show(readOf({ items: [item({ id: 'a', label: 'ask' }), item({ id: 'w', state: 'working', label: 'busy' })] }))
    },
    async 'I dismiss the request'() {
      fireEvent.click(await screen.findByRole('button', { name: 'dismiss ask' }))
    },
    async 'only the request is dismissible and dismissed'() {
      expect(screen.queryByRole('button', { name: 'dismiss busy' })).toBeNull()
      await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.act', params: { do: 'dismiss', keys: [{ module: 'kehikot.claude', id: 'a' }] } }]))
    },
    'Claude is visible and Codex is muted'() {
      shown = show(readOf({ items: [item({ id: 'a', by: 'Claude', mutable: true }), item({ id: 'h', module: 'kehikko', by: 'Kehikot' })], muted: [{ id: 'kehikot.codex', name: 'Codex' }] }))
    },
    async 'I mute Claude and restore Codex'() {
      fireEvent.click(await screen.findByRole('button', { name: 'Stop showing Claude here' }))
      expect(screen.queryByRole('button', { name: 'Stop showing Kehikot here' })).toBeNull()
      fireEvent.click(screen.getByText('1 module muted'))
      fireEvent.click(await screen.findByRole('button', { name: 'show Codex in the Inbox again' }))
    },
    async 'the host gets both preferences in order'() {
      await waitFor(() =>
        expect(acts(shown.asked)).toEqual([
          { method: 'inbox.use', params: { module: 'kehikot.claude', use: false } },
          { method: 'inbox.use', params: { module: 'kehikot.codex', use: true } },
        ]),
      )
    },
    'finished work in Auth'() {
      shown = show(readOf({ items: [item({ id: 'd', state: 'done', place: { space: [{ id: 'auth', name: 'Auth' }] } })] }), {}, { host: { context: { scope: 'epic', space: AUTH_SPACE } as unknown as Host['context'] } })
    },
    async 'I mark finished work as seen'() {
      fireEvent.click(await screen.findByRole('button', { name: 'Mark finished as seen' }))
    },
    async 'the request is limited to this space'() {
      await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.act', params: { do: 'seen-all', scope: 'here' } }]))
    },
    async 'I have earlier activity'() {
      shown = show(readOf({ earlier: 2 }), {
        'inbox.log': () => ({ rows: [{ key: 'k1', module: 'kehikot.claude', id: 'old', by: 'Claude', label: 'old thing', what: 'finished', where: 'Wide', at: 1_000 }], more: false, total: 1 }),
      })
      trigger = await screen.findByRole('button', { name: /Earlier in this project/ })
    },
    'history has not been loaded yet'() {
      expect(shown.asked.some((one) => one.method === 'inbox.log')).toBe(false)
    },
    async 'I open Earlier and forget a row and the displayed history'() {
      fireEvent.click(trigger)
      fireEvent.click(await screen.findByRole('button', { name: 'forget old thing' }))
      fireEvent.click(screen.getByRole('button', { name: 'Forget what is shown from this project' }))
    },
    async 'the first page and both forget requests use the displayed scope'() {
      expect(shown.asked.find((one) => one.method === 'inbox.log')?.params).toEqual({ scope: 'everywhere', offset: 0, limit: 20 })
      await waitFor(() =>
        expect(acts(shown.asked)).toEqual([
          { method: 'inbox.act', params: { do: 'forget', keys: [{ module: 'kehikot.claude', id: 'old' }], scope: 'everywhere' } },
          { method: 'inbox.act', params: { do: 'forget', scope: 'everywhere' } },
        ]),
      )
    },
    async 'the second request is next'() {
      const read = readOf({ items: [item({ id: 'a', label: 'first' }), item({ id: 'b', label: 'second' })], next: { module: 'kehikot.claude', id: 'b' } })
      shown = show(read)
      await screen.findByText('second')
    },
    'I invoke Next'() {
      act(() => shown.rerender({ kind: 'next', next: { module: 'kehikot.claude', id: 'b' }, n: 1 }))
    },
    async 'the second request opens and is highlighted'() {
      await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'b' } }]))
      expect(document.querySelector('[data-highlighted]')?.textContent).toContain('second')
    },
    async 'a compact Inbox showing a question and a running task'() {
      shown = show(readOf({ items: [item({ id: 'a', label: 'pick a branch', by: 'Claude' }), item({ id: 'w', state: 'working', label: 'tests' })] }), {}, { box: { height: 56 } })
      const line = await waitFor(() => {
        const found = document.querySelector('[data-small-line]')
        if (!found) throw new Error('not yet')
        return found as HTMLElement
      })
      expect(line.textContent).toContain('1 needs you · 1 working')
      expect(line.textContent).toContain('Claude · needs you')
      expect(line.textContent).toContain('pick a branch')
      expect(screen.queryByRole('region', { name: 'working' })).toBeNull()
      press = within(line).getByRole('button')
      expect(press.getAttribute('aria-expanded')).toBe('false')
    },
    'I expand the top item'() {
      fireEvent.click(press)
    },
    'I can read it without opening its destination'() {
      expect(press.getAttribute('aria-expanded')).toBe('true')
      expect(document.getElementById(press.getAttribute('aria-controls')!)).toBe(document.querySelector('[data-body]') as HTMLElement)
      expect(acts(shown.asked)).toEqual([])
    },
    'I collapse and reopen it and press Go'() {
      fireEvent.click(press)
      expect(document.querySelector('[data-body]')).toBeNull()
      fireEvent.click(press)
      fireEvent.click(bodyNow().getByRole('button', { name: GO }))
    },
    async 'the host opens the question'() {
      await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'a' } }]))
    },
  }
})

journey('attention', () => {
  let shown: ReturnType<typeof show>
  return {
    'an unanswered prompt from a stopped module'() {
      shown = show(readOf({ items: [item({ id: 'a', label: 'pick', quiet: true, asks: { text: 'Proceed?', count: 1 } })] }))
    },
    async 'I read the prompt'() {
      await expand('pick')
    },
    'I see a freshness warning and no answer editor'() {
      expect(document.querySelector('[data-fresh]')?.textContent).toBe('not running, may be out of date')
      expect(screen.queryByLabelText('Your answer')).toBeNull()
      expect(acts(shown.asked)).toEqual([])
    },
    'an offer and another finished item'() {
      shown = show(readOf({ items: [item({ id: 'a', state: 'done', go: {}, label: 'Show test' }), item({ id: 'b', state: 'done', label: 'Done' })] }))
    },
    async 'I press Take me there'() {
      fireEvent.click(await screen.findByRole('button', { name: 'Take me there' }))
    },
    async 'only the offer opens'() {
      await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.open', params: { module: 'kehikot.claude', id: 'a' } }]))
    },
    'a finished job and a new request'() {
      shown = show(readOf({ items: [item({ id: 'd', state: 'done', label: 'built' }), item({ id: 'a', label: 'ask me' })] }))
    },
    async 'I unfold Finished'() {
      fireEvent.click(await screen.findByRole('button', { name: '1 finished' }))
    },
    async 'only the finished job is marked seen'() {
      await waitFor(() => expect(acts(shown.asked)).toEqual([{ method: 'inbox.act', params: { do: 'seen', keys: [{ module: 'kehikot.claude', id: 'd' }] } }]))
    },
  }
})

journey('requests', () => {
  let shown: ReturnType<typeof show>
  const review = { module: 'kehikko.trackers', id: 'review-42' }
  const decision = { module: 'kehikko.decisions', id: 'decision:kehikot.journeys:auth:legal' }
  const place = { space: [{ id: 'p', name: 'Parent' }, { id: 'c', name: 'Child' }] }
  const question = { text: 'Which licence?', choices: [], answered: null }
  const step = item({ ...decision, label: 'Legal approval', detail: 'Needed before release', question, place })
  const record = (items: InboxItem[]) => ({ ...readOf(), items })
  const saved = (delivery: string) => record([{ ...step, state: 'working', question: { ...question, answered: 'MIT', delivery } } as InboxItem])
  return {
    async 'a review request has no owner'() {
      const request = { ...item({ ...review, place: undefined, adoptable: true }), action: 'review' }
      shown = show(record([request, item({ module: review.module, id: 'activity', state: 'done' })]))
      expect(await screen.findByText('Open review')).toBeTruthy()
      expect(acts(shown.asked)).toEqual([])
    },
    async 'it is adopted into Parent then Child and the record refreshes'() {
      shown.rendered.unmount()
      const request = { ...item({ ...review, place, label: 'Review 42' }), action: 'review' }
      shown = show(record([request]))
      fireEvent.click(await screen.findByText('Open review'))
    },
    async 'I can open the review and visit Child separately without answering'() {
      const child = await screen.findByRole('button', { name: 'Go to Child' })
      expect(child.title).toContain('Parent › Child')
      fireEvent.click(child)
      expect(acts(shown.asked)).toEqual([
        { method: 'inbox.open', params: { ...review, target: 'action' } },
        { method: 'inbox.open', params: review },
      ])
      expect(screen.getAllByText('Open review').length).toBeGreaterThan(0)
    },
    'a waiting step has no conversation'() {
      let read = record([step])
      shown = show(read, { 'inbox.read': () => read, 'inbox.answer': () => {
        read = saved('pending')
        return { outcome: 'sent', why: '' }
      } })
    },
    async 'I answer the question in Inbox'() {
      fireEvent.click(await screen.findByText('Answer'))
      expect(screen.getByText(question.text)).toBeTruthy()
      expect(bodyNow().getByText(step.detail!)).toBeTruthy()
      fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'MIT' } })
      fireEvent.click(screen.getByText('Send'))
      await screen.findByText('Answer saved. Waiting for an agent.')
      expect(acts(shown.asked)).toEqual([{ method: 'inbox.answer', params: { ...decision, answer: 'MIT' } }])
    },
    async 'I see my saved answer pending after reload'() {
      shown.rendered.unmount()
      shown = show(saved('pending'))
      await expand(step.label)
      expect(screen.getByText('Answered: MIT')).toBeTruthy()
      expect(screen.getByText('Answer saved. Waiting for an agent.')).toBeTruthy()
      expect(screen.queryByLabelText('Your answer')).toBeNull()
    },
    async 'I see delivery when a fallback agent receives it'() {
      shown.rendered.unmount()
      shown = show(saved('delivered'))
      await expand(step.label)
      expect(screen.getByText('Answer delivered to an agent.')).toBeTruthy()
      expect(acts(shown.asked)).toEqual([])
    },
    async 'an external task is next'() {
      const task = { ...item({ ...decision, place }), action: 'external' }
      shown = show(record([task]))
      await screen.findByText('Open task')
    },
    async 'the host signals Next'() {
      await act(async () => shown.rerender({ kind: 'next', next: decision, n: 1 }))
    },
    'only my press opens the task'() {
      expect(acts(shown.asked)).toEqual([])
      fireEvent.click(bodyNow().getByText('Open task'))
      expect(acts(shown.asked)).toEqual([{ method: 'inbox.open', params: { ...decision, target: 'action' } }])
    },
  }
})

test('ordinary activity and untrusted fields cannot offer a review or decision editor', async () => {
  const question = { text: 'Continue?', choices: [], answered: null }
  const spoof = { ...item({ id: 'decision:planner:p:gate', question }), action: 'review' }
  const bad = { ...item({ module: 'kehikko.decisions', id: 'decision', question }), action: 'external' }
  show({ ...readOf(), items: [spoof, bad, item({ module: 'kehikko.trackers', id: 'update', label: 'Review requested' })] })
  await screen.findByText('Review requested')
  expect(screen.queryByText('Open review')).toBeNull()
  expect(screen.queryByText('Open task')).toBeNull()
  expect(screen.queryByText('Answer')).toBeNull()
})
