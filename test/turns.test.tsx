import { journey } from './journey.ts'
import { afterEach, describe, expect, test } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { HostRefused } from 'kehikot-module-protocol/client'
import type { InboxLogRow, InboxReadResult } from 'kehikot-module-protocol'

import { Screen } from '../src/app.tsx'
import { DEFAULT_FILTER, type Filter } from '../src/inbox.ts'
import { NOTHING_NEEDS_YOU, NOTHING_TODAY, startOfDay, todayOf, type StepNamed } from '../src/turns.ts'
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

/** A plan with an open decision and a step an agent is on, as the host's `steps.status` says them: never drawn from here. */
const DECIDES = {
  steps: [
    { module: 'kehikot.journeys', id: 'login', turn: 'you', why: 'A decision waits for you: Legal sign-off.', runs: [], refs: [], decision: { gate: 'legal', title: 'Legal sign-off' } },
    ...STATUS.steps.slice(1),
  ],
}
/** The same decision as the host says it to the record. */
const DECISION = item({ module: 'kehikko.decisions', by: 'Kehikot', id: 'decision:kehikot.journeys:auth:legal', label: 'Legal sign-off', detail: 'A decision waits for you. It holds “Log in with a passkey” in Auth.' })

describe('now, by whose turn', () => {
  test('every row drawn is an item of the record: a plan’s steps and its open decision are not rows of this page’s own', async () => {
    const { asked } = show({
      read: readOf({ items: [item({ id: 'q', label: 'Which branch?' }), item({ id: 'w', by: 'Queue', module: 'kehikot.queue', state: 'working', label: 'bun test' })] }),
      extra: { 'steps.status': () => DECIDES },
    })
    expect(labels(await region('needs you'))).toEqual(['Which branch?'])
    expect(labels(await region('with an agent'))).toEqual(['bun test'])
    await new Promise((done) => setTimeout(done, 20))
    expect([...document.querySelectorAll('[data-label]')].map((one) => one.textContent)).toEqual(['Which branch?', 'bun test'])
    expect(asked.some((one) => one.method === 'steps.status')).toBe(false)
  })

  test('a decision the record holds has Dismiss and Go to it, from this project and from another', async () => {
    for (const read of [readOf({ items: [DECISION] }), readOf({ elsewhere: [{ project: { id: 2, name: 'Other' }, items: [DECISION] }] })]) {
      const { asked } = show({ read })
      const needs = await region('needs you')
      expect(labels(needs)).toEqual(['Legal sign-off'])
      fireEvent.click(within(needs).getByRole('button', { name: 'More of Legal sign-off' }))
      expect(document.querySelector('[data-body]')?.textContent).toContain('A decision waits for you.')
      fireEvent.click(within(needs).getAllByRole('button', { name: /dismiss Legal sign-off/i })[0]!)
      await waitFor(() => expect(asked.find((one) => one.method === 'inbox.act')?.params).toMatchObject({ do: 'dismiss' }))
      expect(JSON.stringify(asked.find((one) => one.method === 'inbox.act')?.params)).toContain(DECISION.id)
      cleanup()
    }
  })

  test('the Finished list, open, is of the project it was opened in: after a switch no item is drawn twice', async () => {
    const done = item({ id: 'd', state: 'done', label: 'done thing', entered: NOW - 60_000 })
    let read = readOf({ items: [done] })
    const { rerender } = show({ extra: { 'inbox.read': () => read } })
    const finished = await region('finished')
    fireEvent.click(within(finished).getAllByRole('button', { name: /finished/i })[0]!)
    expect(labels(finished)).toEqual(['done thing'])
    /* Another project is opened: the same item is now another project's. */
    read = readOf({ elsewhere: [{ project: { id: 2, name: 'Other' }, items: [done] }] })
    act(() => rerender({ projectPath: '/work/second' }))
    await new Promise((done) => setTimeout(done, 20))
    const now = await region('finished')
    const toggle = within(now).getAllByRole('button', { name: /finished/i })[0]!
    if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle)
    expect(labels(now)).toEqual(['done thing'])
  })

  test('Needs you is always drawn, and says so when nothing needs you', async () => {
    show()
    const needs = await region('needs you')
    await waitFor(() => expect(needs.textContent).toContain(NOTHING_NEEDS_YOU))
    expect(document.querySelector('[data-empty]')).toBeNull()
  })

  test('Needs you only: nothing with an agent, and no Today', async () => {
    show({ read: readOf({ items: [item({ id: 'q', label: 'Which branch?' }), item({ id: 'w', state: 'working', label: 'bun test' })] }), filter: { ...DEFAULT_FILTER, show: 'needs' } })
    expect(labels(await region('needs you'))).toEqual(['Which branch?'])
    expect(screen.queryByRole('region', { name: 'with an agent' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'today' })).toBeNull()
  })

  test('at rest, and on news of the steps, it asks nothing of the plans (PERFORMANCE)', async () => {
    const { asked, rerender } = show()
    await region('needs you')
    for (let n = 0; n < 5; n += 1) {
      act(() => rerender({ context: { content: [{ source: 'step-status', epic: 'auth', at: iso(NOW + n) }, { source: 'steps', epic: 'auth', at: iso(NOW + n) }] } as never }))
      await new Promise((done) => setTimeout(done, 5))
    }
    expect(asked.filter((one) => /^(steps|epics|record)\./.test(one.method))).toEqual([])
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
  const step: StepNamed = { module: 'm.x', epic: 'e', epicTitle: 'E', id: 's', title: 'S' }

  test('todayOf: only today, only what closed, merged or was said, the person’s words as yours', () => {
    const rows = todayOf(
      [
        { step, row: { id: '1', at: TODAY_AT, by: { module: 'kehikot.codex', person: true }, kind: 'said', text: 'mine' } },
        { step, row: { id: '2', at: TODAY_AT, by: { module: 'kehikot.codex' }, kind: 'note', text: 'a note' } },
        { step, row: { id: '3', at: YESTERDAY_AT, by: { module: 'kehikot.codex' }, kind: 'state', text: 'closed' } },
      ],
      [],
      NOW,
      () => 'Codex',
    )
    expect(rows.map((one) => [one.by, one.label])).toEqual([['You', 'mine']])
  })
})

journey('today', () => {
  let today: HTMLElement
  let host: ReturnType<typeof show>
  return {
    async 'a log with entries from today and yesterday'() {
      host = show({ extra: { 'inbox.log': () => ({ rows: [logRow({ key: 'a', label: 'build passed' }), logRow({ key: 'b', label: 'old run', at: startOfDay(NOW) - 1 })], more: false, total: 2 }) } })
      today = await region('today')
    },
    'the folded section reads no step records'() {
      expect(host.asked.some(a => a.method === 'record.read')).toBe(false)
    },
    'I open Today'() {
      fireEvent.click(within(today).getByRole('button', { name: /Today/ }))
    },
    async 'only the current day appears and records start at midnight'() {
      await waitFor(() => expect(labels(today)).toEqual(['build passed']))
      expect(host.asked.find(a => a.method === 'record.read')?.params.since).toBe(iso(startOfDay(NOW)))
    },
  }
})
