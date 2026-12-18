import { describe, expect, test } from 'bun:test'

import {
  arrange, findItem, fold, placeSaid, tallyOf, tallySaid, topOf, shortTime, exactTime, messageSaid, initialOf, draftKey, nextUp, nothingNext, scopeOf,
  seenAllReaches, seenAllWords, earlierWords, forgetWords, emptyWords, elsewhereWords, FOLD_FROM, type Shown,
  answerable, asksOf, goingOf, countOf, questionsSaid, adoptGroupSaid, waitsOnPerson,
  FINISHED_KEPT_MS, finishedLongAgo, finishedFoldWords, seenOnUnfold, whereOf,
} from '../src/inbox.ts'
import { item, readOf } from './fixtures.ts'

const ids = (list: readonly Shown[]) => list.map((one) => one.item.id)
const shown = (list: ReturnType<typeof item>[]): Shown[] => list.map((one) => ({ item: one }))

const at = (...ids: string[]) => ({ space: ids.map((id) => ({ id, name: id })) })
const AUTH = { id: 'auth', path: [{ id: 'auth', name: 'Auth' }], picked: [] }

describe('the sections and their order', () => {
  test('Needs you: urgent first, then the longest waiting', () => {
    const read = readOf({
      items: [
        item({ id: 'new', entered: 3_000 }),
        item({ id: 'old', entered: 1_000 }),
        item({ id: 'urgent', entered: 5_000, priority: 'urgent' }),
        item({ id: 'low', entered: 500, priority: 'low' }),
      ],
    })
    expect(ids(arrange(read, { show: 'all', where: 'everywhere' }).needs)).toEqual(['urgent', 'old', 'new', 'low'])
  })

  test('Working by the same rule; Finished is the unseen ones, newest first; the seen go to Earlier', () => {
    const read = readOf({
      items: [
        item({ id: 'w2', state: 'working', entered: 2_000 }),
        item({ id: 'w1', state: 'working', entered: 1_000 }),
        item({ id: 'd-old', state: 'done', entered: 1_000 }),
        item({ id: 'd-new', state: 'done', entered: 4_000 }),
        item({ id: 'd-seen', state: 'done', seen: true }),
      ],
    })
    const s = arrange(read, { show: 'all', where: 'everywhere' })
    expect(ids(s.working)).toEqual(['w1', 'w2'])
    expect(ids(s.finished)).toEqual(['d-new', 'd-old'])
    expect(ids(s.seen)).toEqual(['d-seen'])
  })

  test('This space: only what is in the container’s space or under it, at any depth — not the project’s own, not a sibling', () => {
    const read = readOf({
      items: [
        item({ id: 'auth', place: at('auth') }),
        item({ id: 'deep', place: at('auth', 'login', 'errors') }),
        item({ id: 'billing', place: at('billing') }),
        item({ id: 'project', project: true, where: 'Kehikot' }),
      ],
    })
    const everywhere = arrange(read, { show: 'all', where: 'everywhere' })
    expect(ids(everywhere.needs).sort()).toEqual(['auth', 'billing', 'deep', 'project'])
    expect(ids(arrange(read, { show: 'all', where: 'here' }, undefined, AUTH).needs).sort()).toEqual(['auth', 'deep'])
    const errors = { id: 'errors', path: [{ id: 'auth', name: 'Auth' }, { id: 'login', name: 'Login' }, { id: 'errors', name: 'Errors' }], picked: [] }
    expect(ids(arrange(read, { show: 'all', where: 'here' }, undefined, errors).needs)).toEqual(['deep'])
    expect(arrange(read, { show: 'all', where: 'here' }, undefined, AUTH).project).toEqual([])
  })

  test('the container’s scope is where its items are from: This computer, Project, Space (and Sub-space)', () => {
    expect(['machine', 'project', 'epic', 'part', undefined, 'kehikko'].map((scope) => whereOf(scope))).toEqual(['everywhere', 'project', 'here', 'here', 'everywhere', 'everywhere'])
  })

  test('what finished a day ago and nobody went to is Earlier’s, here and in other projects; an offer and what needs you never age', () => {
    const day = FINISHED_KEPT_MS
    const now = 10 * day
    const read = readOf({
      items: [
        item({ id: 'fresh', state: 'done', entered: now - 60_000 }),
        item({ id: 'old', state: 'done', entered: now - day }),
        item({ id: 'offer', state: 'done', entered: now - 2 * day, go: {} }),
        item({ id: 'waiting', entered: now - 3 * day }),
      ],
      elsewhere: [{ project: { id: 7, name: 'Other' }, items: [item({ id: 'their-old', state: 'done', entered: now - day }), item({ id: 'their-fresh', state: 'done', entered: now - 1 })] }],
    })
    const s = arrange(read, { show: 'all', where: 'everywhere' }, now)
    expect(ids(s.finished)).toEqual(['fresh', 'offer', 'their-fresh'])
    expect(ids(s.seen)).toEqual(['old'])
    expect(ids(s.needs)).toEqual(['waiting'])
    expect(finishedLongAgo(item({ id: 'almost', state: 'done', entered: now - day + 1 }), now)).toBe(false)
    /* Without a clock, nothing ages. */
    expect(ids(arrange(read, { show: 'all', where: 'everywhere' }).finished)).toEqual(['fresh', 'old', 'offer', 'their-fresh', 'their-old'])
  })

  test('unfolding marks the unseen finished seen, one list per project; an offer is not one', () => {
    const got = seenOnUnfold([
      { item: item({ id: 'a', state: 'done' }) },
      { item: item({ id: 'o', state: 'done', go: {} }) },
      { item: item({ id: 'b', state: 'done' }), project: { id: 7, name: 'Other' } },
      { item: item({ id: 's', state: 'done', seen: true }) },
    ])
    expect([...got].map(([project, items]) => [project, items.map((one) => one.id)])).toEqual([
      [undefined, ['a']],
      [7, ['b']],
    ])
    expect(finishedFoldWords(4)).toBe('4 finished')
  })

  test('Needs you only: nothing working, finished or seen, here or in other projects', () => {
    const read = readOf({
      items: [item({ id: 'a' }), item({ id: 'w', state: 'working' }), item({ id: 'd', state: 'done' }), item({ id: 's', state: 'done', seen: true })],
      elsewhere: [{ project: { id: 2, name: 'Other' }, items: [item({ id: 'o-w', state: 'working' }), item({ id: 'o-a' })] }],
    })
    const s = arrange(read, { show: 'needs', where: 'everywhere' })
    expect(ids(s.needs)).toEqual(['a', 'o-a'])
    expect(s.working).toEqual([])
    expect(s.finished).toEqual([])
    expect(s.seen).toEqual([])
    expect(s.elsewhere).toBe(0)
  })

  const other = { id: 7, name: 'Other' }
  const third = { id: 3, name: 'Third' }
  const across = readOf({
    items: [
      item({ id: 'here-old', entered: 1_000, place: at('auth') }),
      item({ id: 'here-low', entered: 10, priority: 'low', place: at('auth', 'login') }),
      item({ id: 'here-w', state: 'working', entered: 9_000, place: at('auth') }),
      item({ id: 'here-d', state: 'done', entered: 1_000, place: at('auth') }),
      item({ id: 'not-this-kehikko', here: false, entered: 8_000, place: at('billing') }),
    ],
    elsewhere: [
      { project: other, items: [item({ id: 'o-new', entered: 5_000 }), item({ id: 'o-w', state: 'working', entered: 1 }), item({ id: 'o-d', state: 'done', entered: 9_000 }), item({ id: 'o-seen', state: 'done', seen: true })] },
      { project: third, items: [item({ id: 't-urgent', entered: 9_999, priority: 'urgent' }), item({ id: 't-oldest', entered: 500 }), item({ id: 't-w', state: 'working', entered: 0 })] },
    ],
  })

  test('All projects: ONE Needs you by pressing alone, each of another project’s with that project', () => {
    const s = arrange(across, { show: 'all', where: 'everywhere' })
    expect(ids(s.needs)).toEqual(['t-urgent', 't-oldest', 'here-old', 'o-new', 'not-this-kehikko', 'here-low'])
    expect(s.needs.map((one) => one.project?.name ?? null)).toEqual(['Third', 'Third', null, 'Other', null, null])
    expect(placeSaid(s.needs[0]!.item, s.needs[0]!.project)).toBe('Third · part 1 · Wide · Auth')
  })

  test('the same item equally pressing in two projects: this project’s first', () => {
    const read = readOf({ items: [item({ id: 'same' })], elsewhere: [{ project: other, items: [item({ id: 'same' })] }] })
    expect(arrange(read, { show: 'all', where: 'everywhere' }).needs.map((one) => one.project?.id ?? null)).toEqual([null, 7])
  })

  test('All projects: Working and Finished are this project first, then the others; seen elsewhere is not listed', () => {
    const s = arrange(across, { show: 'all', where: 'everywhere' })
    expect(ids(s.working)).toEqual(['here-w', 'o-w', 't-w'])
    expect(ids(s.finished)).toEqual(['here-d', 'o-d'])
    expect(s.seen).toEqual([])
    expect(s.elsewhere).toBe(0)
  })

  test('This project and This space leave other projects out, and count what needs you there', () => {
    const project = arrange(across, { show: 'all', where: 'project' })
    expect(ids(project.needs)).toEqual(['here-old', 'not-this-kehikko', 'here-low'])
    expect(ids(project.working)).toEqual(['here-w'])
    expect(project.elsewhere).toBe(3)
    const here = arrange(across, { show: 'needs', where: 'here' }, undefined, AUTH)
    expect(ids(here.needs)).toEqual(['here-old', 'here-low'])
    expect(here.elsewhere).toBe(3)
  })
})

describe('one module’s repeats fold', () => {
  test(`from ${FOLD_FROM} rows of one module, into one row in the order of the first`, () => {
    const list = [
      item({ id: 'a1', module: 'm.a' }),
      item({ id: 'b1', module: 'm.b' }),
      item({ id: 'a2', module: 'm.a' }),
      item({ id: 'a3', module: 'm.a' }),
      item({ id: 'b2', module: 'm.b' }),
    ]
    const rows = fold(shown(list))
    expect(rows.map((row) => ids(row.members))).toEqual([['a1', 'a2', 'a3'], ['b1'], ['b2']])
  })

  test('what needs the person for a reason of its own is never hidden in the module’s fold', () => {
    const cut = (id: string) => item({ id, detail: `Background command ${id} failed` })
    const prompt = item({ id: 'prompt', label: 'Draw the map', detail: 'can’t tell what it’s waiting for' })
    expect(fold(shown([cut('a'), prompt, cut('b')])).map((row) => ids(row.members))).toEqual([['a'], ['prompt'], ['b']])
    /* Nor one that asks, whatever else it says: a host may send no conversation for it. */
    const asks = item({ id: 'asks', asks: { text: 'Merge?', count: 1 } })
    expect(fold(shown([item({ id: 'x' }), asks, item({ id: 'y' }), item({ id: 'z' })])).map((row) => ids(row.members))).toEqual([['x', 'y', 'z'], ['asks']])
    /* What is working or finished still folds, whatever each says. */
    const done = (id: string) => item({ id, state: 'done', detail: `turn ${id} ended` })
    expect(fold(shown([done('a'), done('b'), done('c')]))).toHaveLength(1)
  })

  test('never across projects, so dismissing a folded row is one project’s', () => {
    const project = { id: 7, name: 'Other' }
    const list: Shown[] = [...shown([item({ id: 'a1' }), item({ id: 'a2' })]), ...['b1', 'b2', 'b3'].map((id) => ({ item: item({ id }), project }))]
    const rows = fold(list)
    expect(rows.map((row) => ids(row.members))).toEqual([['a1'], ['a2'], ['b1', 'b2', 'b3']])
    expect(rows[2]!.head.project).toEqual(project)
  })
})

describe('words', () => {
  test('the count says what needs you, what is working and what finished', () => {
    expect(tallySaid({ needs: 2, working: 1, finished: 0, elsewhere: 0 })).toBe('2 need you · 1 working')
    expect(tallySaid({ needs: 1, working: 0, finished: 3, elsewhere: 1 })).toBe('1 needs you · 3 finished · 1 in other projects')
    expect(tallySaid({ needs: 0, working: 1, finished: 0, elsewhere: 2 })).toBe('Nothing needs you here · 1 working · 2 need you in other projects')
    expect(tallySaid({ needs: 0, working: 0, finished: 0, elsewhere: 0 })).toBe('Nothing needs you')
    expect(tallySaid({ needs: 0, working: 2, finished: 0, elsewhere: 0 })).toBe('Nothing needs you · 2 working')
  })

  test('the tally counts what the filter reaches: the project group, and every project under All projects', () => {
    const read = readOf({
      items: [item({ id: 'a', place: at('auth') }), item({ id: 'p', project: true }), item({ id: 'w', state: 'working', place: at('auth', 'x') })],
      elsewhere: [{ project: { id: 2, name: 'Other' }, items: [item({ id: 'o' }), item({ id: 'ow', state: 'working' })] }],
    })
    expect(tallyOf(arrange(read, { show: 'all', where: 'here' }, undefined, AUTH))).toEqual({ needs: 1, working: 1, finished: 0, elsewhere: 1 })
    expect(tallyOf(arrange(read, { show: 'all', where: 'everywhere' }))).toEqual({ needs: 3, working: 2, finished: 0, elsewhere: 0 })
  })

  test('a place: the host’s words, with another project’s name first', () => {
    expect(placeSaid({ where: 'part 1 · Wide' })).toBe('part 1 · Wide')
    expect(placeSaid({ where: 'part 1 · Wide' }, { name: 'Other' })).toBe('Other · part 1 · Wide')
    expect(placeSaid({ where: 'Other' }, { name: 'Other' })).toBe('Other')
  })

  test('the open project is never named on its own rows; another’s is named once', () => {
    expect(placeSaid({ where: 'Kehikot' }, undefined, 'Kehikot')).toBe('')
    expect(placeSaid({ where: 'Kehikot board' }, undefined, 'Kehikot')).toBe('Kehikot board')
    expect(placeSaid({ where: 'Kehikot' }, { name: 'Other' }, 'Kehikot')).toBe('Other · Kehikot')
  })

  test('a short time, and the exact one', () => {
    const now = new Date(2026, 10, 25, 15, 0).getTime()
    const at = (...parts: [number, number, number, number, number]) => shortTime(now, new Date(...parts).getTime())
    expect(shortTime(now, now - 20_000)).toBe('now')
    expect(shortTime(now, now - 3 * 60_000)).toBe('3 min')
    expect(at(2026, 10, 25, 9, 5)).toBe('09:05')
    expect(at(2026, 10, 24, 23, 0)).toBe('Tue')
    expect(at(2026, 10, 19, 0, 0)).toBe('Thu')
    expect(at(2026, 10, 18, 23, 59)).toBe('18 Nov')
    expect(at(2025, 10, 18, 12, 0)).toBe('18 Nov 2025')
    expect(exactTime(new Date(2026, 10, 24, 9, 5).getTime())).toBe('Tue 24 Nov 2026, 09:05')
    expect([shortTime(9e15 + 4e6, 9e15), exactTime(9e15)]).toEqual(['', ''])
  })

  test('the message, the letter and whose a draft is', () => {
    expect(messageSaid({ says: 'Research complete', label: 'Auth' })).toBe('Research complete: Auth')
    expect(messageSaid({ label: 'Auth' })).toBe('Auth')
    expect([initialOf('codex says'), initialOf(' ')]).toEqual(['C', '?'])
    const q = (text: string) => draftKey({ module: 'm', id: 'a', question: { text, choices: [], answered: null } })
    expect(q('One?')).not.toBe(q('Two?'))
  })
})

describe('what a small container shows, and what Next names', () => {
  const read = readOf({
    items: [item({ id: 'a', entered: 2_000 }), item({ id: 'w', state: 'working' })],
    elsewhere: [{ project: { id: 2, name: 'Other' }, items: [item({ id: 'o', entered: 1_000 })] }],
    next: { module: 'kehikot.claude', id: 'a' },
  })
  const all = arrange(read, { show: 'all', where: 'everywhere' })

  test('the top item is the list’s own first, in whichever project', () => {
    expect(topOf(all)).toEqual({ item: expect.objectContaining({ id: 'o' }), project: { id: 2, name: 'Other' } })
    expect(topOf(arrange(read, { show: 'all', where: 'project' }))?.item.id).toBe('a')
    expect(findItem(read, { module: 'kehikot.claude', id: 'missing' })).toBeNull()
    expect(findItem(read, { module: 'kehikot.claude', id: 'o' })?.project?.id).toBe(2)
  })

  test('Next goes down the list and wraps; a last that is gone starts over', () => {
    expect(nextUp(all, null)?.item.id).toBe('o')
    expect(nextUp(all, { module: 'kehikot.claude', id: 'o', project: 2 })?.item.id).toBe('a')
    expect(nextUp(all, { module: 'kehikot.claude', id: 'a' })?.item.id).toBe('o')
    expect(nextUp(all, { module: 'kehikot.claude', id: 'gone' })?.item.id).toBe('o')
    expect(nextUp(arrange(readOf(), { show: 'all', where: 'everywhere' }), null)).toBeNull()
  })

  test('one item in two projects is two steps of Next; after its project opened it is found by its key', () => {
    const twice = arrange(readOf({ items: [item({ id: 'x' }), item({ id: 'y', entered: 9_000 })], elsewhere: [{ project: { id: 2, name: 'Other' }, items: [item({ id: 'x' })] }] }), { show: 'all', where: 'everywhere' })
    expect(nextUp(twice, { module: 'kehikot.claude', id: 'x' })?.project?.id).toBe(2)
    expect(nextUp(twice, { module: 'kehikot.claude', id: 'x', project: 2 })?.item.id).toBe('y')
    expect(nextUp(all, { module: 'kehikot.claude', id: 'a', project: 1 })?.item.id).toBe('o')
  })

  test('without anything that needs you: what is working', () => {
    const quiet = readOf({ items: [item({ id: 'w', state: 'working' })] })
    expect(topOf(arrange(quiet, { show: 'all', where: 'everywhere' }))?.item.id).toBe('w')
    expect(topOf(arrange(readOf(), { show: 'all', where: 'everywhere' }))).toBeNull()
  })
})

describe('what is said of the scope, and whose a bulk act is', () => {
  test('the host’s scopes are both inside one project', () => {
    expect([scopeOf('everywhere'), scopeOf('project'), scopeOf('here')]).toEqual(['everywhere', 'everywhere', 'here'])
  })

  test('the line and Next’s words', () => {
    expect(elsewhereWords(1)).toBe('1 needs you in other projects')
    expect(elsewhereWords(2)).toBe('2 need you in other projects')
    expect(nothingNext('everywhere', 0)).toBe('Nothing needs you.')
    expect(nothingNext('project', 2)).toBe('Nothing needs you in this project. 2 need you in other projects.')
    expect(nothingNext('here', 0)).toBe('Nothing needs you in this space.')
  })

  test('bulk labels: plain for this project’s rows, its own name when others are listed, none when only others are', () => {
    const mine: Shown = { item: item({ id: 'a', state: 'done' }) }
    const theirs: Shown = { item: item({ id: 'b', state: 'done' }), project: { id: 2, name: 'Other' } }
    expect(seenAllWords([mine])).toBe('Mark finished as seen')
    expect(seenAllWords([mine, theirs])).toBe('Mark this project’s as seen')
    expect([seenAllReaches([theirs]), seenAllReaches([theirs, mine])]).toEqual([false, true])
    expect(['everywhere', 'project', 'here'].map((where) => earlierWords(where as 'here'))).toEqual(['Earlier in this project', 'Earlier', 'Earlier'])
    expect(forgetWords('everywhere')).toBe('Forget what is shown from this project')
    expect(forgetWords('project')).toBe('Forget what is shown')
  })

  test('why the list is empty, by the scope', () => {
    const say = (where: 'everywhere' | 'project' | 'here', moreElsewhere = false) => emptyWords({ filter: { show: 'all', where }, hiddenByFilter: false, moreElsewhere })
    expect(say('everywhere')).toBe('Nothing in any project right now.')
    expect(say('project')).toBe('Nothing in this project right now.')
    expect(say('here')).toBe('Nothing in this space or under it right now.')
    expect(say('here', true)).toContain('scope to Project')
  })
})

describe('an offer (go)', () => {
  test('its words: the host’s label, else Take me there; its state is said as an offer', async () => {
    const { goWords, stateSaid, fold } = await import('../src/inbox.ts')
    const { item } = await import('./fixtures.ts')
    const offer = item({ id: 'offer:1', state: 'done', go: {} })
    expect(goWords(offer)).toBe('Take me there')
    expect(goWords(item({ id: 'o2', go: { label: 'Show me' } }))).toBe('Show me')
    expect(goWords(item({ id: 'plain' }))).toBeNull()
    expect(stateSaid(offer)).toBe('offers to show you')
    /* Never folded with the module's other rows: its button is the point. */
    const many = [1, 2, 3, 4, 5].map((n) => item({ id: `d${n}`, state: 'done' }))
    const rows = fold(shown([...many, offer]))
    expect(rows.find((one) => one.head.item.id === 'offer:1')?.members).toHaveLength(1)
    expect(rows.find((one) => one.head.item.id !== 'offer:1')?.members.length).toBe(5)
  })
})

describe('questions: the host’s answered here, a module’s in its conversation', () => {
  const q = { text: 'Uninstall it?', choices: ['Uninstall', 'Not now'], answered: null }
  test('only the host’s own lists, by exact list and id, are answerable; never by words, prefix or choices', () => {
    expect(answerable(item({ id: 'retired-installed', module: 'kehikko.modules', question: q }))).toBe(true)
    expect(answerable(item({ id: 'gh#12', module: 'kehikko.trackers', question: q }))).toBe(true)
    expect(answerable(item({ id: 'notice:3:2', module: 'kehikko.notices', question: q }))).toBe(true)
    /* Every list the host answers itself (its `HOST_QUESTIONS`), so Move it and Clear them have their buttons (kehikko#743). */
    for (const [module, id] of [['kehikko.clearing', 'proposal:1'], ['kehikko.worktrees', 'quiet:4'], ['kehikko.worktrees', 'tidy:offer'], ['kehikko.spaces', 'finished:2'], ['kehikko.tree', 'move-to-tree'], ['kehikko.restarts', 'ask:3'], ['kehikko.restarts', 'failed:3']] as const) {
      expect(answerable(item({ id, module, question: q }))).toBe(true)
    }
    for (const [module, id] of [['kehikko.modules', 'retired-installed-x'], ['kehikko.modulesx', 'retired-installed'], ['kehikko', 'retired-installed'], ['kehikot.claude', 'retired-installed'], ['kehikko.notices', 'notice:0:1'], ['kehikko.settings', 'x'], ['kehikko.tree', 'move-to-tree-x'], ['kehikko.clearing', 'closed:1'], ['constructor', 'x'], ['__proto__', 'x']] as const) {
      expect(answerable(item({ id, module, question: q }))).toBe(false)
    }
    expect(answerable(item({ id: 'retired-installed', module: 'kehikko.modules' }))).toBe(false)
  })
  test('a module’s question is text, from `asks` or (an older host) from `question`', () => {
    expect(asksOf(item({ id: 'a', asks: { text: 'Merge?', count: 2 } }))).toEqual({ text: 'Merge?', count: 2 })
    expect(asksOf(item({ id: 'a', question: { text: 'Merge?', choices: ['Y'], answered: 'Y' } }))).toEqual({ text: 'Merge?', count: 1, answered: 'Y' })
    expect(asksOf(item({ id: 'retired-installed', module: 'kehikko.modules', question: q }))).toBeNull()
    expect(asksOf(item({ id: 'a' }))).toBeNull()
  })
  test('Go to it is its way there; one conversation folds into one row however many, counted once; an answered one does not count', () => {
    expect(goingOf(item({ id: 'a', asks: { text: 'Merge?', count: 1 } }))?.label).toBe('Go to it')
    const t = (id: string, thread: string, extra = {}) => item({ id, asks: { text: id, count: 1, thread }, ...extra })
    const list = shown([t('a', 'one'), t('b', 'one'), item({ id: 'x' }), t('c', 'two'), t('d', 'one', { module: 'kehikot.codex' })])
    const rows = fold(list)
    expect(rows.map((row) => row.members.map((one) => one.item.id))).toEqual([['a', 'b'], ['x'], ['c'], ['d']])
    expect(rows[0]!.thread).toBe(true)
    expect(countOf(list)).toBe(4)
    expect(countOf(shown([item({ id: 'y', asks: { text: 'old', count: 1, answered: 'Yes' } })]))).toBe(0)
    /* Answered, it waits on its conversation: drawn with what is going on, never in Needs you, nor Next's (#1113). */
    const answered = item({ id: 'y', asks: { text: 'old', count: 1, answered: 'Yes' } })
    expect(waitsOnPerson(answered)).toBe(false)
    const all = arrange({ items: [answered, t('z', 'two')], elsewhere: [] }, { show: 'all', where: 'everywhere' })
    expect(all.needs.map((one) => one.item.id)).toEqual(['z'])
    expect(all.working.map((one) => one.item.id)).toEqual(['y'])
    expect(arrange({ items: [answered], elsewhere: [] }, { show: 'needs', where: 'everywhere' }).working).toEqual([])
    expect(nextUp(arrange({ items: [answered], elsewhere: [] }, { show: 'all', where: 'everywhere' }), null)).toBeNull()
    const elsewhere = fold([{ item: t('a', 'one') }, { item: t('b', 'one'), project: { id: 7, name: 'Other' } }])
    expect(elsewhere).toHaveLength(2)
    expect(fold(shown(Array.from({ length: 500 }, (_, i) => t(`q${i}`, 'one'))))).toHaveLength(1)
    expect(questionsSaid(1)).toBe('1 question')
    expect(questionsSaid(3)).toBe('3 questions')
  })
})

describe('items waiting to be adopted: ONE row per project, one press', () => {
  const waiting = (id: string, entered: number, over: Partial<ReturnType<typeof item>> = {}) =>
    item({ id, module: 'kehikko.trackers', by: 'Tracker', adoptable: true, entered, ...over })

  test('a group of five, in any state, is one row, newest first, with the newest as its head', () => {
    const list = [waiting('a', 1), waiting('b', 5, { state: 'done' }), item({ id: 'other', module: 'm.x' }), waiting('c', 3), waiting('d', 2), waiting('e', 4, { state: 'done' })]
    const rows = fold(shown(list))
    expect(rows.map((row) => ids(row.members))).toEqual([['b', 'e', 'c', 'd', 'a'], ['other']])
    expect(rows[0]).toMatchObject({ adopt: true, key: expect.stringContaining('adopt:') })
    expect(rows[0]!.head.item.id).toBe('b')
    expect(adoptGroupSaid(rows[0]!.members.length, 'Tracker')).toBe('5 tracker items to adopt')
  })

  test('one arriving joins the row, one adopted leaves it; one alone is its own row', () => {
    const three = [waiting('a', 1), waiting('b', 2), waiting('c', 3)]
    expect(ids(fold(shown([...three, waiting('n', 9)]))[0]!.members)).toEqual(['n', 'c', 'b', 'a'])
    /* Adopted: the host no longer says it is adoptable (a space names it), so it is not in the row. */
    expect(fold(shown([waiting('a', 1), waiting('b', 2, { adoptable: false })])).map((row) => [row.adopt === true, ids(row.members)])).toEqual([
      [false, ['a']],
      [false, ['b']],
    ])
    expect(adoptGroupSaid(1, 'Tracker')).toBe('1 tracker item to adopt')
  })

  test('the rest of a module’s items fold as before, without the ones waiting; never across projects', () => {
    const project = { id: 7, name: 'Other' }
    const list: Shown[] = [
      ...shown([waiting('a', 1), waiting('b', 2), item({ id: 'x1', module: 'kehikko.trackers' }), item({ id: 'x2', module: 'kehikko.trackers' })]),
      { item: waiting('o1', 1), project },
      { item: waiting('o2', 2), project },
    ]
    const rows = fold(list)
    expect(rows.map((row) => ids(row.members))).toEqual([['b', 'a'], ['x1'], ['x2'], ['o2', 'o1']])
    expect(rows[3]!.head.project).toEqual(project)
  })
})
