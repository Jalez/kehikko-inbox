import { journey } from './journey.ts'
import { afterEach, describe, expect, mock, test } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { HostRefused } from 'kehikot-module-protocol/client'
import type { InboxReadResult } from 'kehikot-module-protocol'

import { Screen } from '../src/app.tsx'
import { ADOPT_SKILL_SAID, DEFAULT_FILTER } from '../src/inbox.ts'
import { inboxApi } from '../src/wire/inbox-api.ts'
import type { Host } from '../src/wire/use-kehikot.ts'
import { item, readOf } from './fixtures.ts'

/**
 * Items about a change no space names: the Inbox lists them, with ONE line saying to use the host's adopt
 * skill in an agent conversation, and offers no adopt press of its own. What was done to one — adopted or
 * not tracked, by an agent or the person — is said on its line with Undo, the person's.
 */

afterEach(cleanup)

function show(read: InboxReadResult, answers: Record<string, (params: Record<string, unknown>) => unknown>) {
  const asked: { method: string; params: Record<string, unknown> }[] = []
  const host: Host = {
    where: 'hosted',
    projectPath: '/work/kehikot',
    answers: null,
    drawsFooter: true,
    visible: true,
    request: async (method, params = {}) => {
      asked.push({ method, params })
      const answer = answers[method] ?? ({ 'inbox.read': () => read, 'inbox.log': () => ({ rows: [], more: false, total: 0 }) } as Record<string, (p: Record<string, unknown>) => unknown>)[method]
      if (!answer) throw new HostRefused({ reason: 'unknown-method', error: `no ${method}` })
      return answer(params)
    },
    header: () => {},
    footer: () => {},
    ready: mock(() => {}),
  }
  render(<Screen host={host} api={inboxApi(host.request)} filter={DEFAULT_FILTER} signal={null} box={{ height: 600 }} now={() => 120_000} />)
  return asked
}

const notice = item({ id: 'gitlab:g/app!4721', module: 'kehikko.trackers', by: 'Tracker', label: '!4721 · changes requested by mona', where: 'Not in any space · g', adoptable: true })
/** Open the row of the item labelled so: what it offers is in its body. */
const expand = async (label: string = notice.label) => fireEvent.click(await screen.findByRole('button', { name: `More of ${label}` }))
/** Every button on screen, by its name. */
const buttons = () => screen.queryAllByRole('button').map((one) => one.getAttribute('aria-label') || one.textContent || '')
const ADOPTING = /^\s*(adopt|choose a space|another space|add to|don.t track|add an agent|update)/i

describe('one item waiting', () => {
  test('is listed with the line that says to use the adopt skill; open, it offers no adopt press and asks the host nothing about adopting', async () => {
    const asked = show(readOf({ items: [notice] }), {})
    expect(await screen.findByText(notice.label)).toBeTruthy()
    const lines = document.querySelectorAll('[data-adopt-skill]')
    expect(lines).toHaveLength(1)
    expect(lines[0]!.textContent).toBe(ADOPT_SKILL_SAID)
    expect(ADOPT_SKILL_SAID).toContain('/kehikko-spaces')
    /* The line is text, never a press or a link. */
    expect(lines[0]!.querySelector('button, a')).toBeNull()
    await expand()
    await new Promise((r) => setTimeout(r, 30))
    expect(buttons().filter((name) => ADOPTING.test(name))).toEqual([])
    expect(asked.map((one) => one.method).filter((method) => /adopt|untrack/.test(method))).toEqual([])
  })
})

describe('several waiting', () => {
  test('“3 tracker items to adopt”: one row, one line under it, no Adopt… and no press per item', async () => {
    const three = [1, 3, 2].map((n) => item({ id: `gitlab:g/app!${n}`, module: 'kehikko.trackers', by: 'Tracker', label: `!${n} · review requested from you`, entered: n * 1000, adoptable: true }))
    const asked = show(readOf({ items: three }), {})
    expect(await screen.findByText('3 tracker items to adopt')).toBeTruthy()
    expect(document.querySelectorAll('[data-adopt-skill]')).toHaveLength(1)
    fireEvent.click(await screen.findByRole('button', { name: 'Show all 3 from Tracker' }))
    await screen.findByText('!3 · review requested from you')
    expect(document.querySelectorAll('[data-adopt-skill]')).toHaveLength(1)
    expect(buttons().filter((name) => ADOPTING.test(name))).toEqual([])
    expect(asked.map((one) => one.method).filter((method) => /adopt/.test(method))).toEqual([])
  })
})


journey('tracker', () => {
  let asked: ReturnType<typeof show>
  return {
    async 'I open a newly placed tracker item'() {
      const adopted = item({ id: 'x', module: 'kehikko.trackers', by: 'Tracker', after: { said: 'Added to Auth · its Claude Code conversation came along', undo: true } })
      asked = show(readOf({ items: [adopted] }), { 'inbox.undo': () => ({ outcome: 'done', changed: 1, why: '' }) })
      await expand(adopted.label)
    },
    async 'I see its destination instead of adoption instructions'() {
      expect(await screen.findByText('Added to Auth · its Claude Code conversation came along')).toBeTruthy()
      expect(document.querySelectorAll('[data-adopt-skill]')).toHaveLength(0)
    },
    'I undo the placement'() {
      fireEvent.click(document.querySelector('[data-undo]')!)
    },
    async 'the host receives one request for that tracker item'() {
      await waitFor(() => expect(asked.filter((one) => one.method === 'inbox.undo').map((one) => one.params)).toEqual([{ module: 'kehikko.trackers', id: 'x' }]))
    },
  }
})
