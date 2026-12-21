import { INBOX_GO_LABEL, INBOX_GO_TO_LABEL, ROOT_SPACE_NAME, inSubtree, type InboxItem, type SpaceLike, type InboxKey, type InboxNextKey, type InboxReadResult, type InboxScope } from 'kehikot-module-protocol'

/**
 * The Inbox's rules, pure: which item goes in which section and in what order, what a row says,
 * what the footer counts, and what a small container shows. The page draws these; the tests read
 * them. Every string an item carries is the host's or a module's TEXT, never markup.
 */

/** Which items the header's filter shows: everything, or only what needs the person. */
export type Show = 'all' | 'needs'
export const SHOWS: readonly Show[] = ['all', 'needs']

/**
 * Where they are from: every project on this computer (the default), this project, or this space and every
 * space under it. It is the CONTAINER'S SCOPE (`whereOf`), the one rule every module goes by: This computer,
 * Project, Space. The Inbox has no switch of its own for it.
 */
export type Where = 'everywhere' | 'project' | 'here'
export const WHERES: readonly Where[] = ['everywhere', 'project', 'here']
export const WHERE_WORDS: Record<Where, string> = { everywhere: 'All projects', project: 'This project', here: 'This space' }

/**
 * What a container's scope (`context.scope`) shows: This computer is every project, Project is this one, Space
 * (and Sub-space) the open space and its subtree. On "All spaces" a Space container is told `project`: Root,
 * which is the whole project.
 */
export function whereOf(scope: string | null | undefined): Where {
  if (scope === 'project') return 'project'
  if (scope === 'epic' || scope === 'part') return 'here'
  return 'everywhere'
}

/** Whether an item is in the space's subtree (`inSubtree`, the protocol's one rule): what names no space is the project's, not the space's. */
export function inSpace(item: Pick<InboxItem, 'place'>, space: SpaceLike | null | undefined): boolean {
  const ids = item.place?.space?.map((step) => step.id) ?? []
  return ids.length > 0 && inSubtree(space, ids)
}

/**
 * The scope the host's Earlier and bulk acts take. The protocol's `everywhere` is everywhere in ONE
 * project, so All projects asks for this project: no bulk act ever reaches another one.
 */
export const scopeOf = (where: Where): InboxScope => (where === 'here' ? 'here' : 'everywhere')

export interface Filter {
  show: Show
  where: Where
}

export const DEFAULT_FILTER: Filter = { show: 'all', where: 'everywhere' }

/** An item and, for one of another project's, that project (the host's number for it and its name). */
export interface Shown {
  item: InboxItem
  project?: { id: number; name: string }
}

/** The state of an item in words, used wherever its dot is drawn: never colour alone. */
export const STATE_WORDS: Record<InboxItem['state'], string> = {
  attention: 'needs you',
  working: 'working',
  done: 'finished',
}

/** What a row says after its by-line: the declared event's words, else the state's. */
/** What an offer to take the person somewhere says in place of its state (an item with `go`). */
export const OFFER_SAID = 'offers to show you'

export const stateSaid = (item: Pick<InboxItem, 'state' | 'says'> & { go?: InboxItem['go'] }): string =>
  item.go ? OFFER_SAID : item.says || STATE_WORDS[item.state]

/** The words on an item's go button: the host's `label`, else "Take me there". Text only. */
export const goWords = (item: Pick<InboxItem, 'go'>): string | null => (item.go ? item.go.label || INBOX_GO_LABEL : null)

/* ---- questions: host actions and conversation replies ---- */

/**
 * The host's own questions: the list, exactly, and the item's
 * id — the host's `HOST_QUESTIONS` answered by `answer`, `adopt` and `keep`, kept level with it. A retired module's
 * Uninstall / Not now, a tracker item's adoption (its own bar), a proposed notice's Keep / Decline (its own
 * controls), an agent's proposal to clear items (Clear them / Keep them), a quiet worktree and the tidy offer, a
 * space an agent finished (Reopen), the move into the tree of spaces (Move it / Try again), and an agent's ask to
 * restart a module. A list missing here shows its question as text with no buttons, and nobody can answer it
 * (kehikko#743). This table is also what a page on an older host goes by, where a module's item may carry `question`.
 */
const HOST_ANSWERS: Readonly<Record<string, RegExp>> = {
  'kehikko.modules': /^retired-installed$/,
  'kehikko.trackers': /./,
  'kehikko.decisions': /^decision:[^:]+:[^:]*:.+$/,
  'kehikko.notices': /^notice:[1-9]\d{0,14}:[1-9]\d{0,14}$/,
  'kehikko.clearing': /^proposal:[1-9]\d{0,14}$/,
  'kehikko.worktrees': /^(?:quiet:\d+|tidy:offer)$/,
  'kehikko.spaces': /^finished:[1-9]\d{0,14}$/,
  'kehikko.tree': /^move-to-tree$/,
  'kehikko.restarts': /^(?:ask|failed):[1-9]\d{0,14}$/,
}

/** Whether the item's `question` is one of the host's own, answered here. Never by words, choices or prefix. */
export const answerable = (item: Pick<InboxItem, 'module' | 'id' | 'question'>): boolean =>
  item.question !== undefined && Object.hasOwn(HOST_ANSWERS, item.module) && HOST_ANSWERS[item.module]!.test(item.id)

/** Only a host request can offer a direct destination. Its URL stays with the host. */
export function directAction(item: InboxKey & Partial<InboxItem> & { action?: string }): string | undefined {
  if (item.state !== 'attention' || item.go || item.asks) return
  if (item.module === 'kehikko.trackers' && item.action === 'review') return 'Open review'
  if (item.module === 'kehikko.decisions' && HOST_ANSWERS[item.module]!.test(item.id) && item.action === 'external') return 'Open task'
}

export const actHere = (item: InboxKey & Partial<InboxItem>) =>
  Boolean(directAction(item) || (item.module === 'kehikko.decisions' && answerable(item)))

const separate = (item: InboxItem) => item.go || actHere(item)

/** The text and grouping of a module's question. */
export interface Asks {
  text: string
  count: number
  answered?: string
  thread?: string
}

/**
 * A module's question, as text (`asks`), or null. A host before 2.120.0 sends `question` on a module's
 * item too: that legacy field never enables a module reply.
 */
export function asksOf(item: Pick<InboxItem, 'module' | 'id' | 'question'> & { asks?: InboxItem['asks'] }): Asks | null {
  if (item.asks) return item.asks
  if (!item.question || answerable(item)) return null
  return { text: item.question.text, count: 1, ...(item.question.answered !== null ? { answered: item.question.answered } : {}) }
}

/**
 * Whether an item waits on the person: `attention`, and not a question already answered — by them, a space's
 * conversation or a message (`asks.answered`), or the host's own one answered here (`question.answered`). An answered
 * one waits on its conversation now: drawn with what is going on, never in Needs you, as the host counts it.
 */
export const waitsOnPerson = (item: Pick<InboxItem, 'module' | 'id' | 'state' | 'question'> & { asks?: InboxItem['asks'] }): boolean =>
  item.state === 'attention' && asksOf(item)?.answered === undefined && !(item.question && answerable(item) && item.question.answered !== null)

/** How many questions a conversation's row holds, in words. */
export const questionsSaid = (count: number): string => (count === 1 ? '1 question' : `${count} questions`)

/** The tooltip of Go to it: where it goes, and that the answer is given there. */
export const goToTitle = (where: string): string =>
  `Goes to the conversation${where ? ` — ${where}` : ''}, at the question where its program allows. Answer it there; Go back on the kehikko returns you.`

const PRIORITY_RANK: Record<InboxItem['priority'], number> = { urgent: 0, normal: 1, low: 2 }

/**
 * Urgent first, then what its module stands by now, then the longest waiting: 0 for two that press
 * alike. A quiet item comes after the live ones of its own priority only, as the host orders it.
 */
const pressing = (a: InboxItem, b: InboxItem): number =>
  PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || Number(a.quiet ?? false) - Number(b.quiet ?? false) || a.entered - b.entered

const byKey = (a: InboxItem, b: InboxItem): number => a.module.localeCompare(b.module) || a.id.localeCompare(b.id)

/** The most pressing first, and by key where two press alike. */
export const byPressing = (a: InboxItem, b: InboxItem): number => pressing(a, b) || byKey(a, b)

/** The newest first. */
export const newestFirst = (a: InboxItem, b: InboxItem): number => b.entered - a.entered || byKey(a, b)

/** Whether the person may put it away: anything but what is going on, and that too when its module is not running, as nothing else may end it. */
export const isDismissable = (item: Pick<InboxItem, 'state' | 'quiet'>): boolean => item.state !== 'working' || item.quiet === true

/** One item's identity on this page: its module and id, and its project when it is another's. */
export const keyOf = (item: Pick<InboxItem, 'module' | 'id'>, project?: number): string =>
  `${project ?? ''}\u0001${item.module}\u0001${item.id}`

export interface Sections {
  needs: Shown[]
  working: Shown[]
  /** Finished and not yet seen. */
  finished: Shown[]
  /** Finished things the person has been to: no longer news, shown at the top of Earlier. */
  seen: Shown[]
}

/** This project first, the others after it in the order given (a stable sort keeps the rest). */
const mineFirst = (a: Shown, b: Shown): number => Number(Boolean(a.project)) - Number(Boolean(b.project))

/** Projects one after the other, this one first; inside a project by `order`. */
const perProject = (shown: readonly Shown[], order: (a: InboxItem, b: InboxItem) => number): Shown[] => {
  const at = new Map<number | undefined, number>()
  for (const one of [...shown].sort(mineFirst)) if (!at.has(one.project?.id)) at.set(one.project?.id, at.size)
  return [...shown].sort((a, b) => at.get(a.project?.id)! - at.get(b.project?.id)! || order(a.item, b.item))
}

/**
 * The sections of items of any projects. **Needs you** is ONE list across them, by how pressing each
 * is, and this project's first where two press alike: the order the host's Next goes in. Working and
 * Finished go project by project, this one first.
 */
export function sectionsOf(shown: readonly Shown[]): Sections {
  const of = (state: InboxItem['state'], seen?: boolean) => shown.filter(({ item }) => item.state === state && (seen === undefined || item.seen === seen))
  return {
    needs: shown.filter(({ item }) => waitsOnPerson(item)).sort((a, b) => pressing(a.item, b.item) || mineFirst(a, b) || byKey(a.item, b.item) || (a.project?.id ?? 0) - (b.project?.id ?? 0)),
    /* What an agent is on, and a question already answered: it waits on its conversation now. */
    working: perProject(shown.filter(({ item }) => item.state === 'working' || (item.state === 'attention' && !waitsOnPerson(item))), byPressing),
    finished: perProject(of('done', false), newestFirst),
    seen: perProject(of('done', true), newestFirst),
  }
}

/** The heading of the group of items about the whole project, when the Inbox shows this kehikko. */
export const PROJECT_GROUP = 'This project'

/** How long a finished thing nobody went to stays among what is going on, as the host keeps it: a day. */
export const FINISHED_KEPT_MS = 24 * 60 * 60_000

/**
 * A finished thing nobody went to, which finished `FINISHED_KEPT_MS` or more before `now`: Earlier's, as
 * if seen. Derived on read and nothing stored; a current host leaves it out of what it reads already,
 * this holds the same for one before it. An offer is not one: taking it closes it.
 */
export const finishedLongAgo = (item: Pick<InboxItem, 'state' | 'seen' | 'go' | 'entered'>, now: number): boolean =>
  item.state === 'done' && !item.seen && !item.go && now - item.entered >= FINISHED_KEPT_MS

export interface Arranged extends Sections {
  /** What is about the whole project, in its own group: no scope has one now (a Space shows only its subtree). */
  project: Shown[]
  /** How many things need the person in the projects the list leaves out: none under All projects. */
  elsewhere: number
}

/**
 * The Inbox as the filter shows it.
 *
 * - **All projects** (`where: 'everywhere'`): this project's items and the other projects' in the
 *   same sections, each of another project's with that project.
 * - **This project**: only this project's. **This space** (`here`): only those in the container's space or
 *   any space under it (`inSpace`). Both leave the other projects out, and count what needs the person
 *   there (`elsewhere`).
 * - **Needs you only** (`show: 'needs'`): only what needs the person; nothing working, finished or seen.
 *
 * Finished is one list in every scope, the project's own among them: the page folds it into one line
 * under what needs the person. Given `now`, what finished a day ago and nobody went to is among the seen
 * (`finishedLongAgo`).
 */
export function arrange(read: Pick<InboxReadResult, 'items' | 'elsewhere'>, filter: Filter, now?: number, space?: SpaceLike | null): Arranged {
  const wanted = ({ item }: Shown) => filter.show === 'all' || waitsOnPerson(item)
  const aged = (item: InboxItem): InboxItem => (now !== undefined && finishedLongAgo(item, now) ? { ...item, seen: true } : item)
  const mine: Shown[] = read.items.map((item) => ({ item: aged(item) }))
  /* Another project's seen items are not listed: they would stand in an Earlier that is this project's. */
  const theirs: Shown[] = read.elsewhere.flatMap(({ project, items }) =>
    items
      .map(aged)
      .filter((one) => !(one.state === 'done' && one.seen))
      .map((item) => ({ item, project: { id: project.id, name: project.name } })),
  )
  if (filter.where === 'everywhere') return { ...sectionsOf([...mine, ...theirs].filter(wanted)), project: [], elsewhere: 0 }
  const elsewhere = theirs.filter(({ item }) => waitsOnPerson(item)).length
  const items = mine.filter(wanted)
  if (filter.where === 'project') return { ...sectionsOf(items), project: [], elsewhere }
  /* Space: the open space and every space under it, at any depth — and nothing else, not the project's own. */
  return { ...sectionsOf(items.filter(({ item }) => inSpace(item, space))), project: [], elsewhere }
}

/** Whether any of these is another project's. */
export const reachesOthers = (shown: readonly Shown[]): boolean => shown.some((one) => one.project !== undefined)

/* ---- rows of one module, folded ---- */

/** How many rows of one module in one section are drawn before they fold into one. */
export const FOLD_FROM = 3

export interface Folded {
  head: Shown
  members: Shown[]
  key: string
  /** One conversation's questions (`asks.thread`): ONE row, every question inside it, one Go to it. */
  thread?: true
  /**
   * The host's own items waiting to be adopted (`adoptable`), of one module in one project: ONE row, newest
   * first, every item inside it, with one line saying to adopt them with the host's adopt skill
   * (`ADOPT_SKILL_SAID`); no press. New ones join it; one that is adopted leaves the host's list, so the row.
   */
  adopt?: true
}

/** A row of items waiting to be adopted, in words: "5 tracker items to adopt". */
export const adoptGroupSaid = (count: number, by: string): string => `${count} ${by.toLowerCase()} ${count === 1 ? 'item' : 'items'} to adopt`

/** The row items waiting to be adopted stand in, within their module and project; null for any other. */
const adoptOf = ({ item, project }: Shown): string | null => (item.adoptable && !separate(item) ? `${project?.id ?? ''}\u0001${item.module}` : null)

/** What several rows say alike: the same of one module with the same second line, asking nothing of their own. Null for one that stands alone. */
const alikeOf = ({ item }: Shown): string | null => (item.detail && !item.question && !item.asks && !item.says && !item.go ? `${item.state}\u0001${item.detail}` : null)

/** Whether an item needs the person and says why, or asks: it folds with those that say alike, never by its module alone. */
const standsAlone = ({ item }: Shown): boolean => item.state === 'attention' && Boolean(item.detail || item.question || item.asks)

/** The one conversation a question is of, by the host's key, within its module and project; null for none. */
const threadOf = ({ item, project }: Shown): string | null => (item.asks?.thread ? `${project?.id ?? ''}\u0001${item.module}\u0001${item.asks.thread}` : null)

/**
 * One module's repeats in a section folded into one row, in the order of their first member: a
 * module with `FOLD_FROM` rows or more there is drawn as one row that opens to them, and so are two
 * that say alike (`alikeOf`). Never across projects: a folded row is one project's, so dismissing it is too.
 * What needs the person for a reason of its own (`standsAlone`) is not among the module's: a permission
 * prompt is not to be looked for behind "Show all 3 from Claude".
 */
export function fold(list: readonly Shown[]): Folded[] {
  const moduleOf = ({ item, project }: Shown) => `${project?.id ?? ''}\u0001${item.module}`
  const tally = (key: (one: Shown) => string | null) => {
    const count = new Map<string, number>()
    for (const one of list) {
      const at = key(one)
      /* An offer to take the person somewhere is its own row, never folded: its button is the point. So is a conversation's question. */
      /* Nor an item waiting to be adopted: those are a row of their own (`adoptOf`). */
      if (at !== null && !separate(one.item) && threadOf(one) === null && adoptOf(one) === null) count.set(at, (count.get(at) ?? 0) + 1)
    }
    return count
  }
  const count = tally((one) => (standsAlone(one) ? null : moduleOf(one)))
  const sayingAlike = (one: Shown) => (alikeOf(one) === null ? null : `${moduleOf(one)}\u0001${alikeOf(one)}`)
  const alike = tally(sayingAlike)
  const groupOf = (one: Shown): string | null => {
    if (!standsAlone(one) && (count.get(moduleOf(one)) ?? 0) >= FOLD_FROM) return moduleOf(one)
    const same = sayingAlike(one)
    return same !== null && (alike.get(same) ?? 0) > 1 ? same : null
  }
  const rows: Folded[] = []
  const at = new Map<string, Folded>()
  const adopting = new Map<string, number>()
  for (const one of list) {
    const adopt = adoptOf(one)
    if (adopt !== null) adopting.set(adopt, (adopting.get(adopt) ?? 0) + 1)
  }
  for (const one of list) {
    /* Items waiting to be adopted are one row wherever they stand, from two: the newest first, and its head. */
    const adopt = adoptOf(one)
    if (adopt !== null && (adopting.get(adopt) ?? 0) > 1) {
      const there = at.get(`adopt:${adopt}`)
      if (there) {
        there.members.push(one)
        there.members.sort((a, b) => b.item.entered - a.item.entered)
        there.head = there.members[0]!
        continue
      }
      const row: Folded = { head: one, members: [one], key: `adopt:${adopt}`, adopt: true }
      at.set(`adopt:${adopt}`, row)
      rows.push(row)
      continue
    }
    /* A conversation's questions are one row wherever they stand, however many: the newest is its head. */
    const thread = threadOf(one)
    if (thread !== null) {
      const there = at.get(`thread:${thread}`)
      if (there) {
        there.members.push(one)
        if (one.item.entered > there.head.item.entered) there.head = one
        continue
      }
      const row: Folded = { head: one, members: [one], key: `thread:${thread}`, thread: true }
      at.set(`thread:${thread}`, row)
      rows.push(row)
      continue
    }
    const group = groupOf(one)
    if (separate(one.item) || group === null) {
      rows.push({ head: one, members: [one], key: keyOf(one.item, one.project?.id) })
      continue
    }
    const there = at.get(group)
    if (there) {
      there.members.push(one)
      continue
    }
    const row: Folded = { head: one, members: [one], key: `fold:${group}\u0001${one.item.state}` }
    at.set(group, row)
    rows.push(row)
  }
  return rows
}

/** A folded row's message: what each of them is, each once, in their order. */
export const foldSaid = (members: readonly Shown[]): string => [...new Set(members.map(({ item }) => messageSaid(item)))].join(', ')

/**
 * What a section's one "Dismiss all" reaches: every item of the section the person may put away, whichever
 * module says it, by project (one ask each). The same for every section of the panel.
 */
export function sectionDismissable(shown: readonly Shown[]): { project?: number; items: InboxItem[] }[] {
  const by = new Map<number | undefined, InboxItem[]>()
  for (const one of shown) {
    if (!isDismissable(one.item)) continue
    const list = by.get(one.project?.id) ?? []
    list.push(one.item)
    by.set(one.project?.id, list)
  }
  return [...by].map(([project, items]) => (project === undefined ? { items } : { project, items }))
}

/** The words of a section's Dismiss all: its tooltip and its name. */
export const dismissSectionWords = (count: number, section: string): string => `Dismiss all ${count} in ${section}`
export const dismissedWords = (items: readonly Pick<InboxItem, 'label' | 'by'>[]): string => {
  if (items.length === 1) return `Dismissed: ${items[0]!.label}`
  const by = new Set(items.map((one) => one.by))
  return by.size === 1 ? `Dismissed ${items.length} from ${items[0]!.by}` : `Dismissed ${items.length}`
}

/* ---- words ---- */

const MINUTE = 60_000
const HOUR = 60 * MINUTE

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n: number) => String(n).padStart(2, '0')

/** The day of a time, empty for today: "Tue" in the last week, "24 Nov" before that. */
function dayOf(now: number, at: number): string {
  const then = new Date(at)
  const today = new Date(now)
  if (then.toDateString() === today.toDateString()) return ''
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6).getTime()
  if (at >= midnight) return WEEKDAYS[then.getDay()]!
  const day = `${then.getDate()} ${MONTHS[then.getMonth()]}`
  return then.getFullYear() === today.getFullYear() ? day : `${day} ${then.getFullYear()}`
}

const clockOf = (then: Date): string => `${two(then.getHours())}:${two(then.getMinutes())}`

/** A row's time, short: "now", "3 min", "14:05" today, "Tue" in the last week, "24 Nov" before that. */
export function shortTime(now: number, at: number): string {
  const ms = Math.max(0, now - at)
  if (ms < MINUTE) return 'now'
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`
  if (exactTime(at) === '') return ''
  return dayOf(now, at) || clockOf(new Date(at))
}

/* ---- how fresh an item is (protocol 2.113.0) ---- */

/** What a quiet row says where it has no room for all of it. */
export const QUIET_SHORT = 'not running'

/** When an item's module last said it: "last heard 14:05", with its day when that is not today; null where the host does not say. */
export function heardWords(item: Pick<InboxItem, 'heard'>, now: number): string | null {
  if (item.heard === undefined || exactTime(item.heard) === '') return null
  return `last heard ${[dayOf(now, item.heard), clockOf(new Date(item.heard))].filter(Boolean).join(' ')}`
}

/**
 * What a quiet item says of itself, null for any other: its module is not running, so the item may be
 * out of date. Never that its work ended: that is only the module's, or the person's, to say.
 */
export function quietWords(item: Pick<InboxItem, 'heard' | 'quiet'>, now: number): string | null {
  if (!item.quiet) return null
  const heard = heardWords(item, now)
  return heard ? `${heard}, ${QUIET_SHORT}` : `${QUIET_SHORT}, may be out of date`
}

/** The exact time, for a row's hover and its open body: "Tue 24 Nov 2026, 14:05"; empty for a number that is no date. */
export function exactTime(at: number): string {
  const then = new Date(at)
  if (Number.isNaN(then.getTime())) return ''
  return `${WEEKDAYS[then.getDay()]} ${then.getDate()} ${MONTHS[then.getMonth()]} ${then.getFullYear()}, ${clockOf(then)}`
}

/** A row's message: the declared event's words when there are some, and the label. */
export const messageSaid = (item: Pick<InboxItem, 'says' | 'label' | 'go'>): string => (item.says && !item.go ? `${item.says}: ${item.label}` : item.label)

/** The letter that stands for a module where its name does not fit: the first of its by-line. */
export const initialOf = (by: string): string => (by.trim()[0] ?? '?').toUpperCase()

/** What was typed under an item's question is kept by the question itself: never sent to another one. */
export const draftKey = (item: Pick<InboxItem, 'module' | 'id' | 'question'>): string => `${item.module}\u0001${item.id}\u0001${item.question?.text ?? ''}`

/** Who says an item, its name alone: a host before 2.112.0 ends it with " says". */
export const nameOf = (by: string): string => by.replace(/\s+says$/, '') || by

/** A row's place in pieces, each empty when there is none: what a narrow row leaves out is `kehikko` and `above`, never `leaf`. */
export interface Place {
  /** The item's project, on a row of another than the open one. */
  project: string
  /** The spaces the leaf is in, root first. */
  above: readonly string[]
  /** The space itself; the kehikko when no space is named; the host's words when it says no pieces. */
  leaf: string
  /** The kehikko, where its name adds something. */
  kehikko: string
}

const sameName = (a: string, b: string | null | undefined): boolean => a.trim().toLocaleLowerCase() === b?.trim().toLocaleLowerCase()

/**
 * A row's place: for another project's item that project first, then the path of its space by name
 * (never an id) and its kehikko. The project is named once and the open one (`mine`) not at all: a
 * root space or a kehikko called as the project is left out, and so is a kehikko called as one of the
 * spaces, and the kehikko this page stands on (`here`). Without the pieces (a host before 2.112.0, a
 * place it can only say in words, a row of Earlier from before 2.113.0), the host's words (`where`).
 */
export function placeOf(item: Pick<InboxItem, 'where'> & Partial<Pick<InboxItem, 'place' | 'here'>>, project?: { name: string }, mine?: string | null): Place {
  const other = project?.name ?? ''
  const own = project ? project.name : mine
  const spaces = item.place?.space
  const kehikko = item.place?.kehikko?.trim() ?? ''
  if (!spaces && !kehikko) return { project: other, above: [], leaf: own && item.where === own ? '' : item.where, kehikko: '' }
  /* `[]` is Root, the whole project (protocol 2.142.0): a space like any other, said by its name. */
  const path = spaces?.length === 0 ? [ROOT_SPACE_NAME] : (spaces ?? []).map((step) => step.name.trim()).filter(Boolean)
  if (path[0] !== undefined && sameName(path[0], own)) path.shift()
  const adds = kehikko && !(item.here && !project) && !sameName(kehikko, own) && !path.some((name) => sameName(name, kehikko))
  const leaf = path.pop()
  if (leaf === undefined) return { project: other, above: [], leaf: adds ? kehikko : '', kehikko: '' }
  return { project: other, above: path, leaf, kehikko: adds ? kehikko : '' }
}

/** What stands between a space and the one in it, as `spaceSaid` (protocol) has it, and between a place's other pieces. */
export const IN = ' › '
export const BESIDE = ' · '

/** A place whole, in words: "Portal · Auth › Sign-in · Wide". */
export const placeWords = ({ project, above, leaf, kehikko }: Place): string => [project, [...above, leaf].filter(Boolean).join(IN), kehikko].filter(Boolean).join(BESIDE)

/** A row's place whole, in words. */
export const placeSaid = (...of: Parameters<typeof placeOf>): string => placeWords(placeOf(...of))

/**
 * Where an item is, for its opened row: never nothing. A row leaves out what the person can see they
 * are in (`placeOf`); opened, it says so all the same — the host's words, else the open project's name.
 */
export const whereSaid = (item: Parameters<typeof placeOf>[0], project?: { name: string }, mine?: string | null): string =>
  placeWords(placeOf(item, project, mine)) || [item.place?.kehikko?.trim() || item.where, mine].filter((one, at, all) => one && all.indexOf(one) === at).join(BESIDE)

/** The go button's tooltip: where it takes the person, and that Go back returns them. */
export function goTitle(item: Pick<InboxItem, 'where' | 'go'> & Partial<Pick<InboxItem, 'place' | 'here'>>, project?: { name: string }): string {
  const where = placeSaid(item, project)
  return `${goWords(item) ?? INBOX_GO_LABEL}${where ? ` — ${where}` : ''}. Go back on the kehikko returns you.`
}

/**
 * What the host opens for an item of one of its own lists (`kehikko.<list>`) that is about no place;
 * null for one it goes nowhere for, which is then offered no way there.
 */
const HOST_OPENS: Readonly<Record<string, string | null>> = { 'kehikko.settings': 'Settings', 'kehikko.whatsnew': 'What’s new', 'kehikko.notices': null }
/** The host's list of what its trackers say: its items are gone to as a change, not as a module's. */
const TRACKER_LIST = 'kehikko.trackers'

/** A finished thing the person has not been to. An offer is closed by taking it, so it is none. */
export const isUnseen = (item: Pick<InboxItem, 'state' | 'seen' | 'go'>): boolean => item.state === 'done' && !item.seen && !item.go
/** Said of one in its opened row: reading it here leaves it as it is. */
export const UNSEEN_SAID = 'not seen yet'
export const SEE_WORDS = 'Mark as seen'
export const SEE_TITLE = 'Reading it here does not mark it. Marked, it moves to Earlier'

/** A way to where an item is: the button's words, which say where, and all of what it does. */
export interface Going {
  label: string
  title: string
}

/**
 * The one way to an item's place (`inbox.open`): an explicit button, never its row. Its words say where
 * it goes — the space, its kehikko when that is not this one, another project by name — or that it
 * opens a page. None for a module's item that names no space (#561): the host goes nowhere for it, so
 * nothing offers to. Null where the host goes nowhere.
 */
export function goingOf(
  item: Pick<InboxItem, 'module' | 'by' | 'state' | 'seen' | 'where' | 'go' | 'adoptable'> & Partial<Pick<InboxItem, 'place' | 'here' | 'id' | 'question' | 'asks'>>,
  project?: { name: string },
  mine?: string | null,
): Going | null {
  if (item.go) return { label: goWords(item)!, title: goTitle(item, project) }
  const sees = isUnseen(item) ? ' Marks it as seen.' : ''
  const opens = HOST_OPENS[item.module]
  if (opens !== undefined) return opens === null ? null : { label: `Open ${opens}`, title: `Opens ${opens}.${sees}` }
  /*
   * A module's item that names no space has nowhere to be gone to: no button that would guess (never "Go to
   * <module>"), and its place line says its place is unknown (the host's words). One rule for every module.
   */
  if (!item.adoptable && item.module !== TRACKER_LIST && item.place?.space === undefined) return null
  /* Go to it still opens the conversation when a reply is offered. */
  if (item.id !== undefined && asksOf({ module: item.module, id: item.id, question: item.question, asks: item.asks }) !== null) {
    return { label: INBOX_GO_TO_LABEL, title: goToTitle(placeWords(placeOf(item, project, mine)) || item.where) }
  }
  /* A change no space names is shown nowhere on a kehikko: the host opens its page. */
  if (item.adoptable) {
    return {
      label: project ? `Go to ${project.name} and open its page` : 'Open its page',
      title: `${project ? `Goes to ${project.name}, and opens` : 'Opens'} the page it is about: in a module on the kehikko that shows pages, else in your browser.${sees}`,
    }
  }
  const place = placeOf(item, project, mine)
  const to = [place.leaf || place.project, place.kehikko && `on ${place.kehikko}`, place.leaf && place.project && `in ${place.project}`].filter(Boolean).join(' ')
  const there = item.module === TRACKER_LIST ? 'picks the change there, or opens its page where no module there takes it' : `shows ${item.by} there`
  return { label: `Go to ${to}`, title: `Goes to ${placeWords(place) || item.by}, and ${there}.${sees}` }
}

export const mutedWords = (count: number): string => `${count} ${count === 1 ? 'module' : 'modules'} muted`
export const stopWords = (by: string): string => `Stop showing ${by} here`
export const STOP_TITLE = 'Stops showing this module’s items in your Inbox everywhere; they are still kept, and the foot of the list shows it again'

/** What the Inbox says when a host does not answer it: one sentence, and nothing else is drawn. */
export const OLD_HOST =
  'This version of Kehikot keeps your Inbox in its own bar. Once Kehikot is updated, your Inbox shows here.'

/** "Nothing needs you", and where: said for what the list shows and no wider. */
export const nothingTitle = (where: Where): string =>
  where === 'everywhere' ? 'Nothing needs you' : where === 'project' ? 'Nothing needs you in this project' : 'Nothing needs you in this space'

/** "2 need you in other projects": the way to All projects from a list that leaves them out. */
export const elsewhereWords = (count: number): string => `${count} ${count === 1 ? 'needs' : 'need'} you in other projects`

/** What a `next` with nothing to go to says. */
export const nothingNext = (where: Where, elsewhere: number): string => `${nothingTitle(where)}.${elsewhere ? ` ${elsewhereWords(elsewhere)}.` : ''}`

/* ---- acts over many: always one project's, and said so where the list shows more ---- */

/** The finished section's button: plain while every row of it is this project's. */
export const seenAllWords = (finished: readonly Shown[]): string => (reachesOthers(finished) ? 'Mark this project’s as seen' : 'Mark finished as seen')
/** Whether there is anything for it to mark: it reaches this project's rows only. */
export const seenAllReaches = (finished: readonly Shown[]): boolean => finished.some((one) => one.project === undefined)
/** The finished section folded into one line: "4 finished". */
export const finishedFoldWords = (count: number): string => `${count} finished`
/** Its title: what unfolding it does. */
export const FINISHED_FOLD_TITLE = 'Show what finished. Opened, each counts as seen and moves to Earlier once you fold it again'

/**
 * The finished items to mark seen as the person unfolds the section, by project (`undefined`: this one).
 * Each is unseen and no offer; the page sends one `seen` per project.
 */
export function seenOnUnfold(finished: readonly Shown[]): Map<number | undefined, InboxItem[]> {
  const out = new Map<number | undefined, InboxItem[]>()
  for (const { item, project } of finished) {
    if (!isUnseen(item)) continue
    const list = out.get(project?.id)
    if (list) list.push(item)
    else out.set(project?.id, [item])
  }
  return out
}
/** Earlier is the log of one project, whatever the list shows. */
export const earlierWords = (where: Where): string => (where === 'everywhere' ? 'Earlier in this project' : 'Earlier')
export const forgetWords = (where: Where): string => (where === 'everywhere' ? 'Forget what is shown from this project' : 'Forget what is shown')

/** Nothing to list: no section but Earlier has a row. */
export const isNothing = (arranged: Arranged): boolean =>
  arranged.needs.length + arranged.working.length + arranged.finished.length + arranged.project.length === 0

/** The line under "Nothing needs you": why the list is empty, by the filter and the scope. `moreElsewhere`: this project has rows outside this space. */
export function emptyWords({ filter, hiddenByFilter, moreElsewhere }: { filter: Filter; hiddenByFilter: boolean; moreElsewhere: boolean }): string {
  if (hiddenByFilter) return 'Only what needs you is shown. Other things are going on.'
  if (moreElsewhere) return 'Nothing in this space. Set the container’s scope to Project to see the rest of the project.'
  if (filter.where === 'here') return 'Nothing in this space or under it right now.'
  return filter.where === 'project' ? 'Nothing in this project right now.' : 'Nothing in any project right now.'
}

/* ---- counts, for the footer and a small container ---- */

export interface Tally {
  /** What needs the person, as far as the filter reaches. */
  needs: number
  working: number
  /** Finished and unseen. */
  finished: number
  /** What needs the person in projects the filter leaves out: none under All projects. */
  elsewhere: number
  /** The open notices the list shows. Never part of what needs the person: one whose author asks to keep it is an item, and counted as any. */
  notices?: number
}

/**
 * How many things a list is: one conversation's questions count once, as the host's count does, and a
 * question answered from the Inbox before 2.120.0 no longer counts (it says "Answered: …" until withdrawn).
 */
export const countOf = (list: readonly Shown[]): number => {
  const threads = new Set<string>()
  let alone = 0
  for (const one of list) {
    if (asksOf(one.item)?.answered !== undefined) continue
    const thread = threadOf(one)
    if (thread === null) alone += 1
    else threads.add(thread)
  }
  return alone + threads.size
}

export function tallyOf(arranged: Arranged): Tally {
  const project = sectionsOf(arranged.project)
  return {
    needs: countOf(arranged.needs) + countOf(project.needs),
    working: arranged.working.length + project.working.length,
    finished: arranged.finished.length + project.finished.length,
    elsewhere: arranged.elsewhere,
  }
}

/**
 * "2 need you · 1 working", or "Nothing needs you" with what else is going on; the notices that stand; where the filter
 * leaves other projects out, "… · 1 in other projects" — in full when nothing here needs the person.
 */
export function tallySaid(tally: Tally): string {
  const said: string[] = []
  if (tally.needs) said.push(`${tally.needs} ${tally.needs === 1 ? 'needs' : 'need'} you`)
  else said.push(tally.elsewhere ? 'Nothing needs you here' : 'Nothing needs you')
  if (tally.working) said.push(`${tally.working} working`)
  if (tally.finished) said.push(`${tally.finished} finished`)
  if (tally.notices) said.push(`${tally.notices} ${tally.notices === 1 ? 'notice' : 'notices'}`)
  if (tally.elsewhere) said.push(tally.needs ? `${tally.elsewhere} in other projects` : elsewhereWords(tally.elsewhere))
  return said.join(' · ')
}

/**
 * The item `next` names, with its project when it is another's; null when it is not in what was read.
 * A key with its project (protocol 2.112.0) is that project's item and no other's: two projects may
 * hold the same module and id. Without one, this project's, else the first project's that has it.
 */
export function findItem(read: Pick<InboxReadResult, 'items' | 'elsewhere'>, key: InboxNextKey): Shown | null {
  const here = key.project === undefined ? read.items.find((one) => one.module === key.module && one.id === key.id) : undefined
  if (here) return { item: here }
  for (const other of read.elsewhere) {
    if (key.project !== undefined && other.project.id !== key.project) continue
    const there = other.items.find((one) => one.module === key.module && one.id === key.id)
    if (there) return { item: there, project: other.project }
  }
  return null
}

/** What was last gone to with Next: the item's key and, when it was another project's, that project. */
export interface Gone extends InboxKey {
  project?: number
}

/** What needs the person, in the list's own order: Needs you, then the project group's. */
const needing = (arranged: Arranged): Shown[] => [...arranged.needs, ...arranged.project.filter(({ item }) => waitsOnPerson(item))]

/**
 * What Next goes to: the first of what the list says needs the person or, pressed again, the one
 * after the last it went to, wrapping. Going to another project's item opens that project, where
 * the same item is this project's: then it is found by its key alone.
 */
export function nextUp(arranged: Arranged, last: Gone | null): Shown | null {
  const list = needing(arranged)
  const same = ({ item }: Shown) => item.module === last?.module && item.id === last.id
  const exact = list.findIndex((one) => same(one) && one.project?.id === last?.project)
  const at = exact >= 0 ? exact : list.findIndex(same)
  return list[(at + 1) % list.length] ?? null
}

/**
 * What a small container shows on its one line: what Next would go to, else the first thing the
 * list shows — working, then finished.
 */
export function topOf(arranged: Arranged, last: Gone | null = null): Shown | null {
  return nextUp(arranged, last) ?? arranged.working[0] ?? arranged.finished[0] ?? arranged.project[0] ?? null
}

/** A container this short or shorter, in CSS pixels, shows only the count and the top item. */
export const SMALL_BELOW = 96

/* ---- items no space names ---- */

/**
 * The one line under the items waiting to be adopted. Adopting is an agent's, with the host's kehikko-spaces skill (which adopts),
 * typed by the person in any agent conversation; the Inbox offers no adopt press.
 */
export const ADOPT_SKILL_SAID = 'To adopt these, type /kehikko-spaces in any agent conversation: it goes through them and asks you where it is unsure.'
export const UNDO_WORDS = 'Undo'
