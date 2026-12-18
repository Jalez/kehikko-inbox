import { footerItemsSchema, type FooterItem } from 'kehikot-module-protocol'

import { OLD_HOST, nothingNext, tallySaid, type Tally, type Where } from './inbox.ts'

/**
 * The Inbox's footer (`kehikot.footer`), in a host that draws one: what is going on now — the
 * count — and Next beside it, which acts on that count. A container folded to its header and
 * footer still says how many things need the person and still goes to the next one.
 */
export interface FooterState {
  /** The counts, or null before the first read. */
  tally: Tally | null
  /** Where Next goes (`goingOf`), in words; null when there is nothing to go to. */
  next: string | null
  /** What went wrong reading the Inbox, or null. */
  trouble: string | null
  /** How far the list reaches: what "nothing needs you" is said about. All projects by default. */
  where?: Where
  tooOld?: boolean
  canWrite?: boolean
}

/** Next says that it goes; its tooltip, where. */
export const NEXT_WORDS = 'Go to next'
export const nextTitle = (next: string | null): string =>
  `${next === null ? 'Goes to the next thing that needs you.' : `${next}: the next thing in the list that needs you.`} Alt+Shift+N goes to the next from anywhere.`

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text)

export function footerItems({ tally, next, trouble, where = 'everywhere', tooOld = false, canWrite = false }: FooterState): FooterItem[] {
  if (tooOld) return footerItemsSchema.parse([{ kind: 'text', id: 'count', text: 'Your Inbox is in Kehikot’s bar', tooltip: OLD_HOST }])
  const items: unknown[] = []
  if (trouble) items.push({ kind: 'text', id: 'trouble', text: cut(trouble, 120), level: 'critical', tooltip: cut(trouble, 400) })
  if (!tally) {
    if (!trouble) items.push({ kind: 'text', id: 'count', text: 'Reading your Inbox…' })
    return footerItemsSchema.parse(items)
  }
  const said = tallySaid(tally)
  items.push({ kind: 'text', id: 'count', text: cut(said, 120), level: tally.needs ? 'warn' : 'normal', tooltip: cut(`${said}.`, 400) })
  if (canWrite) items.push({ kind: 'run', id: 'write', label: 'Write to…', align: 'end', tooltip: 'Send a separate message to a session in this project.' })
  items.push({
    kind: 'run',
    id: 'next',
    label: NEXT_WORDS,
    actsOn: 'count',
    align: 'end',
    disabled: next !== null ? null : cut(nothingNext(where, tally.elsewhere), 120),
    tooltip: cut(nextTitle(next), 240),
  })
  return footerItemsSchema.parse(items)
}
