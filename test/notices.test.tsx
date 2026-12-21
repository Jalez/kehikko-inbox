import { journey } from './journey.ts'
import { afterEach, describe, expect, test } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NOTICE_LIMITS, SERVER_METHODS, actNeedsPress, inboxNoticeActParams, inboxNoticeReplyParams, inboxNoticeSchema, inboxNoticeUseParams, inboxNoticeWriteParams, inboxOverlapSchema, type InboxNotice, type InboxNoticesResult, type InboxOverlap, type InboxReadResult } from 'kehikot-module-protocol'
import { HostRefused } from 'kehikot-module-protocol/client'

import { answer } from '../doors.ts'
import { Screen, type Signal } from '../src/app.tsx'
import { footerItems } from '../src/footer.ts'
import { headerItems } from '../src/header.ts'
import { DEFAULT_FILTER, arrange, tallyOf, tallySaid, type Filter } from '../src/inbox.ts'
import { NO_DRAFT, aboutSaid, lookOf, moduleOf, preview, sharedAt, sharingOf, sharingSaid, sharingWho, spaceNames, toSaid, untilOf, whoOf, written } from '../src/notices.ts'
import { inboxApi, readNotices } from '../src/wire/inbox-api.ts'
import type { Host } from '../src/wire/use-kehikot.ts'
import { item, readOf } from './fixtures.ts'

/** The project's notice board (protocol 2.114.0): the person's side of it. */

afterEach(cleanup)

const NOW = Date.parse('2026-11-30T12:00:00.000Z')
const inMs = (ms: number) => new Date(NOW + ms).toISOString()
const HOUR = 3_600_000
const PLACE = { epic: null, parts: [], kehikko: null }
const FROM = { module: 'kehikot.claude', name: 'Claude Code', session: 'b1946ac9-2492-4d23', place: PLACE, person: false }

function notice(over: Partial<InboxNotice> & Pick<InboxNotice, 'id'>): InboxNotice {
  return inboxNoticeSchema.parse({ rev: 1, at: inMs(-HOUR), until: inMs(3 * HOUR), text: `notice ${over.id}`, about: {}, to: { project: true }, from: FROM, replies: true, ...over })
}
const PERSON = { module: 'kehikko', name: 'Inbox', session: null, place: PLACE, person: true }
const boardOf = (over: Partial<InboxNoticesResult> = {}): InboxNoticesResult => ({ rev: 1, notices: [], overlaps: [], off: [], ended: 0, ...over })
const session = (module: string, id: string, name: string) => ({ module, session: id, name })
const overlap = (kind: InboxOverlap['kind'], at: string, one: ReturnType<typeof session>, other: ReturnType<typeof session>) => inboxOverlapSchema.parse({ kind, at, one, with: other })
const plain = spaceNames([])

describe('the words', () => {
  test('until: the time left, the work, kept, and the person’s own', () => {
    expect(untilOf(notice({ id: 1 }), NOW)).toMatchObject({ short: 'in 3 h', long: 'ends in 3 h' })
    expect(untilOf(notice({ id: 1 }), NOW).whole).toContain('or earlier when its conversation closes for good')
    expect(untilOf(notice({ id: 1, until: inMs(8 * HOUR - 1000) }), NOW).long).toBe('ends in 8 h')
    expect(untilOf(notice({ id: 1, until: inMs(90_000) }), NOW)).toMatchObject({ short: 'in 2m', long: 'ends in 2 min' })
    expect(untilOf(notice({ id: 1, until: inMs(5 * 24 * HOUR) }), NOW).long).toBe('ends in 5 days')
    expect(untilOf(notice({ id: 1, until: inMs(-1) }), NOW).long).toBe('ending now')
    const work = untilOf(notice({ id: 1, about: { branch: 'feat/x', refs: ['!5'] } }), NOW)
    expect(work).toMatchObject({ short: 'in 3 h', long: 'until the work ends, 3 h at most' })
    expect(work.whole).toContain('every change it names is merged or closed, or its branch is gone')
    expect(untilOf(notice({ id: 1, until: null, permanent: true }), NOW).long).toBe('kept')
    expect(untilOf(notice({ id: 1, until: null, permanent: true, from: PERSON }), NOW).long).toBe('until you end it')
    /* The person's timed one ends by its time alone, whatever it names. */
    expect(untilOf(notice({ id: 1, from: PERSON, about: { branch: 'b' } }), NOW)).toMatchObject({ long: 'ends in 3 h' })
    expect(untilOf(notice({ id: 1, from: PERSON, about: { branch: 'b' } }), NOW).whole).not.toContain('earlier')
  })

  test('who is the host’s stamp; only another module’s can be turned off', () => {
    expect(whoOf(notice({ id: 1 }))).toBe('Claude Code')
    expect(whoOf(notice({ id: 1, from: PERSON }))).toBe('You')
    expect(moduleOf(notice({ id: 1 }))).toBe('kehikot.claude')
    expect(moduleOf(notice({ id: 1, from: PERSON }))).toBeNull()
    expect(moduleOf(notice({ id: 1, from: { ...FROM, module: 'kehikko.host' } }))).toBeNull()
    expect([notice({ id: 1 }), notice({ id: 1, wants: 'permanent' }), notice({ id: 1, until: null, permanent: true }), notice({ id: 1, from: PERSON })].map(lookOf)).toEqual(['stands', 'asks', 'kept', 'yours'])
  })

  test('about and for, in words; a space by the names the host gave, by its id without', () => {
    const names = spaceNames([{ space: [{ id: 'auth', name: 'Auth' }, { id: 'sign-in', name: 'Sign-in' }] }])
    expect(names(['auth', 'sign-in', 'new'])).toBe('Auth › Sign-in › new')
    expect(aboutSaid({ paths: ['src/a.ts', 'docs/'], refs: ['!5'], branch: 'feat/x', space: ['auth'] }, names)).toBe('Files: src/a.ts, docs/ · Change or issue: !5 · Branch: feat/x · Space: Auth')
    expect(toSaid(notice({ id: 1 }), names)).toBe('every agent session in this project')
    expect(toSaid(notice({ id: 1, to: { place: { epic: 'auth', space: ['auth', 'sign-in'] } } }), names)).toBe('agent sessions in the space Auth › Sign-in')
    expect(toSaid(notice({ id: 1, here: true, to: { place: { kehikko: 'wide' } } }), names)).toBe('agent sessions on this kehikko')
  })

  test('overlaps: pairs become sessions that share one thing', () => {
    const [a, b, c] = [session('kehikot.claude', 'a', 'Claude Code'), session('kehikot.codex', 'b', 'Codex'), session('kehikot.claude', 'c', 'Claude Code')]
    const groups = sharingOf([overlap('branch', 'feat/x', a, b), overlap('branch', 'feat/x', a, c), overlap('branch', 'feat/x', b, c), overlap('folder', '/w/trees/login', a, b)])
    expect(groups.map(sharingSaid)).toEqual(['Three sessions work on the same branch', 'Two sessions work in the same worktree'])
    expect(groups.map(sharingWho)).toEqual(['Claude Code (2) and Codex', 'Claude Code and Codex'])
    expect(groups.map((one) => sharedAt(one, plain))).toEqual(['feat/x', 'login'])
  })
})

describe('what the form would post', () => {
  test('one line, as the sessions are told it; 8 hours unless said', () => {
    expect(written(NO_DRAFT)).toBeNull()
    expect(written({ ...NO_DRAFT, text: ' main is\nfrozen​ now ' })).toEqual({ ok: true, params: { text: 'main is frozen now', minutes: NOTICE_LIMITS.MINUTES_DEFAULT, permanent: false } })
    expect(written({ text: 'x', paths: 'src/a.ts, docs/', refs: '!5 o/r#1', branch: ' feat/x ', length: 'kept' })).toEqual({ ok: true, params: { text: 'x', about: { paths: ['src/a.ts', 'docs/'], refs: ['!5', 'o/r#1'], branch: 'feat/x' }, permanent: true } })
    const post = written({ ...NO_DRAFT, text: 'x', length: '7d' })
    expect(post?.ok && untilOf(preview(post.params, NOW), NOW).long).toBe('ends in 7 days')
  })

  test('refused before it is sent, in words: a key, too long, a path of elsewhere', () => {
    const why = (over: Partial<typeof NO_DRAFT>) => (written({ ...NO_DRAFT, text: 'x', ...over }) as { why?: string }).why
    expect(why({ text: `key ghp_${'a'.repeat(30)}` })).toContain('looks like it holds a key')
    expect(why({ text: 'x'.repeat(501) })).toBe('At most 500 characters.')
    expect(why({ paths: '/etc/passwd' })).toStartWith('Files: ')
    expect(why({ paths: Array.from({ length: 9 }, (_, n) => `a${n}`).join(' ') })).toBe('Files: at most 8.')
    expect(why({ branch: 'two words' })).toStartWith('Branch: ')
  })
})

test('the board is read notice by notice: one that does not read costs itself', () => {
  const said: string[] = []
  const got = readNotices({ rev: 2, notices: [notice({ id: 1 }), { ...notice({ id: 2 }), until: null }], overlaps: ['x'], off: [{ id: 'kehikot.codex', name: 'Codex' }], ended: 2 }, (line) => void said.push(line))
  expect(got.notices.map((one) => one.id)).toEqual([1])
  expect(got.off).toEqual([{ id: 'kehikot.codex', name: 'Codex' }])
  expect(said.length).toBe(2)
})

test('no act is an agent’s: none is a server’s, in the header or the footer, or behind a door; and each waits for a press', () => {
  const acts = ['inbox.noticeAct', 'inbox.noticeWrite', 'inbox.noticeReply', 'inbox.noticeUse']
  for (const one of acts) {
    expect((SERVER_METHODS as readonly string[]).includes(one)).toBe(false)
    expect(actNeedsPress(one, {})).toBe(true)
  }
  expect(headerItems(DEFAULT_FILTER).map((one) => one.id)).toEqual(['show'])
  expect(footerItems({ tally: { needs: 0, working: 0, finished: 0, elsewhere: 0, notices: 2 }, next: null, trouble: null }).map((one) => one.id)).toEqual(['count', 'next'])
  expect(answer('POST', '/mcp', new URLSearchParams(), {}, null)?.status).toBe(404)
})

/* ---- the page ---- */

type Answers = Record<string, (params: Record<string, unknown>) => unknown>

function show(board: InboxNoticesResult | null, { read = readOf(), answers = {}, filter = DEFAULT_FILTER, height = 600, host: over = {} }: { read?: InboxReadResult; answers?: Answers; filter?: Filter; height?: number; host?: Partial<Host> } = {}) {
  const asked: { method: string; params: Record<string, unknown> }[] = []
  const footers: unknown[] = []
  const now = { board, read }
  const all: Answers = {
    'inbox.read': () => now.read,
    'inbox.log': () => ({ rows: [], more: false, total: 0 }),
    'inbox.act': () => ({ outcome: 'done', changed: 1, why: '' }),
    'inbox.noticeAct': () => ({ outcome: 'done', why: '' }),
    'inbox.noticeWrite': () => ({ outcome: 'posted', id: 9, why: '' }),
    'inbox.noticeReply': () => ({ outcome: 'sent', why: '' }),
    'inbox.noticeUse': () => ({ outcome: 'done', changed: 1, why: '' }),
    ...answers,
  }
  const request = async (method: string, params: Record<string, unknown> = {}) => {
    asked.push({ method, params })
    const said = all[method] ?? (method === 'inbox.notices' && now.board ? () => now.board : undefined)
    if (!said) throw new HostRefused({ reason: 'unknown-method', error: `no ${method}` })
    return said(params)
  }
  const host: Host = { where: 'hosted', projectPath: '/w', project: 'Kehikot', answers: null, drawsFooter: true, visible: true, request, header() {}, footer: (items) => void footers.push(items), ready() {}, ...over }
  const api = inboxApi(host.request)
  let filterNow = filter
  const view = (signal: Signal | null, at: Host = host) => <Screen host={at} api={api} filter={filterNow} onFilter={(next) => void (filterNow = next)} signal={signal} box={{ height }} now={() => NOW} />
  const drawn = render(view(null))
  let n = 0
  return {
    asked,
    now,
    footers,
    filter: () => filterNow,
    acts: () => asked.filter(({ method }) => !['inbox.read', 'inbox.log', 'inbox.notices'].includes(method)),
    boards: () => asked.filter(({ method }) => method === 'inbox.notices'),
    project: (path: string) => act(async () => drawn.rerender(view(null, { ...host, projectPath: path }))),
    /** The host says the record changed, with the board: a new revision. */
    changed: (over: Partial<typeof now>) => {
      Object.assign(now, over)
      now.read = { ...now.read, rev: now.read.rev + 1 }
      return act(async () => drawn.rerender(view({ kind: 'changed', next: null, n: ++n })))
    },
  }
}

const section = () => screen.findByRole('region', { name: 'notices' })
const row = async (label: string) => fireEvent.click(await screen.findByRole('button', { name: `More of ${label}` }))
const press = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
const texts = () => [...document.querySelectorAll('[data-notices] [data-label]')].map((one) => one.textContent)

describe('the section', () => {
  test('one row a notice, in the host’s order, with who and until; a press opens it and asks the host nothing', async () => {
    const at = show(boardOf({ notices: [notice({ id: 2, from: PERSON, text: 'frozen', until: null, permanent: true }), notice({ id: 1, text: 'rewriting auth', about: { paths: ['server/auth/**'], branch: 'feat/x' } })] }))
    const there = await section()
    expect(texts()).toEqual(['frozen', 'rewriting auth'])
    expect([...there.querySelectorAll('[data-by]')].map((one) => one.textContent)).toEqual(['YYou', 'CClaude Code'])
    expect([...there.querySelectorAll('time')].map((one) => one.firstChild!.textContent)).toEqual(['until you end it', 'until the work ends, 3 h at most'])
    expect(there.querySelector('[data-body]')).toBeNull()
    const before = at.asked.length
    fireEvent.click(there.querySelectorAll('[data-row]')[1]!)
    const body = there.querySelector('[data-body]') as HTMLElement
    expect(body.querySelector('[data-notice-text]')?.textContent).toBe('rewriting auth')
    expect(body.textContent).toContain('Files: server/auth/**'.replace('Files', 'File'))
    expect(body.textContent).toContain('Branch: feat/x')
    expect(body.textContent).toContain('For every agent session in this project.')
    expect(body.textContent).toContain('session b1946ac9…')
    expect(within(body).queryByRole('button', { name: 'Decline' })).toBeNull()
    fireEvent.click(there.querySelectorAll('[data-row]')[1]!)
    expect(there.querySelector('[data-body]')).toBeNull()
    expect(at.asked.length).toBe(before)
  })

  test('text is text: never markup, never a link', async () => {
    const evil = '<a href="https://evil.example">x</a> <b>y</b>'
    show(boardOf({ notices: [notice({ id: 1, text: evil, about: { branch: 'https://evil.example/b' } })] }))
    await row(evil)
    expect(document.querySelector('[data-notice-text]')?.textContent).toBe(evil)
    expect(document.querySelector('a, [data-section=notices] b')).toBeNull()
  })

  test('possibly out of date is words and a shape, on the row and in the body, and takes nothing back', async () => {
    show(boardOf({ notices: [notice({ id: 1, stale: true })] }))
    const there = await section()
    expect(within(there).getByRole('img', { name: 'possibly out of date: its session is not working now' })).toBeTruthy()
    await row('notice 1')
    expect(there.querySelector('[data-fresh]')?.textContent).toBe('possibly out of date: its session is not working now')
    expect(within(there).getByRole('button', { name: 'End now' })).toBeTruthy()
  })

  test('closed while there is no notice, open when there is; afterwards it is the person’s: a notice that arrives opens nothing', async () => {
    const at = show(boardOf({ overlaps: [overlap('branch', 'b', session('kehikot.a', 'a', 'A'), session('kehikot.b', 'b', 'B'))] }))
    const there = await section()
    expect(there.querySelector('[data-overlaps]')).toBeNull()
    expect(there.querySelector('[data-notices-count]')?.textContent).toBe('0 · 1 shared')
    await at.changed({ board: boardOf({ notices: [notice({ id: 1 })] }) })
    expect(there.querySelector('[data-notices-count]')?.textContent).toBe('1')
    expect(texts()).toEqual([])
    fireEvent.click(within(there).getByRole('button', { name: /Notices in this project/ }))
    expect(texts()).toEqual(['notice 1'])
    await at.changed({ board: boardOf() })
    expect(there.textContent).toContain('No notices.')
  })

  test('overlaps stand apart, in words, with nothing to press', async () => {
    const [a, b] = [session('kehikot.claude', 'a', 'Claude Code'), session('kehikot.codex', 'b', 'Codex')]
    show(boardOf({ notices: [notice({ id: 1 })], overlaps: [overlap('branch', 'feat/x', a, b)] }))
    const there = await section()
    const shared = there.querySelector('[data-overlaps]') as HTMLElement
    expect(shared.textContent).toContain('Two sessions work on the same branch, feat/x: Claude Code and Codex')
    expect(shared.querySelector('button, a, input')).toBeNull()
    expect(there.querySelector('[data-notices]')!.contains(shared)).toBe(false)
  })

  test('This kehikko lists what is for it and counts the rest; Needs you only lists none', async () => {
    const board = boardOf({ notices: [notice({ id: 1 }), notice({ id: 2, here: false, to: { place: { kehikko: 'other' } } })] })
    const at = show(board, { filter: { show: 'all', where: 'here' } })
    await section()
    expect(texts()).toEqual(['notice 1'])
    /* Said, not pressed: what the Inbox shows is its container's scope. */
    expect(screen.getByText('1 for other places in this project')).toBeTruthy()
    expect(at.filter().where).toBe('here')
    cleanup()
    const needs = show(board, { filter: { show: 'needs', where: 'everywhere' } })
    await waitFor(() => expect(needs.boards().length).toBe(1))
    expect(screen.queryByRole('region', { name: 'notices' })).toBeNull()
    expect(JSON.stringify(needs.footers.at(-1))).not.toContain('notice')
  })

  test('a host with no board shows no section, says nothing of it and is asked once', async () => {
    const at = show(null)
    await screen.findByText('Nothing needs you')
    await at.changed({})
    expect(at.boards().length).toBe(1)
    expect(screen.queryByRole('region', { name: 'notices' })).toBeNull()
    expect(document.querySelector('[role=alert]')).toBeNull()
    cleanup()
    const told = show(boardOf(), { host: { answers: ['inbox.read'] } })
    await screen.findByText('Nothing needs you')
    expect(told.boards()).toEqual([])
  })

  test('one that could not be read says why, and reads again on a press', async () => {
    let fails = true
    const at = show(null, {
      answers: {
        'inbox.notices': () => {
          if (fails) throw new HostRefused({ reason: 'failed', error: 'This Kehikot could not read the notice board now.' })
          return boardOf({ notices: [notice({ id: 1 })] })
        },
      },
    })
    expect((await screen.findByRole('alert')).textContent).toContain('could not read the notice board now')
    fails = false
    await press('Read again')
    expect(texts()).toEqual(['notice 1'])
    expect(at.acts()).toEqual([])
  })

  test('another project’s board is never drawn as this one’s', async () => {
    let wait: (() => void) | null = null
    let slow = false
    const at = show(null, { answers: { 'inbox.notices': () => (slow ? new Promise((done) => (wait = () => done(boardOf({ notices: [notice({ id: 2 })] })))) : boardOf({ notices: [notice({ id: 1 })] })) } })
    await section()
    slow = true
    await at.project('/other')
    expect(screen.queryByText('notice 1')).toBeNull()
    await act(async () => wait!())
    expect(texts()).toEqual(['notice 2'])
  })
})

describe('the person’s acts, each on its own press', () => {
  test('the section has its X like every section: End all N in Notices, seen without opening anything, ending each shown', async () => {
    const at = show(boardOf({ notices: [notice({ id: 4 }), notice({ id: 5 })] }))
    const x = within(await section()).getByRole('button', { name: 'End all 2 in Notices' })
    expect(x.hasAttribute('data-section-dismiss')).toBe(true)
    await act(async () => void fireEvent.click(x))
    expect(at.acts()).toEqual([
      { method: 'inbox.noticeAct', params: { do: 'end', id: 4 } },
      { method: 'inbox.noticeAct', params: { do: 'end', id: 5 } },
    ])
  })

  test('a kept one is not kept again; the person’s own has no Reply and no module to turn off', async () => {
    show(boardOf({ notices: [notice({ id: 1, from: PERSON, until: null, permanent: true, replies: false })] }))
    await row('notice 1')
    expect([...document.querySelectorAll('[data-notice-acts] button')].map((one) => one.textContent)).toEqual(['End now'])
  })

  test('swapped under the reader: the words stay as they were read, Keep is held, and takes the new rev only once looked at', async () => {
    const at = show(boardOf({ notices: [notice({ id: 4, rev: 1, text: 'first', wants: 'permanent' })] }))
    await row('first')
    await at.changed({ board: boardOf({ notices: [notice({ id: 4, rev: 2, text: 'second', wants: 'permanent' })] }) })
    expect(document.querySelector('[data-notice-text]')?.textContent).toBe('first')
    expect(document.querySelector('[data-notice-changed]')?.textContent).toContain('It changed, look again.')
    expect((screen.getByRole('button', { name: 'Keep' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Decline' }) as HTMLButtonElement).disabled).toBe(true)
    await press('Keep')
    expect(at.acts()).toEqual([])
    await press('Show what it says now')
    expect(document.querySelector('[data-notice-text]')?.textContent).toBe('second')
    await press('Keep')
    expect(at.acts()).toEqual([{ method: 'inbox.noticeAct', params: { do: 'keep', id: 4, rev: 2 } }])
  })

  test('the same words at a later rev (its time, or the keeping itself) are not said to have changed', async () => {
    const at = show(boardOf({ notices: [notice({ id: 4, rev: 1 })] }))
    await row('notice 4')
    await at.changed({ board: boardOf({ notices: [notice({ id: 4, rev: 2, until: inMs(5 * HOUR) })] }) })
    expect(document.querySelector('[data-notice-changed]')).toBeNull()
    await press('Keep')
    expect(at.acts()[0]!.params).toEqual({ do: 'keep', id: 4, rev: 2 })
  })

  test('the host says it changed: said beside the notice, and the board read again', async () => {
    const at = show(boardOf({ notices: [notice({ id: 4 })] }), { answers: { 'inbox.noticeAct': () => ({ outcome: 'changed', why: 'x' }) } })
    await row('notice 4')
    await press('Keep')
    expect(document.querySelector('[data-notice-said]')?.textContent).toBe('It changed, look again. Nothing was done.')
    expect(at.boards().length).toBe(2)
  })

  test('declined: the host’s sentence', async () => {
    show(boardOf({ notices: [notice({ id: 4 })] }), { answers: { 'inbox.noticeAct': () => ({ outcome: 'declined', why: 'A press in this frame is needed.' }) } })
    await row('notice 4')
    await press('End now')
    expect(document.querySelector('[data-notice-said]')?.textContent).toBe('A press in this frame is needed.')
  })

  test('not posted: why, and nothing typed is lost; another project has its own draft', async () => {
    const at = show(boardOf(), { answers: { 'inbox.noticeWrite': () => ({ outcome: 'declined', id: null, why: 'No.' }) } })
    await section()
    await press('Write one')
    fireEvent.change(screen.getByRole('textbox', { name: 'What the notice says' }), { target: { value: 'frozen' } })
    await press('Post')
    expect(screen.getByText('Not posted: No.')).toBeTruthy()
    await press('Cancel')
    await press('Write one')
    expect((screen.getByRole('textbox', { name: 'What the notice says' }) as HTMLTextAreaElement).value).toBe('frozen')
    await at.project('/other')
    await section()
    await press('Write one')
    expect((screen.getByRole('textbox', { name: 'What the notice says' }) as HTMLTextAreaElement).value).toBe('')
  })
})

describe('a proposal is an Inbox item', () => {
  const LONG = `Never push to main from here. ${'x'.repeat(200)} the end`
  const asks = (over: Parameters<typeof item>[0] = { id: 'notice:7:2' }) => item({ module: 'kehikko.notices', by: 'Notice board', priority: 'low', label: 'Keep this notice? Never push to main fr…', where: 'Kehikot', notice: { id: 7, rev: 2 }, ...over })
  const board = (over: Partial<InboxNotice> = {}) => boardOf({ notices: [notice({ id: 7, rev: 2, text: LONG, wants: 'permanent', ...over })] })

  test('an ordinary row of Needs you, counted once as the host counts; a notice is not', () => {
    const tally = tallyOf(arrange(readOf({ items: [asks()] }), DEFAULT_FILTER))
    expect(tally.needs).toBe(1)
    expect(tallySaid({ needs: 0, working: 0, finished: 0, elsewhere: 0, notices: 1 })).toBe('Nothing needs you · 1 notice')
    expect(tallySaid({ ...tally, working: 1, notices: 3, elsewhere: 2 })).toBe('1 needs you · 1 working · 3 notices · 2 in other projects')
    expect(footerItems({ tally: { needs: 0, working: 0, finished: 0, elsewhere: 0, notices: 3 }, next: null, trouble: null })[0]).toMatchObject({ text: 'Nothing needs you · 3 notices', level: 'normal' })
  })

  test('opened: the whole text, Keep and Decline with its rev, and no way anywhere', async () => {
    const at = show(board(), { read: readOf({ items: [asks()] }) })
    const needs = await screen.findByRole('region', { name: 'needs you' })
    await act(async () => void fireEvent.click(needs.querySelector('[data-row]')!))
    const body = needs.querySelector('[data-body]') as HTMLElement
    expect(body.querySelector('[data-notice-text]')?.textContent).toBe(LONG)
    expect([...body.querySelectorAll('[data-notice-acts] button')].map((one) => one.textContent)).toEqual(['Keep', 'Decline'])
    expect(body.querySelector('[data-go-there]')).toBeNull()
    expect(body.querySelector('[data-notice-from]')?.textContent).toContain('From Claude Code · session b1946ac9…')
    expect(body.textContent).not.toContain('Keep this notice?')
    await act(async () => void fireEvent.click(within(body).getByRole('button', { name: 'Keep' })))
    await act(async () => void fireEvent.click(within(body).getByRole('button', { name: 'Decline' })))
    expect(at.acts().map((one) => one.params)).toEqual([{ do: 'keep', id: 7, rev: 2 }, { do: 'decline', id: 7, rev: 2 }])
  })

  test('without its whole text there is nothing to keep', async () => {
    const at = show(boardOf(), { read: readOf({ items: [asks()] }) })
    const needs = await screen.findByRole('region', { name: 'needs you' })
    await act(async () => void fireEvent.click(needs.querySelector('[data-row]')!))
    expect(needs.querySelector('[data-body]')?.textContent).toContain('no longer on the notice board')
    expect(within(needs).queryByRole('button', { name: 'Keep' })).toBeNull()
    expect(at.acts()).toEqual([])
  })

  journey('proposal', () => {
    let at: ReturnType<typeof show>
    let needs: HTMLElement
    return {
      async 'a proposal from Portal'() {
        at = show(null, { read: readOf({ elsewhere: [{ project: { id: 5, name: 'Portal' }, items: [asks()] }] }), answers: { 'inbox.notices': params => params.project === 5 ? board() : boardOf() } })
        needs = await screen.findByRole('region', { name: 'needs you' })
        await section()
        expect(at.boards().map(one => one.params)).toEqual([{}])
      },
      async 'I open the proposal'() {
        await act(async () => void fireEvent.click(needs.querySelector('[data-row]')!))
      },
      'the Inbox reads the Portal board'() {
        expect(at.boards().map(one => one.params)).toEqual([{}, { project: 5 }])
      },
      async 'I keep the proposed notice'() {
        await press('Keep')
      },
      'Portal receives the decision for that revision'() {
        expect(at.acts()).toEqual([{ method: 'inbox.noticeAct', params: { do: 'keep', id: 7, rev: 2, project: 5 } }])
      },
    }
  })

  test('the one line: how many notices, and a proposal read under it with Keep and Decline', async () => {
    const at = show(board(), { read: readOf({ items: [asks()] }), height: 40 })
    expect(await screen.findByRole('img', { name: '1 notice' })).toBeTruthy()
    fireEvent.click(document.querySelector('[data-small-line] [data-row]')!)
    expect(document.querySelector('[data-notice-text]')?.textContent).toBe(LONG)
    await press('Decline')
    expect(at.acts().map((one) => one.params)).toEqual([{ do: 'decline', id: 7, rev: 2 }])
  })

  test('nothing sounds or pops up, and nothing is asked of the host but reading', async () => {
    const was = { Audio: globalThis.Audio, Notification: globalThis.Notification }
    const made: string[] = []
    Object.assign(globalThis, { Audio: class { constructor() { made.push('sound') } }, Notification: class { constructor() { made.push('popup') } } })
    try {
      const at = show(boardOf())
      await section()
      await at.changed({ board: board(), read: readOf({ items: [asks()] }) })
      expect(await screen.findByRole('region', { name: 'needs you' })).toBeTruthy()
      expect([made, at.acts()]).toEqual([[], []])
    } finally {
      Object.assign(globalThis, was)
    }
  })
})

journey('notices', () => {
  let at: ReturnType<typeof show>
  let post: () => HTMLButtonElement
  return {
    async 'I read a request to keep a notice'() {
      at = show(boardOf({ notices: [notice({ id: 4, rev: 3, wants: 'permanent' })] }))
      await row('notice 4')
      expect(at.acts()).toEqual([])
    },
    async 'I use Keep, Decline and End now'() {
      await press('Keep')
      await press('Decline')
      await press('End now')
    },
    'the host sees the displayed revision for both decisions and refreshes the board'() {
      expect(at.acts()).toEqual([
        { method: 'inbox.noticeAct', params: { do: 'keep', id: 4, rev: 3 } },
        { method: 'inbox.noticeAct', params: { do: 'decline', id: 4, rev: 3 } },
        { method: 'inbox.noticeAct', params: { do: 'end', id: 4 } },
      ])
      for (const { params } of at.acts()) expect(inboxNoticeActParams.safeParse(params).success).toBe(true)
      expect(at.boards().length).toBe(4)
    },
    async 'only one of two notices accepts replies'() {
      at = show(boardOf({ notices: [notice({ id: 4 }), notice({ id: 5, replies: false })] }))
      await row('notice 5')
      expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull()
      await row('notice 4')
    },
    async 'I draft a reply and reopen the notice'() {
      await press('Reply')
      fireEvent.change(screen.getByRole('textbox', { name: 'Reply to Claude Code' }), { target: { value: ' use the branch ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Less of notice 4' }))
      await row('notice 4')
    },
    'the unsent draft remains'() {
      expect((screen.getByRole('textbox', { name: 'Reply to Claude Code' }) as HTMLTextAreaElement).value).toBe(' use the branch ')
      expect(at.acts()).toEqual([])
    },
    async 'I send the reply'() {
      await press('Send')
    },
    'the author receives my words and the editor closes'() {
      expect(at.acts()).toEqual([{ method: 'inbox.noticeReply', params: { id: 4, body: 'use the branch' } }])
      expect(inboxNoticeReplyParams.safeParse(at.acts()[0]!.params).success).toBe(true)
      expect(document.querySelector('[data-notice-said]')?.textContent).toBe('Sent to Claude Code.')
      expect(screen.queryByRole('textbox')).toBeNull()
    },
    async 'I reply again'() {
      await press('Reply')
    },
    'the reply starts blank'() {
      expect((screen.getByRole('textbox', { name: 'Reply to Claude Code' }) as HTMLTextAreaElement).value).toBe('')
    },
    async 'I open a Claude notice'() {
      at = show(boardOf({ notices: [notice({ id: 4 })] }))
      await row('notice 4')
    },
    async 'I turn Claude notices off and the board updates'() {
      await press('Turn off notices from Claude Code')
      expect(at.acts()).toEqual([{ method: 'inbox.noticeUse', params: { module: 'kehikot.claude', use: false } }])
      await at.changed({ board: boardOf({ notices: [notice({ id: 4 })], off: [{ id: 'kehikot.claude', name: 'Claude Code' }] }) })
    },
    'the notice explains that sessions no longer hear it'() {
      expect(screen.queryByRole('button', { name: 'Turn off notices from Claude Code' })).toBeNull()
      expect(document.querySelector('[data-body]')?.textContent).toContain('no session is told this one')
    },
    async 'I turn Claude notices back on'() {
      await press('turn notices from Claude Code on again')
    },
    'the host receives the restore request'() {
      expect(at.acts().at(-1)).toEqual({ method: 'inbox.noticeUse', params: { module: 'kehikot.claude', use: true } })
      for (const { params } of at.acts()) expect(inboxNoticeUseParams.safeParse(params).success).toBe(true)
    },
    async 'I start an empty notice'() {
      at = show(boardOf())
      await section()
      await press('Write one')
      post = () => screen.getByRole('button', { name: 'Post' }) as HTMLButtonElement
      expect(post().disabled).toBe(true)
    },
    async 'I describe a freeze outside the project'() {
      const text = screen.getByRole('textbox', { name: 'What the notice says' })
      fireEvent.change(text, { target: { value: 'main is\nfrozen' } })
      await press('Say what it is about (optional)')
      fireEvent.change(screen.getByRole('textbox', { name: 'Files' }), { target: { value: '/etc' } })
    },
    'the file warning prevents posting'() {
      expect(post().disabled).toBe(true)
      expect(screen.getByRole('alert').textContent).toStartWith('Files: ')
    },
    'I choose project sources and keep the notice'() {
      fireEvent.change(screen.getByRole('textbox', { name: 'Files' }), { target: { value: 'src/**' } })
      fireEvent.change(screen.getByRole('combobox', { name: 'How long it stands' }), { target: { value: 'kept' } })
    },
    'the preview describes the files and duration without posting'() {
      const told = document.querySelector('[data-notice-preview]') as HTMLElement
      expect(told.querySelector('[data-notice-text]')?.textContent).toBe('main is frozen')
      expect(told.textContent).toContain('File: src/**')
      expect(told.textContent).toContain('Stands until you end it.')
      fireEvent.submit(document.querySelector('[data-notice-form]')!)
      expect(at.acts()).toEqual([])
    },
    async 'I press Post'() {
      await act(async () => void fireEvent.click(post()))
    },
    async 'the board gets one permanent notice and the next form starts empty'() {
      expect(at.acts()).toEqual([{ method: 'inbox.noticeWrite', params: { text: 'main is frozen', about: { paths: ['src/**'] }, permanent: true } }])
      expect(inboxNoticeWriteParams.safeParse(at.acts()[0]!.params).success).toBe(true)
      expect(document.querySelector('[data-notice-form]')).toBeNull()
      await press('Write one')
      expect((screen.getByRole('textbox', { name: 'What the notice says' }) as HTMLTextAreaElement).value).toBe('')
    },
  }
})
