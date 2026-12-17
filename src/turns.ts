import type { InboxLogRow, RecordKind } from 'kehikot-module-protocol'

/**
 * "Now" by whose turn it is, and what happened today: pure.
 *
 * Every row of now is an item of the Inbox's own record, and nothing else is: a row can be seen, dismissed and gone
 * to because the record holds it, and an agent reads the same with `read_inbox`. This page once drew a plan's steps
 * here too, from its own reading of whose turn each was (`steps.status`): a decision that waited had no Dismiss and
 * no Go to it. What a plan needs of the person is the host's item now. Every string is a module's or the host's TEXT,
 * never markup.
 */

/** The groups of "now", in the order drawn: what needs the person, always drawn, and what an agent is on, only with something in it. */
export type Turn = 'needs' | 'agent'
export const TURN_GROUPS: readonly Turn[] = ['needs', 'agent']
export const TURN_WORDS: Record<Turn, string> = { needs: 'Needs you', agent: 'With an agent' }

/** What an empty Needs you says: that nothing does is the news. */
export const NOTHING_NEEDS_YOU = 'Nothing needs you.'

/** One step as Today names it: its epic, its id and title. */
export interface StepNamed {
  module: string
  epic: string
  /** The epic's title, else its slug. */
  epicTitle: string
  id: string
  /** The step's title, else its id. */
  title: string
}

/** One step's identity on this page. */
export const stepKey = (step: Pick<StepNamed, 'module' | 'epic' | 'id'>): string => `step\u0001${step.module}\u0001${step.epic}\u0001${step.id}`

/* ---- Today ---- */

/** The folded section's heading, and what it says when nothing happened yet. */
export const TODAY_WORDS = 'Today'
export const NOTHING_TODAY = 'Nothing yet today.'
export const TODAY_TITLE = 'What closed, merged and was said today'

/** The record's rows Today shows: what was said, what closed or started, what was linked (a merge, an issue). */
export const TODAY_KINDS: ReadonlySet<RecordKind> = new Set(['said', 'state', 'link'])

/** The start of the day `now` is in, on this computer's clock. */
export function startOfDay(now: number): number {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

/** One line of Today: what happened, who, where and when. */
export interface TodayRow {
  key: string
  at: number
  by: string
  icon?: string
  /** What became of it, in words: the row's kind or the log's `what`. */
  what: string
  label: string
  /** Where: the step and its epic, or the log row's place in words. */
  where: string
  place?: InboxLogRow['place']
}

/** A record row as the host answers it, and the step it is of. */
export interface StepRecordRow {
  step: StepNamed
  row: { id: string; at: string; by: { module: string; person?: true }; kind: RecordKind; text: string }
}

const KIND_WORDS: Record<RecordKind, string> = { said: 'said', did: 'did', changed: 'changed', note: 'note', link: 'linked', state: 'changed state' }

/**
 * Today, newest first: the step records' rows of today that say something closed, merged or was said, and
 * the Inbox's own entries that closed today. `nameOf` names a module by its id (the record carries ids, the
 * Inbox's log names). Pure.
 */
export function todayOf(records: readonly StepRecordRow[], log: readonly InboxLogRow[], now: number, nameOf: (module: string) => string): TodayRow[] {
  const from = startOfDay(now)
  const rows: TodayRow[] = []
  for (const { step, row } of records) {
    const at = Date.parse(row.at)
    if (!Number.isFinite(at) || at < from || !TODAY_KINDS.has(row.kind)) continue
    rows.push({
      key: `record\u0001${stepKey(step)}\u0001${row.id}`,
      at,
      by: row.by.person ? 'You' : nameOf(row.by.module),
      what: KIND_WORDS[row.kind],
      label: row.text,
      where: `${step.epicTitle} › ${step.title}`,
    })
  }
  for (const one of log) {
    if (one.at < from) continue
    rows.push({ key: `log\u0001${one.key}`, at: one.at, by: one.by, ...(one.icon ? { icon: one.icon } : {}), what: one.what, label: one.label, where: one.where, ...(one.place ? { place: one.place } : {}) })
  }
  return rows.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key))
}

/** A module's name from its id when nothing else names it: its last word, as a name. */
export const nameFromId = (module: string): string => {
  const last = module.split('.').pop() ?? module
  return last ? `${last[0]!.toUpperCase()}${last.slice(1)}` : module
}
