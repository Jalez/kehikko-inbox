import { afterEach, describe, expect, test } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { HostRefused } from 'kehikot-module-protocol/client'
import type { InboxLogRow, InboxReadResult } from 'kehikot-module-protocol'

import { Screen } from '../src/app.tsx'
import { DEFAULT_FILTER, type Filter } from '../src/inbox.ts'
import { NOTHING_NEEDS_YOU, NOTHING_TODAY, startOfDay, stepState, todayOf, turnGroups, type StepNow } from '../src/turns.ts'
import { inboxApi } from '../src/wire/inbox-api.ts'
import { heardMoved } from '../src/wire/moved.ts'
import type { Host } from '../src/wire/use-kehikot.ts'
import { item, readOf } from './fixtures.ts'

afterEach(cleanup)

/** Noon on a day, on this computer's clock: "today" in every test. */
const NOW = new Date(2026, 11, 5, 12, 0, 0).getTime()
const iso = (at: number) => new Date(at).toISOString()
const TODAY_AT = iso(NOW - 60 * 60_000)
const YESTERDAY_AT = iso(startOfDay(NOW) - 60_000)

/** What a current host says it answers: the Inbox's methods, and whose turn steps are and their records. */
const CURRENT = ['inbox.read', 'inbox.log', 'inbox.act', 'inbox.open', 'epics.list', 'steps.list', 'steps.status', 'record.read']
/** A host before 2.119.0: the Inbox, and no word of whose turn. */
const OLDER = ['inbox.read', 'inbox.log', 'inbox.act', 'inbox.open', 'epics.list', 'steps.list']

const run = (over: Record<string, unknown> = {}) => ({ agent: { module: 'kehikot.codex', name: 'Codex' }, session: 'c-1', state: 'working', at: TODAY_AT, ...over })

/** The host's `steps.status` for the epic `auth`: one step of each turn. */
const STATUS = {
  steps: [
    { module: 'kehikot.journeys', id: 'login', turn: 'you', why: 'Codex waits for your answer.', runs: [run({ state: 'waits', session: 'c-9' })], refs: [] },
    { module: 'kehikot.journeys', id: 'tokens', turn: 'agent', why: 'Codex is working on it.', runs: [run()], refs: [] },
    { module: 'kehikot.journeys', id: 'review', turn: 'blocked', why: 'It waits for Security review.', runs: [], refs: [] },
    { module: 'kehikot.journeys', id: 'shelved', turn: 'aside', why: 'You set it aside.', runs: [], refs: [] },
    { module: 'kehikot.journeys', id: 'shipped', turn: 'done', why: 'You marked it done.', runs: [], refs: [] },
    { module: 'kehikot.journeys', id: 'someday', turn: 'idle', why: 'Nobody is on it, and nothing holds it.', runs: [], refs: [] },
  ],
}
const TITLES = {
  steps: [
    { module: 'kehikot.journeys', id: 'login', title: 'Log in with a passkey' },
    { module: 'kehikot.journeys', id: 'tokens', title: 'Refresh tokens' },
    { module: 'kehikot.journeys', id: 'review', title: 'Security review' },
    { module: 'kehikot.journeys', id: 'shelved', title: 'Shelved thing' },
    { module: 'kehikot.journeys', id: 'shipped', title: 'Shipped thing' },
    { module: 'kehikot.journeys', id: 'someday', title: 'Someday thing' },
  ],
}

type Answers = Record<string, (params: Record<string, unknown>) => unknown>

function show({
  read = readOf(),
  answers = CURRENT,
  extra = {},
  filter = DEFAULT_FILTER,
  host: over = {},
}: { read?: InboxReadResult; answers?: string[] | null; extra?: Answers; filter?: Filter; host?: Partial<Host> } = {}) {
  const asked: { method: string; params: Record<string, unknown> }[] = []
  const table: Answers = {
    'inbox.read': () => read,
    'inbox.log': () => ({ rows: [], more: false, total: 0 }),
    'inbox.act': () => ({ outcome: 'done', changed: 1, why: '' }),
    'epics.list': () => ({ epics: [{ slug: 'auth', title: 'Auth' }] }),
    'steps.list': () => TITLES,
    'steps.status': () => STATUS,
    'record.read': () => ({ rows: [], more: false }),
    ...extra,
  }
  const host: Host = {
    where: 'hosted',
    projectPath: '/work/kehikot',
    answers,
    drawsFooter: true,
    visible: true,
    request: async (method, params = {}) => {
      asked.push({ method, params })
      const answer = table[method]
      if (!answer) throw new HostRefused({ reason: 'unknown-method', error: `no ${method}` })
      return answer(params)
    },
    header: () => {},
    footer: () => {},
    ready: () => {},
    ...over,
  }
  const api = inboxApi(host.request, () => {})
  const view = (with_: Partial<Host> = {}) => <Screen host={{ ...host, ...with_ }} api={api} filter={filter} box={{ height: 600 }} now={() => NOW} />
  const rendered = render(view())
  return { asked, rerender: (with_: Partial<Host>) => rendered.rerender(view(with_)) }
}

const labels = (section: HTMLElement) => [...section.querySelectorAll('[data-label]')].map((one) => one.textContent)
const region = (name: string) => screen.findByRole('region', { name })

describe('now, by whose turn', () => {
  test('Needs you and With an agent hold the items and the steps; blocked, set aside, done and idle steps are not in now', async () => {
    show({ read: readOf({ items: [item({ id: 'q', label: 'Which branch?' }), item({ id: 'w', by: 'Queue', module: 'kehikot.queue', state: 'working', label: 'bun test' })] }) })
    const needs = await region('needs you')
    await waitFor(() => expect(labels(needs)).toEqual(['Which branch?', 'Log in with a passkey']))
    expect(labels(await region('with an agent'))).toEqual(['bun test', 'Refresh tokens'])
    expect(document.body.textContent).not.toContain('Security review')
    expect(document.body.textContent).not.toContain('Shelved thing')
    expect(document.body.textContent).not.toContain('Shipped thing')
    expect(document.body.textContent).not.toContain('Someday thing')
    expect(screen.queryByRole('region', { name: 'working' })).toBeNull()
    expect(document.body.textContent?.toLowerCase()).not.toContain('someone')
  })

  test('each turn has a mark of its own shape, named in words; a row names whose turn it is; a step says why in its body, as text', async () => {
    show()
    const needs = await region('needs you')
    await waitFor(() => expect(within(needs).getByRole('img', { name: 'your turn' })).toBeTruthy())
    const agent = await region('with an agent')
    expect(within(agent).getByRole('img', { name: 'with an agent' })).toBeTruthy()
    const marks = [...document.querySelectorAll('[data-turn-mark]')]
    expect(new Set(marks.map((one) => one.innerHTML.replace(/class="[^"]*"/g, ''))).size).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: 'More of Log in with a passkey' }))
    expect(document.querySelector('[data-body]')?.textContent).toContain('waiting for you')
    fireEvent.click(screen.getByRole('button', { name: 'More of Refresh tokens' }))
    expect(document.querySelector('[data-body]')?.textContent).toContain('Codex is on it')
    expect(document.querySelector('[data-body]')?.textContent).toContain('Codex is working on it.')
    expect(needs.textContent).toContain('Codex')
    expect(needs.textContent).toContain('Auth')
  })

  test('Needs you is always drawn, and says so when nothing needs you', async () => {
    show({ extra: { 'steps.status': () => ({ steps: STATUS.steps.filter((one) => one.turn === 'agent') }) } })
    const needs = await region('needs you')
    await waitFor(() => expect(needs.textContent).toContain(NOTHING_NEEDS_YOU))
    expect(document.querySelector('[data-empty]')).toBeNull()
  })

  test('one conversation is one row: a step whose conversation is an item already is drawn as the item', async () => {
    show({ read: readOf({ items: [item({ module: 'kehikot.codex', by: 'Codex', id: 'c-9', label: 'Codex asks which flow' })] }) })
    const needs = await region('needs you')
    await waitFor(() => expect(screen.getByRole('region', { name: 'with an agent' })).toBeTruthy())
    expect(labels(needs)).toEqual(['Codex asks which flow'])
  })

  test('a step’s strings are text, never markup', async () => {
    show({ extra: { 'steps.list': () => ({ steps: [{ module: 'kehikot.journeys', id: 'login', title: '<b>bold</b> <a href="https://evil.example">x</a>' }] }) } })
    await screen.findByText('<b>bold</b> <a href="https://evil.example">x</a>')
    expect(document.querySelector('a')).toBeNull()
    expect(document.querySelector('b')).toBeNull()
  })

  test('Needs you only: the steps that need you, nothing with an agent, and no Today', async () => {
    show({ filter: { ...DEFAULT_FILTER, show: 'needs' } })
    const needs = await region('needs you')
    await waitFor(() => expect(labels(needs)).toEqual(['Log in with a passkey']))
    expect(screen.queryByRole('region', { name: 'with an agent' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'today' })).toBeNull()
  })

  test('This kehikko reads the epic it shows, not every epic', async () => {
    const { asked } = show({ filter: { ...DEFAULT_FILTER, where: 'here' }, host: { epic: 'auth' } })
    await waitFor(() => expect(asked.some((one) => one.method === 'steps.status')).toBe(true))
    expect(asked.some((one) => one.method === 'epics.list')).toBe(false)
    expect(asked.find((one) => one.method === 'steps.status')?.params).toEqual({ epic: 'auth' })
  })

  test('read again when the host says whose turn moved, and only then', async () => {
    const { asked, rerender } = show()
    await waitFor(() => expect(asked.filter((one) => one.method === 'steps.status')).toHaveLength(1))
    const content = [{ source: 'step-status', epic: 'auth', at: TODAY_AT }]
    act(() => rerender({ context: { content } as never }))
    await waitFor(() => expect(asked.filter((one) => one.method === 'steps.status')).toHaveLength(2))
    act(() => rerender({ context: { content: [...content] } as never }))
    await new Promise((done) => setTimeout(done, 20))
    expect(asked.filter((one) => one.method === 'steps.status')).toHaveLength(2)
  })
})

describe('whose turn moving often (#548)', () => {
  test('ten moves read whose turn again, never the epics or the titles, which move only with the plans', async () => {
    const { asked, rerender } = show()
    await waitFor(() => expect(asked.filter((one) => one.method === 'steps.status')).toHaveLength(1))
    for (let n = 0; n < 10; n += 1) {
      const content = [{ source: 'step-status', epic: null, at: iso(NOW + n * 1000) }]
      act(() => rerender({ context: { content } as never }))
      await new Promise((done) => setTimeout(done, 5))
    }
    await waitFor(() => expect(asked.filter((one) => one.method === 'steps.status').length).toBeGreaterThanOrEqual(2))
    await new Promise((done) => setTimeout(done, 20))
    const count = (method: string) => asked.filter((one) => one.method === method).length
    /* Before: 11 of each, epics.list, steps.list and steps.status alike. */
    expect(count('epics.list')).toBe(1)
    expect(count('steps.list')).toBe(1)
    expect(count('steps.status')).toBeLessThanOrEqual(11)
    /* The plans moved: the titles are read again, once. */
    act(() => rerender({ context: { content: [{ source: 'steps', epic: 'auth', at: iso(NOW + 60_000) }] } as never }))
    await waitFor(() => expect(count('steps.list')).toBe(2))
  })

  test('unchanged steps cause no re-read: other modules’ news that pushes the steps’ change out of the host’s list reads nothing', async () => {
    const { asked, rerender } = show()
    const count = (method: string) => asked.filter((one) => one.method === method).length
    await waitFor(() => expect(count('steps.status')).toBe(1))
    const steps = { source: 'step-status', epic: 'auth', at: iso(NOW + 1000) }
    const plans = { source: 'steps', epic: 'auth', at: iso(NOW + 1000) }
    act(() => rerender({ context: { content: [plans, steps] } as never }))
    await waitFor(() => expect(count('steps.status')).toBe(2))
    await new Promise((done) => setTimeout(done, 20))
    const before = { status: count('steps.status'), list: count('steps.list'), epics: count('epics.list') }
    /* Busy agent modules announce; the host keeps only the newest changes, so the steps' ones leave the list and come back as they were. */
    for (let n = 0; n < 20; n += 1) {
      const others = Array.from({ length: 3 }, (_, k) => ({ source: `kehikot.agent${k}`, epic: null, at: iso(NOW + 2000 + n * 10 + k) }))
      act(() => rerender({ context: { content: n % 2 ? others : [plans, steps, ...others] } as never }))
      await new Promise((done) => setTimeout(done, 2))
    }
    await new Promise((done) => setTimeout(done, 20))
    expect({ status: count('steps.status'), list: count('steps.list'), epics: count('epics.list') }).toEqual(before)
    /* Real news of whose turn still reads whose turn, and only that. */
    act(() => rerender({ context: { content: [plans, { ...steps, at: iso(NOW + 9000) }] } as never }))
    await waitFor(() => expect(count('steps.status')).toBe(before.status + 1))
    expect(count('steps.list')).toBe(before.list)
  })

  test('news while a read is out is read once when it lands', async () => {
    let release: (() => void) | null = null
    let statusAsks = 0
    const { rerender } = show({
      extra: {
        'steps.status': () => {
          statusAsks += 1
          return statusAsks === 2 ? new Promise((done) => (release = () => done(STATUS))) : STATUS
        },
      },
    })
    await waitFor(() => expect(statusAsks).toBe(1))
    act(() => rerender({ context: { content: [{ source: 'step-status', epic: null, at: iso(NOW + 1) }] } as never }))
    await waitFor(() => expect(statusAsks).toBe(2))
    for (let n = 2; n < 7; n += 1) act(() => rerender({ context: { content: [{ source: 'step-status', epic: null, at: iso(NOW + n) }] } as never }))
    await new Promise((done) => setTimeout(done, 10))
    expect(statusAsks).toBe(2)
    await act(async () => release!())
    await waitFor(() => expect(statusAsks).toBe(3))
    await new Promise((done) => setTimeout(done, 20))
    expect(statusAsks).toBe(3)
  })
})

describe('an older host', () => {
  test('one that does not say it answers whose turn is not asked, and the list is as it was: Working, no Today', async () => {
    const { asked } = show({ answers: OLDER, read: readOf({ items: [item({ id: 'w', state: 'working', label: 'bun test' })] }) })
    expect(labels(await region('working'))).toEqual(['bun test'])
    await new Promise((done) => setTimeout(done, 20))
    expect(asked.map((one) => one.method).filter((one) => one.startsWith('steps') || one.startsWith('epics') || one.startsWith('record'))).toEqual([])
    expect(screen.queryByRole('region', { name: 'needs you' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'today' })).toBeNull()
  })

  test('one that says it but refuses is read as one before it', async () => {
    show({ read: readOf({ items: [item({ id: 'w', state: 'working', label: 'bun test' })] }), extra: { 'steps.status': () => Promise.reject(new HostRefused({ reason: 'unknown-method', error: 'no' })) } })
    expect(labels(await region('working'))).toEqual(['bun test'])
    await new Promise((done) => setTimeout(done, 20))
    expect(screen.queryByRole('region', { name: 'with an agent' })).toBeNull()
  })
})

const logRow = (over: Partial<InboxLogRow>): InboxLogRow => ({ key: 'k', module: 'kehikot.queue', id: 'i', by: 'Queue', label: 'bun test', what: 'finished', where: '', at: NOW - 30 * 60_000, priority: 'normal', ...over })

describe('Today', () => {
  test('folded into one line; opened, what closed, merged and was said today, newest first, from the records and the Inbox’s own log', async () => {
    const { asked } = show({
      read: readOf({ items: [item({ id: 'x', module: 'kehikot.codex', by: 'Codex', state: 'working', label: 'other' })] }),
      extra: {
        'record.read': (params) =>
          (params.step as { id: string }).id === 'login'
            ? {
                rows: [
                  { id: 'r1', at: TODAY_AT, by: { module: 'kehikot.codex' }, kind: 'said', text: 'Asked which login flow' },
                  { id: 'r2', at: iso(NOW - 10 * 60_000), by: { module: 'kehikot.host' }, kind: 'link', text: 'Merged !81', ref: '!81' },
                  { id: 'r3', at: iso(NOW - 5 * 60_000), by: { module: 'kehikot.codex' }, kind: 'did', text: 'Ran the tests' },
                  { id: 'r4', at: YESTERDAY_AT, by: { module: 'kehikot.codex' }, kind: 'said', text: 'Yesterday’s words' },
                ],
                more: false,
              }
            : { rows: [], more: false },
        'inbox.log': () => ({ rows: [logRow({ key: 'a', label: 'bun test passed' }), logRow({ key: 'b', label: 'old run', at: startOfDay(NOW) - 1 })], more: false, total: 2 }),
      },
    })
    const today = await region('today')
    expect(today.querySelector('[data-today]')).toBeNull()
    expect(asked.some((one) => one.method === 'record.read')).toBe(false)
    fireEvent.click(within(today).getByRole('button', { name: /Today/ }))
    await waitFor(() => expect(labels(today)).toEqual(['Merged !81', 'bun test passed', 'Asked which login flow']))
    const read = asked.find((one) => one.method === 'record.read')
    expect(read?.params).toEqual({ step: { module: 'kehikot.journeys', epic: 'auth', id: 'login' }, since: iso(startOfDay(NOW)) })
    expect(today.textContent).toContain('Codex')
    expect(today.textContent).toContain('Auth › Log in with a passkey')
  })

  test('says so when nothing happened yet today', async () => {
    show()
    const today = await region('today')
    fireEvent.click(within(today).getByRole('button', { name: /Today/ }))
    await waitFor(() => expect(today.textContent).toContain(NOTHING_TODAY))
  })

  test('below now and below the finished line, never above them', async () => {
    show({ read: readOf({ items: [item({ id: 'a' }), item({ id: 'd', state: 'done', label: 'done thing', entered: NOW - 60_000 })] }) })
    const today = await region('today')
    const sections = [...document.querySelectorAll('[data-section]')].map((one) => one.getAttribute('data-section'))
    expect(sections.indexOf('today')).toBeGreaterThan(sections.indexOf('finished'))
    expect(sections.indexOf('finished')).toBeGreaterThan(sections.indexOf('needs'))
    expect(today).toBeTruthy()
  })

  test('a host that keeps no step records: Today is the Inbox’s own log', async () => {
    const { asked } = show({ answers: CURRENT.filter((one) => one !== 'record.read'), extra: { 'inbox.log': () => ({ rows: [logRow({ key: 'a', label: 'bun test passed' })], more: false, total: 1 }) } })
    const today = await region('today')
    fireEvent.click(within(today).getByRole('button', { name: /Today/ }))
    await waitFor(() => expect(labels(today)).toEqual(['bun test passed']))
    expect(asked.some((one) => one.method === 'record.read')).toBe(false)
  })
})

describe('the host’s content news, heard (#548)', () => {
  const SOURCES = ['step-status', 'steps']
  test('only a newer instant of a source it reads is news: said again, left the list, or another source’s is not', () => {
    const known = new Map<string, number>()
    const a = { source: 'step-status', epic: 'auth', at: iso(NOW) }
    expect(heardMoved(known, [a], SOURCES)).toBe(true)
    expect(heardMoved(known, [a], SOURCES)).toBe(false)
    expect(heardMoved(known, [], SOURCES)).toBe(false)
    expect(heardMoved(known, [{ source: 'kehikot.claude', epic: null, at: iso(NOW + 5) }], SOURCES)).toBe(false)
    expect(heardMoved(known, [a], SOURCES)).toBe(false)
    expect(heardMoved(known, [{ ...a, at: iso(NOW - 5) }], SOURCES)).toBe(false)
    expect(heardMoved(known, [{ ...a, at: iso(NOW + 1) }], SOURCES)).toBe(true)
    expect(heardMoved(known, [{ source: 'steps', epic: 'auth', at: iso(NOW) }], SOURCES)).toBe(true)
    expect(heardMoved(known, [{ ...a, epic: 'billing' }], SOURCES)).toBe(true)
    expect(heardMoved(known, [{ ...a, at: 'not a time' }], SOURCES)).toBe(false)
  })
})

describe('the rules, pure', () => {
  const step = (over: Partial<StepNow>): StepNow => ({ module: 'm.x', epic: 'e', epicTitle: 'E', id: 's', title: 'S', turn: 'you', why: '', runs: [], ...over })

  test('turnGroups: a turn in its group; a step nobody is moving (blocked, idle, aside, done) left out', () => {
    const groups = turnGroups([], [], [step({ id: 'a', turn: 'you' }), step({ id: 'b', turn: 'agent' }), step({ id: 'c', turn: 'blocked' }), step({ id: 'd', turn: 'aside' }), step({ id: 'e', turn: 'done' }), step({ id: 'f', turn: 'idle' })], 'all')
    expect([groups.steps.needs, groups.steps.agent].map((list) => list.map((one) => one.id))).toEqual([['a'], ['b']])
    expect(Object.keys(groups.steps)).toEqual(['needs', 'agent'])
  })

  test('stepState names whose turn it is: you, or the agent module by the name the host read; never someone', () => {
    const live = { agent: { module: 'kehikot.vibe', name: 'Vibe' }, session: 's', state: 'working' as const, at: TODAY_AT }
    expect(stepState(step({ turn: 'you' }), 'needs')).toBe('waiting for you')
    expect(stepState(step({ turn: 'agent', runs: [live] }), 'agent')).toBe('Vibe is on it')
    expect(stepState(step({ turn: 'agent', runs: [{ ...live, agent: { module: 'kehikot.vibe', name: ' ' } }] }), 'agent')).toBe('A conversation is on it')
    expect(stepState(step({ turn: 'agent', runs: [{ ...live, state: 'asleep' as const, agent: { module: 'm.y', name: 'Other' } }, { ...live, state: 'starting' as const }] }), 'agent')).toBe('Vibe is on it')
    expect(stepState(step({ turn: 'agent', runs: [{ ...live, state: 'finished' as const, agent: { module: 'm.y', name: 'Other' } }, live] }), 'agent')).toBe('Vibe is on it')
  })

  test('a decision is one row, named for whose it is: yours, or the agent its owner names', () => {
    const legal = { gate: 'legal', title: 'Legal sign-off' }
    const groups = turnGroups([], [], [step({ id: 'a', decision: legal }), step({ id: 'b', decision: legal }), step({ id: 'c', epic: 'other', decision: legal }), step({ id: 'd' })], 'all')
    expect(groups.steps.needs.map((one) => one.id)).toEqual(['a', 'c', 'd'])
    expect(stepState(step({ decision: legal }), 'needs')).toBe('decision waiting for you')
    expect(stepState(step({ turn: 'agent', decision: { ...legal, owner: 'kehikot.codex' } }), 'agent')).toBe('decision for kehikot.codex')
    const runs = [{ agent: { module: 'kehikot.vibe', name: 'Vibe' }, session: 's', state: 'asleep' as const, at: TODAY_AT }]
    expect(stepState(step({ turn: 'agent', runs, decision: { ...legal, owner: 'kehikot.vibe' } }), 'agent')).toBe('decision for Vibe')
  })

  test('a decision row reads the decision’s title, and says whose it is in its body', async () => {
    const legal = { gate: 'legal', title: 'Legal sign-off' }
    show({
      extra: {
        'steps.status': () => ({
          steps: [
            { module: 'kehikot.journeys', id: 'login', turn: 'you', why: 'A decision waits for you: Legal sign-off.', runs: [], refs: [], decision: legal },
            { module: 'kehikot.journeys', id: 'tokens', turn: 'you', why: 'A decision waits for you: Legal sign-off.', runs: [], refs: [], decision: legal },
          ],
        }),
      },
    })
    const needs = await region('needs you')
    await waitFor(() => expect(labels(needs)).toEqual(['Legal sign-off']))
    fireEvent.click(screen.getByRole('button', { name: 'More of Legal sign-off' }))
    expect(document.querySelector('[data-body]')?.textContent).toContain('decision waiting for you')
  })

  test('todayOf: only today, only what closed, merged or was said, the person’s words as yours', () => {
    const rows = todayOf(
      [
        { step: step({}), row: { id: '1', at: TODAY_AT, by: { module: 'kehikot.codex', person: true }, kind: 'said', text: 'mine' } },
        { step: step({}), row: { id: '2', at: TODAY_AT, by: { module: 'kehikot.codex' }, kind: 'note', text: 'a note' } },
        { step: step({}), row: { id: '3', at: YESTERDAY_AT, by: { module: 'kehikot.codex' }, kind: 'state', text: 'closed' } },
      ],
      [],
      NOW,
      () => 'Codex',
    )
    expect(rows.map((one) => [one.by, one.label])).toEqual([['You', 'mine']])
  })
})

describe('at rest: whose turn is pushed, never asked on a clock (PERFORMANCE, 32 steps.status a minute)', () => {
  /** Three epics, each with its own steps: `auth` as STATUS, the others one step each. */
  const EPICS = { epics: [{ slug: 'auth', title: 'Auth' }, { slug: 'billing', title: 'Billing' }, { slug: 'search', title: 'Search' }] }
  const other = (epic: string) => ({ steps: [{ module: 'kehikot.journeys', id: `${epic}-1`, turn: 'you', why: `${epic} waits.`, runs: [], refs: [] }] })
  const statusFor = (auth: () => unknown) => (params: Record<string, unknown>) => (params.epic === 'auth' ? auth() : other(String(params.epic)))
  const titlesFor = (params: Record<string, unknown>) =>
    params.epic === 'auth' ? TITLES : { steps: [{ module: 'kehikot.journeys', id: `${params.epic}-1`, title: `${params.epic} step` }] }
  const statusNews = (epic: string | null, n: number) => [{ source: 'step-status', epic, at: iso(NOW + 1000 * n) }]
  const settle = (ms = 120) => new Promise((done) => setTimeout(done, ms))
  const project = (auth: () => unknown = () => STATUS, host: Partial<Host> = {}) => {
    const shown = show({ extra: { 'epics.list': () => EPICS, 'steps.status': statusFor(auth), 'steps.list': titlesFor }, host })
    const count = () => shown.asked.filter((one) => one.method === 'steps.status').length
    return { ...shown, count }
  }

  test('an idle Inbox, on screen and with no news, asks steps.status 0 times over a window', async () => {
    const { count, rerender } = project()
    await waitFor(() => expect(count()).toBe(3))
    /* Other modules' news, and context pushes that say nothing new: none of it is whose turn. */
    for (let n = 0; n < 10; n += 1) {
      act(() => rerender({ context: { content: [{ source: `kehikot.agent${n % 3}`, epic: null, at: iso(NOW + n) }] } as never }))
      await settle(10)
    }
    await settle()
    expect(count()).toBe(3)
  })

  test('a hidden Inbox asks nothing on news, and reads once, the epics it was told, when it is shown again', async () => {
    const { count, rerender } = project(undefined, { visible: false })
    await waitFor(() => expect(count()).toBe(3))
    const before = count()
    /* Ten moves of whose turn in `auth` while the container is not on screen. Before: 10 × 3 epics = 30 asks. */
    for (let n = 1; n <= 10; n += 1) {
      act(() => rerender({ visible: false, context: { content: statusNews('auth', n) } as never }))
      await settle(70)
    }
    await settle()
    expect(count() - before).toBe(0)
    /* Shown again: one read of what was missed, and only of `auth`. */
    act(() => rerender({ visible: true, context: { content: statusNews('auth', 10) } as never }))
    await waitFor(() => expect(count() - before).toBe(1))
    await settle()
    expect(count() - before).toBe(1)
  })

  test('news naming one epic asks that epic only, and the change reaches the page; the other epics stay drawn', async () => {
    let auth: unknown = STATUS
    const { count, asked, rerender } = project(() => auth)
    const needs = await region('needs you')
    await waitFor(() => expect(labels(needs)).toContain('Log in with a passkey'))
    expect(labels(needs)).toContain('billing step')
    const before = count()
    /* Five moves in `auth`, each its own burst. Before: 5 × 3 epics = 15 asks. */
    for (let n = 1; n <= 5; n += 1) {
      if (n === 5) auth = { steps: [...STATUS.steps.filter((one) => one.id !== 'login'), { module: 'kehikot.journeys', id: 'someday', turn: 'you', why: 'Now it needs you.', runs: [], refs: [] }] }
      act(() => rerender({ context: { content: statusNews('auth', n) } as never }))
      await settle(70)
    }
    await settle()
    expect(count() - before).toBe(5)
    expect(asked.slice(-5).every((one) => one.method === 'steps.status' && one.params.epic === 'auth')).toBe(true)
    const now = await region('needs you')
    await waitFor(() => expect(labels(now)).toContain('Someday thing'))
    expect(labels(now)).not.toContain('Log in with a passkey')
    expect(labels(now)).toContain('billing step')
    expect(labels(now)).toContain('search step')
  })

  test('news of no one epic still reads them all, once per burst', async () => {
    const { count, rerender } = project()
    await waitFor(() => expect(count()).toBe(3))
    for (let n = 1; n <= 5; n += 1) act(() => rerender({ context: { content: statusNews(null, n) } as never }))
    await settle()
    expect(count()).toBe(6)
  })
})
