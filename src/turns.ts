import { decisionAgent, type InboxItem, type InboxLogRow, type RecordKind, type StepDecision, type StepRun, type StepTurn } from 'kehikot-module-protocol'

import type { Shown } from './inbox.ts'

/**
 * "Now" by whose turn it is, and what happened today: pure. Whose turn a step is the HOST's reading
 * (`steps.status`, protocol 2.119.0, worked out by `turnOf` on every ask); this page keeps nothing of it,
 * only what it last read, and reads again when the host says it moved. The activity items modules report
 * (the Inbox's own record) go in the same groups by their state. Every string is a module's or the host's
 * TEXT, never markup.
 */

/**
 * The groups of "now", in the order drawn: what needs the person, and what an agent is on. `needs` is always
 * drawn; `agent` only with something in it. There is no group for a step nobody is moving: the Inbox is what
 * needs the person, what is being done and what has been said, and such a step is none of those.
 */
export type Turn = 'needs' | 'agent'
export const TURN_GROUPS: readonly Turn[] = ['needs', 'agent']
export const TURN_WORDS: Record<Turn, string> = { needs: 'Needs you', agent: 'With an agent' }
/** Each group's mark, named in words: never colour alone. Who has it is the row's own (`stepState`). */
export const TURN_MARK_WORDS: Record<Turn, string> = { needs: 'your turn', agent: 'with an agent' }

/** What an empty Needs you says: that nothing does is the news. */
export const NOTHING_NEEDS_YOU = 'Nothing needs you.'

/**
 * Which group a step's turn goes in, or null for one that is not moving. `done` and `aside` are left out of
 * now, and so are `idle` (nobody is on it, nothing holds it: not started) and `blocked` (a gate is open, or a
 * step it comes after is not done). A blocked step waits on nobody in particular and asks nothing of the
 * person: what it waits for is drawn by its own turn when someone is on it or it needs the person, and the
 * steps under it are not drawn again. One rule for every project, however many people work in it.
 */
export const TURN_OF: Record<StepTurn, Turn | null> = { you: 'needs', agent: 'agent', blocked: null, done: null, aside: null, idle: null }

/** One step as this page read it: its epic, its id and title, and the host's reading of whose turn it is. */
export interface StepNow {
  module: string
  epic: string
  /** The epic's title, else its slug. */
  epicTitle: string
  id: string
  /** The step's title, else its id. */
  title: string
  turn: StepTurn
  why: string
  runs: readonly Pick<StepRun, 'agent' | 'session' | 'state' | 'at'>[]
  /** The open decision its turn is (protocol 2.140.0), the same gate on every step it holds. */
  decision?: StepDecision
}

/** One step's identity on this page. */
export const stepKey = (step: Pick<StepNow, 'module' | 'epic' | 'id'>): string => `step\u0001${step.module}\u0001${step.epic}\u0001${step.id}`

/** The live conversations of a step: what counts for its turn. */
const LIVE: ReadonlySet<StepRun['state']> = new Set(['starting', 'working', 'waits', 'finished', 'failed'])

/**
 * Whether an item of the record already IS one of the step's conversations: the same agent module, and the
 * item's id (or its thread of questions) the conversation's own id. Then the item is drawn and the step is
 * not, so one conversation is one row. By the protocol's fields alone, the same for every agent module.
 */
export const itemIsRun = (item: Pick<InboxItem, 'module' | 'id'> & { asks?: InboxItem['asks'] }, run: StepNow['runs'][number]): boolean =>
  run.session !== null && item.module === run.agent.module && (item.id === run.session || item.asks?.thread === run.session)

export interface TurnGroups {
  needs: Shown[]
  agent: Shown[]
  /** The steps of each group, after its items. */
  steps: Record<Turn, StepNow[]>
}

/**
 * "Now" by whose turn: what needs the person and what is working, as the list arranged them, then the
 * steps by their turn — less those whose conversation is an item already. Finished and set-aside work is
 * not here: finished items are the folded line below, and a done or set-aside step is in no group. One
 * decision is one row: the first step it decides stands for every step it holds (the gate's id, per plan).
 */
export function turnGroups(needs: readonly Shown[], working: readonly Shown[], steps: readonly StepNow[], show: 'all' | 'needs'): TurnGroups {
  const items = [...needs, ...working].map((one) => one.item)
  const out: Record<Turn, StepNow[]> = { needs: [], agent: [] }
  const decided = new Set<string>()
  for (const step of steps) {
    const group = TURN_OF[step.turn]
    if (!group || (show === 'needs' && group !== 'needs')) continue
    if (step.runs.some((run) => LIVE.has(run.state) && items.some((item) => itemIsRun(item, run)))) continue
    if (step.decision) {
      const gate = `${step.module}\u0001${step.epic}\u0001${step.decision.gate}`
      if (decided.has(gate)) continue
      decided.add(gate)
    }
    out[group].push(step)
  }
  return { needs: [...needs], agent: show === 'needs' ? [] : [...working], steps: out }
}

/** Who a step's row is by: the agent of the conversation that decides its turn, else its epic. */
export function stepBy(step: StepNow): string {
  const run = step.runs.find((one) => LIVE.has(one.state))
  return run?.agent.name.trim() || step.epicTitle
}

/**
 * Whose turn a step's row says it is, naming who: "waiting for you", or "<agent> is on it" by the agent
 * module's name as the host read it (`runs[].agent.name`), never a name of this page's. Never "someone".
 * The agent is the one the host's rule made it that agent's turn for: working, else starting.
 */
export function stepState(step: StepNow, turn: Turn): string {
  /* A decision decided it (protocol 2.140.0): the person's, or the agent its owner names (the protocol's `decisionAgent`). */
  if (step.decision) return turn === 'needs' ? 'decision waiting for you' : `decision for ${decisionAgent(step.decision.owner, step.runs) ?? step.decision.owner ?? 'an agent'}`
  if (turn === 'needs') return 'waiting for you'
  const busy = step.runs.find((one) => one.state === 'working') ?? step.runs.find((one) => one.state === 'starting')
  return `${busy?.agent.name.trim() || 'A conversation'} is on it`
}

/** When a step's row is from: its newest conversation's start, or null when it has none. */
export function stepAt(step: StepNow): number | null {
  const times = step.runs.map((run) => Date.parse(run.at)).filter((at) => Number.isFinite(at))
  return times.length ? Math.max(...times) : null
}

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
  step: Pick<StepNow, 'module' | 'epic' | 'id' | 'title' | 'epicTitle'>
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
