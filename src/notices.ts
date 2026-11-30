import {
  NOTICE_LIMITS,
  inboxNoticeWriteParams,
  spaceFromEpicParts,
  type InboxNotice,
  type InboxNoticesResult,
  type InboxOverlap,
  type InboxPlace,
  type InboxReadResult,
  type NoticeAbout,
  type OverlapKind,
} from 'kehikot-module-protocol'

import { IN, exactTime, placeOf, placeWords, type Place, type Where } from './inbox.ts'

/**
 * The project's notice board (protocol 2.114.0), as this page says it: the words of a notice, what the
 * person may do with one, and the form they write their own in. Pure; the board is the host's, and every
 * string on it is TEXT, never markup or a link. A notice is not an Inbox item: it is not counted as
 * needing the person, unless its author asks to keep it, which the host files as an item.
 */

/* ---- names of spaces ---- */

/** Says a space's path of ids by its names, as far as they are known; what is not known is its id. */
export type SpaceNames = (ids: readonly string[]) => string

const pathKey = (ids: readonly string[]): string => JSON.stringify(ids)

/**
 * The names of spaces, from every place the host already named: a notice says the space it is about, and
 * whom it is for, by ids alone.
 */
export function spaceNames(places: readonly (InboxPlace | undefined)[]): SpaceNames {
  const known = new Map<string, string>()
  for (const place of places) {
    const path = place?.space ?? []
    path.forEach((step, at) => {
      const name = step.name.trim()
      if (name) known.set(pathKey(path.slice(0, at + 1).map((one) => one.id)), name)
    })
  }
  return (ids) => ids.map((id, at) => known.get(pathKey(ids.slice(0, at + 1))) ?? id).join(IN)
}

/** Every place one project's record and its board name. */
export const placesOf = (read: Pick<InboxReadResult, 'items'> | null, board: Pick<InboxNoticesResult, 'notices'> | null): (InboxPlace | undefined)[] => [
  ...(read?.items ?? []).map((one) => one.place),
  ...(board?.notices ?? []).map((one) => one.place),
]

/* ---- a notice, in words ---- */

/** What the words of a notice are made of: a notice, or one being written. */
export type Said = Pick<InboxNotice, 'text' | 'about' | 'to' | 'until' | 'permanent'> & { from: Pick<InboxNotice['from'], 'person' | 'session'>; here?: boolean }

/** Who posted it, by the host's stamp: the module's registered name, or the person. */
export const whoOf = ({ from }: Pick<InboxNotice, 'from'>): string => (from.person ? 'You' : from.name.trim() || from.module)

/** The session that posted it, short; empty for a module's own and the person's. */
export const sessionOf = ({ from }: Pick<InboxNotice, 'from'>): string => (from.session ? `session ${from.session.length > 10 ? `${from.session.slice(0, 8)}…` : from.session}` : '')

/** The host's own ids: nobody's module, so its notices are not turned off (nor are the person's). */
const isHosts = (module: string): boolean => module === 'kehikko' || module.startsWith('kehikko.')

/** The module whose notices the person may turn off from this one; null for their own and the host's. */
export const moduleOf = ({ from }: Pick<InboxNotice, 'from'>): string | null => (from.person || isHosts(from.module) ? null : from.module)

export type NoticeLook = 'yours' | 'kept' | 'asks' | 'stands'
export const lookOf = (notice: Pick<InboxNotice, 'from' | 'permanent' | 'wants'>): NoticeLook =>
  notice.from.person ? 'yours' : notice.permanent ? 'kept' : notice.wants === 'permanent' ? 'asks' : 'stands'
export const LOOK_WORDS: Readonly<Record<NoticeLook, string>> = { yours: 'your notice', kept: 'notice kept by you', asks: 'notice, asks you to keep it', stands: 'notice' }

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const leftWords = (ms: number): string => {
  if (ms < HOUR) return `${Math.max(1, Math.ceil(ms / MINUTE))} min`
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} h`
  return `${Math.round(ms / DAY)} days`
}

/** Whether its work can end it before its time: an agent's that names changes or a branch. */
const endsWithWork = ({ about, from }: Pick<Said, 'about' | 'from'>): boolean => !from.person && Boolean(about.refs?.length || about.branch)

/** How long it stands: on a row (`long`, and `short` where it has no room) and whole, with the exact time, in the opened one. */
export function untilOf(notice: Said, now: number): { short: string; long: string; whole: string } {
  if (notice.permanent || notice.until === null) {
    return notice.from.person
      ? { short: 'kept', long: 'until you end it', whole: 'Stands until you end it.' }
      : { short: 'kept', long: 'kept', whole: 'Kept by you: it stands until you end it, and its author cannot change it.' }
  }
  const at = Date.parse(notice.until)
  if (Number.isNaN(at)) return { short: '', long: '', whole: '' }
  const left = at - now
  if (left <= 0) return { short: 'ending', long: 'ending now', whole: 'Its time is up.' }
  const stands = leftWords(left)
  const earlier = notice.from.person
    ? []
    : [
        notice.about.refs?.length ? 'every change it names is merged or closed' : '',
        notice.about.branch ? 'its branch is gone' : '',
        notice.from.session ? 'its conversation closes for good' : '',
      ].filter(Boolean)
  return {
    /* Not the time alone, which every other row says of the past. */
    short: `in ${stands.replace(' min', 'm')}`,
    long: endsWithWork(notice) ? `until the work ends, ${stands} at most` : `ends in ${stands}`,
    whole: `Ends in ${stands} (${exactTime(at)})${earlier.length ? `, or earlier when ${earlier.join(', or ')}` : ''}.`,
  }
}

/** Said of a notice whose session does not work now: not that it ended. */
export const STALE_SAID = 'possibly out of date: its session is not working now'
export const STALE_SHORT = 'may be out of date'

/** What it is about, in words, a line for each kind; empty when it names nothing. */
export function aboutLines(about: NoticeAbout, names: SpaceNames): { what: string; said: string }[] {
  const few = (list: readonly string[], one: string, many: string): string => (list.length === 1 ? one : many)
  return [
    ...(about.paths?.length ? [{ what: few(about.paths, 'File', 'Files'), said: about.paths.join(', ') }] : []),
    ...(about.refs?.length ? [{ what: few(about.refs, 'Change or issue', 'Changes or issues'), said: about.refs.join(', ') }] : []),
    ...(about.branch ? [{ what: 'Branch', said: about.branch }] : []),
    ...(about.space?.length ? [{ what: 'Space', said: names(about.space) }] : []),
  ]
}
export const aboutSaid = (about: NoticeAbout, names: SpaceNames): string =>
  aboutLines(about, names)
    .map(({ what, said }) => `${what}: ${said}`)
    .join(' · ')

/** Whom it is told to: the whole project, a space, a kehikko. */
export function toSaid({ to, here }: Pick<Said, 'to' | 'here'>, names: SpaceNames): string {
  if (!to.place) return 'every agent session in this project'
  const { epic, parts, kehikko, space } = to.place
  const ids = space ?? (epic === undefined ? null : spaceFromEpicParts(epic, parts ?? [])?.ids) ?? null
  const said = [ids?.length ? `in the space ${names(ids)}` : '', kehikko ? (here ? 'on this kehikko' : 'on another kehikko') : ''].filter(Boolean).join(' ')
  return `agent sessions ${said}`
}

/** Where its author is, as a row's place. */
export const noticePlace = (notice: Pick<InboxNotice, 'place'>, mine?: string | null): Place => placeOf({ where: '', ...(notice.place ? { place: notice.place } : {}) }, undefined, mine)

/** What the person reads of it and Keep keeps: while this is the same, a later `rev` is still what they read. */
export const readsAs = ({ text, about, to }: Pick<Said, 'text' | 'about' | 'to'>): string => JSON.stringify([text, about, to])

/** A row's tooltip, after who and what: where, for whom, about what, until when. */
export const noticeTip = (notice: InboxNotice, names: SpaceNames, now: number): string =>
  [aboutSaid(notice.about, names), `For ${toSaid(notice, names)}`, untilOf(notice, now).whole].filter(Boolean).join('\n')

/** Where and when a notice is from, for its opened body. */
export const fromSaid = (notice: InboxNotice, mine?: string | null): string => [whoOf(notice), sessionOf(notice), placeWords(noticePlace(notice, mine))].filter(Boolean).join(' · ')

/* ---- which are listed ---- */

/** The notices the filter shows: in "This kehikko" the ones for it (or the whole project), and how many that leaves out. */
export function shownNotices(notices: readonly InboxNotice[], where: Where): { shown: InboxNotice[]; left: number } {
  const shown = where === 'here' ? notices.filter((one) => one.here) : [...notices]
  return { shown, left: notices.length - shown.length }
}

/** The board is one project's, whatever the list shows: what the heading says of that, where it fits. */
export const noticesWhere = (where: Where): string => (where === 'everywhere' ? ' in this project' : '')
export const noticeCount = (count: number): string => `${count} ${count === 1 ? 'notice' : 'notices'}`
export const leftWordsOf = (left: number): string => `${left} for other places in this project`
export const endedWords = (ended: number): string => `${ended} ended in the last ${Math.round(NOTICE_LIMITS.ENDED_KEPT_MS / DAY)} days`

/* ---- overlaps ---- */

/** Sessions that share one thing, from the host's pairs: nobody wrote it, and nothing acts on it. */
export interface Sharing {
  key: string
  kind: OverlapKind
  at: string
  /** Each session's module by name, one a session. */
  who: string[]
}

export function sharingOf(overlaps: readonly InboxOverlap[]): Sharing[] {
  const found = new Map<string, { kind: OverlapKind; at: string; who: Map<string, string> }>()
  for (const one of overlaps) {
    const key = JSON.stringify([one.kind, one.at])
    const group = found.get(key) ?? { kind: one.kind, at: one.at, who: new Map<string, string>() }
    found.set(key, group)
    for (const session of [one.one, one.with]) group.who.set(JSON.stringify([session.module, session.session]), session.name.trim() || session.module)
  }
  return [...found].map(([key, { kind, at, who }]) => ({ key, kind, at, who: [...who.values()] }))
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
const SHARED: Readonly<Record<OverlapKind, string>> = { space: 'work in the same space', folder: 'work in the same worktree', branch: 'work on the same branch', ref: 'work on the same change or issue' }

/** "Two sessions work on the same branch". */
export const sharingSaid = ({ kind, who }: Sharing): string => `${NUMBERS[who.length] ?? who.length} ${who.length === 1 ? 'session works' : 'sessions work'} ${SHARED[kind].replace(/^work /, '')}`

/** What they share: a space by its names, a worktree by its folder's name, the rest as the host spells it. */
export const sharedAt = ({ kind, at }: Sharing, names: SpaceNames): string => (kind === 'space' ? names(at.split('/')) : kind === 'folder' ? (at.split('/').filter(Boolean).pop() ?? at) : at)

/** Who they are: "Claude Code and Codex", "Claude Code (2)". */
export function sharingWho({ who }: Sharing): string {
  const count = new Map<string, number>()
  for (const one of who) count.set(one, (count.get(one) ?? 0) + 1)
  const said = [...count].map(([name, n]) => (n > 1 ? `${name} (${n})` : name))
  return said.length < 2 ? said.join('') : `${said.slice(0, -1).join(', ')} and ${said.at(-1)}`
}

/* ---- the person's words for an act ---- */

export const CHANGED_SAID = 'It changed, look again.'
export const KEEP_TITLE = 'Stands until you end it, exactly as it reads here; its author can no longer change it'
export const DECLINE_TITLE = 'It is not kept: it still ends by itself, and is not proposed again'
export const END_TITLE = 'Takes it down now, for every session it was told to'
export const offWords = (by: string): string => `Turn off notices from ${by}`
export const OFF_TITLE = 'In every project: it posts none, its sessions are told none, and nobody is told its own. The foot of Notices turns them on again'
export const isOffWords = (by: string): string => `Notices from ${by} are off`
export const offSaid = (by: string): string => `You turned notices from ${by} off, so no session is told this one.`

/** Whether the person may keep it: anything that is not kept already. */
export const mayKeep = (notice: Pick<InboxNotice, 'permanent'>): boolean => !notice.permanent

/* ---- writing one ---- */

/** How long one the person writes stands; `null` is until they end it. */
export const LENGTHS: readonly { id: string; words: string; minutes: number | null }[] = [
  { id: '1h', words: '1 hour', minutes: 60 },
  { id: '4h', words: '4 hours', minutes: 4 * 60 },
  { id: '8h', words: '8 hours', minutes: NOTICE_LIMITS.MINUTES_DEFAULT },
  { id: '1d', words: '1 day', minutes: 24 * 60 },
  { id: '3d', words: '3 days', minutes: 3 * 24 * 60 },
  { id: '7d', words: '7 days', minutes: NOTICE_LIMITS.MINUTES_MOST },
  { id: 'kept', words: 'Until I end it', minutes: null },
]

/** What is typed in the form and not posted. */
export interface Draft {
  text: string
  paths: string
  refs: string
  branch: string
  length: string
}
export const NO_DRAFT: Draft = { text: '', paths: '', refs: '', branch: '', length: '8h' }

/** One or several, as a person types them: by spaces, commas or lines. */
const listed = (text: string): string[] => [...new Set(text.split(/[\s,]+/).filter(Boolean))]

export interface Written {
  text: string
  about?: NoticeAbout
  minutes?: number
  permanent: boolean
}

const FIELD: Readonly<Record<string, string>> = { paths: 'Files', refs: 'Changes or issues', branch: 'Branch', text: '' }

/** What the form would post, exactly as it is told (one line, hidden characters out); or why it cannot be. Null while nothing is written. */
export function written(draft: Draft): { ok: true; params: Written } | { ok: false; why: string } | null {
  if (!draft.text.trim()) return null
  const length = LENGTHS.find((one) => one.id === draft.length) ?? LENGTHS[2]!
  const [paths, refs, branch] = [listed(draft.paths), listed(draft.refs), draft.branch.trim()]
  const about: NoticeAbout = { ...(paths.length ? { paths } : {}), ...(refs.length ? { refs } : {}), ...(branch ? { branch } : {}) }
  const got = inboxNoticeWriteParams.safeParse({
    text: draft.text,
    ...(Object.keys(about).length ? { about } : {}),
    ...(length.minutes === null ? { permanent: true } : { minutes: length.minutes }),
  })
  if (got.success) {
    const { text, about: said, minutes, permanent } = got.data
    return { ok: true, params: { text, ...(said ? { about: said } : {}), ...(minutes === undefined ? {} : { minutes }), permanent } }
  }
  const issue = got.error.issues[0]!
  const field = issue.path[0] === 'about' ? String(issue.path[1] ?? '') : String(issue.path[0] ?? '')
  if (field === 'text' && issue.code === 'too_big') return { ok: false, why: `At most ${NOTICE_LIMITS.TEXT} characters.` }
  if (issue.code === 'too_big') return { ok: false, why: `${FIELD[field] || 'That'}: at most ${issue.maximum}${field === 'branch' ? ' characters' : ''}.` }
  return { ok: false, why: [FIELD[field], issue.message].filter(Boolean).join(': ') }
}

/** What would be posted, as a notice whose words the preview says. */
export const preview = ({ text, about, minutes, permanent }: Written, now: number): Said => ({
  text,
  about: about ?? {},
  to: { project: true },
  permanent,
  until: permanent ? null : new Date(now + (minutes ?? NOTICE_LIMITS.MINUTES_DEFAULT) * MINUTE).toISOString(),
  from: { person: true, session: null },
})
