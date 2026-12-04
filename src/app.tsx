import { BellOff, ChevronDown, ChevronRight, Inbox as InboxIcon } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'

import type { InboxAdoptionResult, InboxItem, InboxKey, InboxLogResult, InboxNextKey, InboxReadResult, PressValue } from 'kehikot-module-protocol'
import { Cover, coverFor, useServerStanding } from 'kehikot-module-protocol/client/react'
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, cn } from 'kehikot-module-protocol/client/ui'

import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { ATTENTION, AdoptBar, Body, Mark, Question, Quiet, Ring, Row, SectionHeading, type Answered, type RowAct, type RowGo } from '@/components/parts'
import { NoticeCount, Notices, Proposal, useBoard, type Board } from '@/components/notices'
import { StepRow, Today, useTurns } from '@/components/turns'
import { NEXT_WORDS, footerItems, nextTitle } from '@/footer'
import { headerItems, pressHeader } from '@/header'
import {
  answerable,
  asksOf,
  countOf,
  questionsSaid,
  type Asks,
  SEE_TITLE,
  SEE_WORDS,
  UNDO_WORDS,
  DEFAULT_FILTER,
  OLD_HOST,
  QUIET_SHORT,
  PROJECT_GROUP,
  SMALL_BELOW,
  STOP_TITLE,
  arrange,
  ADOPT_GROUP_TITLE,
  ADOPT_WORDS,
  adoptGroupSaid,
  dismissAllWords,
  dismissableOf,
  dismissedWords,
  draftKey,
  foldSaid,
  whereSaid,
  earlierWords,
  elsewhereWords,
  emptyWords,
  exactTime,
  findItem,
  goingOf,
  isNothing,
  isUnseen,
  fold,
  forgetWords,
  keyOf,
  messageSaid,
  mutedWords,
  nextUp,
  nothingNext,
  nothingTitle,
  heardWords,
  isDismissable,
  quietWords,
  placeOf,
  scopeOf,
  seenAllReaches,
  seenAllWords,
  seenOnUnfold,
  finishedFoldWords,
  FINISHED_FOLD_TITLE,
  shortTime,
  stateSaid,
  stopWords,
  tallyOf,
  tallySaid,
  topOf,
  type Arranged,
  type Filter,
  type Folded,
  type Gone,
  type Shown,
} from '@/inbox'
import { placesOf, shownNotices, spaceNames, type SpaceNames } from '@/notices'
import { useReveal } from '@/reveal'
import { NOTHING_NEEDS_YOU, TURN_GROUPS, TURN_WORDS, nameFromId, stepKey, turnGroups, type StepNow } from '@/turns'
import { answersNoInbox, answersNoNotices, inboxApi, isTooOld, sentence, type InboxApi } from '@/wire/inbox-api'
import { useKehikot, type Host } from '@/wire/use-kehikot'

/** A `kehikot.inbox` the host sent, numbered so the same signal twice is two. */
export interface Signal {
  kind: 'changed' | 'next'
  next: InboxNextKey | null
  n: number
}

/** What a press in the host's footer reaches in the screen. */
export type Presses = MutableRefObject<{ next(): void } | null>

type After = (done: Promise<{ outcome: string; why: string }>, taken: string) => Promise<void>

/** The page: the host's one record of what modules need, are doing and have said, read and acted on for the person. */
export function App() {
  const [filter, setFilter] = useState<Filter>(DEFAULT_FILTER)
  const [signal, setSignal] = useState<Signal | null>(null)
  const presses: Presses = useRef(null)
  const filterNow = useRef(filter)
  filterNow.current = filter

  /* One handler for the header's switches (the person's, or the kept view putting them back) and the footer's Next. */
  const onPress = ({ item, value }: { item: string; value?: PressValue }) => {
    if (item === 'next') {
      presses.current?.next()
      return
    }
    const got = pressHeader(filterNow.current, item, value)
    if (typeof got === 'string') return got
    filterNow.current = got
    setFilter(got)
  }
  const onInbox = ({ kind, next }: { kind: 'changed' | 'next'; next: InboxNextKey | null }) =>
    setSignal((was) => ({ kind, next, n: (was?.n ?? 0) + 1 }))
  const host = useKehikot({ onPress, onInbox })
  const api = useMemo(() => inboxApi(host.request), [host.request])

  return <Screen host={host} api={api} filter={filter} onFilter={setFilter} signal={signal} presses={presses} />
}

const PAGE = 20

export function Screen({
  host,
  api,
  filter,
  onFilter = () => {},
  signal = null,
  presses,
  now = () => Date.now(),
  box: given,
}: {
  host: Host
  api: InboxApi
  filter: Filter
  onFilter?: (filter: Filter) => void
  signal?: Signal | null
  presses?: Presses
  now?: () => number
  /** The page's height, when a test says it; else measured. */
  box?: { height: number }
}) {
  const root = useRef<HTMLDivElement>(null)
  const measured = useHeight(root)
  const height = given?.height ?? measured
  const small = height !== null && height < SMALL_BELOW

  const server = useServerStanding()
  const cover = coverFor({ ...host, server }, { project: true })
  const [read, setRead] = useState<InboxReadResult | null>(null)
  const readNow = useRef(read)
  readNow.current = read
  const [trouble, setTrouble] = useState<string | null>(null)
  const [tooOldSaid, setTooOld] = useState(false)
  const tooOld = tooOldSaid || answersNoInbox(host.answers)
  /* What the last act came to when it was not done — the host's sentence — or "Nothing needs you". */
  const [said, setSaid] = useState<string | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  /* What Next last went to, so that Next again goes to the one after it. */
  const [last, setLast] = useState<Gone | null>(null)
  const hosted = host.where === 'hosted'
  /*
   * When what an item offers to adopt is asked again besides a new record (`List`): the host said
   * something changed, or the page was shown again. Never on a timer and never on a reread whose
   * record is the same: each ask is a call the host answers (Jalez/kehikko#384).
   */
  const [offersAt, setOffersAt] = useState(0)
  const askOffersAgain = useCallback(() => setOffersAt((n) => n + 1), [])
  /* The notice board is read again when the page is shown again, besides a new record. */
  const [shownAt, setShownAt] = useState(0)

  const reread = useCallback(() => {
    api.read().then(
      (got) => {
        setRead(got)
        setTrouble(null)
      },
      (error: unknown) => {
        if (isTooOld(error)) setTooOld(true)
        else setTrouble(sentence(error))
      },
    )
  }, [api])

  /* Read on the greeting, and again in another project. */
  useEffect(() => {
    if (hosted && !answersNoInbox(host.answers)) reread()
  }, [hosted, host.projectPath, host.answers, reread])

  /* And whenever the page is shown again: by the host (`kehikot.visible`) or by the browser. */
  const visible = host.visible ?? true
  const wasVisible = useRef(visible)
  useEffect(() => {
    if (visible && !wasVisible.current && hosted) {
      reread()
      askOffersAgain()
      setShownAt((n) => n + 1)
    }
    wasVisible.current = visible
  }, [visible, hosted, reread, askOffersAgain])
  useEffect(() => {
    if (!hosted) return
    const shown = () => {
      if (document.visibilityState !== 'visible') return
      reread()
      askOffersAgain()
      setShownAt((n) => n + 1)
    }
    document.addEventListener('visibilitychange', shown)
    return () => document.removeEventListener('visibilitychange', shown)
  }, [hosted, reread, askOffersAgain])

  /** Say what an act came to when it was not taken, and read the record again. */
  const after: After = useCallback(
    (done, taken) =>
      done.then(
        (got) => {
          setSaid(got.outcome === taken ? null : got.why || 'Kehikot did not do that.')
          reread()
        },
        (error: unknown) => setSaid(sentence(error)),
      ),
    [reread],
  )

  /** Go to an item: the host goes to its place. Called from a press, or for a host's `next`. */
  const open = useCallback(
    (key: InboxKey, project?: number) => {
      setHighlight(keyOf(key, project))
      void after(api.open({ module: key.module, id: key.id }, project), 'opened')
    },
    [api, after],
  )

  /* The project's notice board (protocol 2.114.0): none on a host before it, and nothing is said of it there. */
  const boardRead = useBoard(api, hosted && !tooOld && !answersNoNotices(host.answers), host.projectPath, read?.rev ?? null, shownAt)
  /* After an act both are read again: a proposal is an item of the record too. */
  const board = useMemo<Board>(() => ({ ...boardRead, again: () => (boardRead.again(), reread()) }), [boardRead.board, boardRead.trouble, boardRead.again, reread])
  const names = useMemo(() => spaceNames(placesOf(read, board.board)), [read, board.board])
  /* Whose turn this project's steps are (protocol 2.119.0): null on a host that does not say, and the list is drawn as before. */
  const turns = useTurns(host, filter.where, shownAt)
  const notices = filter.show === 'all' && board.board ? shownNotices(board.board.notices, filter.where).shown.length : 0

  /* What finished a day ago and nobody went to is Earlier's, read at each new record (`finishedLongAgo`). */
  const arranged = useMemo(() => (read ? arrange(read, filter, now()) : null), [read, filter])
  const tally = useMemo(() => (arranged ? { ...tallyOf(arranged), ...(notices ? { notices } : {}) } : null), [arranged, notices])
  const next = useMemo(() => (arranged ? nextUp(arranged, last) : null), [arranged, last])
  const mine = host.project ?? null
  const nextSaid = next ? (goingOf(next.item, next.project, mine)?.label ?? next.item.label) : null
  /* What the list says now, for a press that arrives between two draws. */
  const listNow = useRef({ arranged, next, where: filter.where })
  listNow.current = { arranged, next, where: filter.where }

  const goTo = useCallback(
    ({ item, project }: { item: InboxKey; project?: { id: number } }) => {
      setLast({ module: item.module, id: item.id, ...(project ? { project: project.id } : {}) })
      open(item, project?.id)
    },
    [open],
  )

  /** The host's own Next: the item it named, or "Nothing needs you" as far as it looked. */
  const goNamed = useCallback(
    (key: InboxNextKey | null) => {
      if (key) {
        /* One not in what was read yet is still opened, in the project the host named. */
        goTo((readNow.current && findItem(readNow.current, key)) ?? { item: key, ...(key.project === undefined ? {} : { project: { id: key.project } }) })
        return
      }
      /* A host whose Next keeps to this project says null while another project's thing waits. That
         one is shown, not opened: the host takes an open without a press only for what it named. */
      const { next: waiting, where, arranged: list } = listNow.current
      const others = list ? list.elsewhere + list.needs.filter((one) => one.project).length : 0
      setHighlight(waiting ? keyOf(waiting.item, waiting.project?.id) : null)
      setSaid(nothingNext(others && where === 'everywhere' ? 'project' : where, others))
    },
    [goTo],
  )

  /* Next in the footer, the host's or the page's: the next thing the list says needs the person. */
  const goNext = useCallback(() => {
    const { next: up } = listNow.current
    if (up) goTo(up)
  }, [goTo])
  useEffect(() => {
    if (!presses) return
    presses.current = { next: goNext }
    return () => {
      presses.current = null
    }
  }, [presses, goNext])

  /* What the host said: the record changed (read it again), or the person pressed its shortcut for
     the next thing that needs them (go to it now, inside the host's few seconds). Each signal once. */
  const handled = useRef(0)
  useEffect(() => {
    if (!signal || handled.current === signal.n) return
    handled.current = signal.n
    if (signal.kind === 'changed') {
      reread()
      askOffersAgain()
    } else goNamed(signal.next)
  }, [signal, reread, goNamed, askOffersAgain])

  /* The highlight goes after a moment; the row it opened stays open. */
  useEffect(() => {
    if (!highlight) return
    const timer = setTimeout(() => setHighlight(null), 6000)
    return () => clearTimeout(timer)
  }, [highlight])
  /* The one row that is open, and what was typed under questions and not sent: kept here, so neither
     a reread, a new order, another filter nor a small container loses them. */
  const [openRow, setOpenRow] = useState<string | null>(null)
  useEffect(() => {
    if (highlight) setOpenRow(highlight)
  }, [highlight])
  const drafts = useRef(new Map<string, string>())

  /* The header: the filter, declared again whenever it changes; nothing on a host that cannot answer. */
  const { header } = host
  const items = useMemo(() => headerItems(filter, tooOld), [filter, tooOld])
  useEffect(() => header(items), [header, items])

  /* The footer the host draws: the count and Next beside it. */
  const drawsFooter = hosted && host.drawsFooter === true
  const footerSaid = drawsFooter && !cover ? JSON.stringify(footerItems({ tally, next: nextSaid, trouble, where: filter.where, tooOld })) : null
  const { footer } = host
  useEffect(() => {
    if (footerSaid) footer?.(JSON.parse(footerSaid))
  }, [footer, footerSaid])

  /* The host's cover comes off once the page has drawn what it shows: the record, why it could not
     be read, or the sentence for a host that does not answer it. */
  const drawn = read !== null || trouble !== null || tooOld || cover === 'down' || cover === 'stale'
  const { ready } = host
  useEffect(() => {
    if (drawn) ready?.()
  }, [ready, drawn])

  return (
    <div data-kehikot-page ref={root} className="flex h-screen min-w-0 flex-col text-sm" data-small={small ? '' : undefined}>
      {cover ? (
        <Cover state={cover} name="Inbox" onRetry={reread} />
      ) : tooOld ? (
        <div data-old-host="" className="flex min-h-0 flex-1 flex-col">
          <Cover state="empty" name="Inbox">
            {OLD_HOST}
          </Cover>
        </div>
      ) : small ? (
        <Small read={read} arranged={arranged} top={arranged ? topOf(arranged, last) : null} trouble={trouble} said={said} highlight={highlight} now={now} api={api} drafts={drafts.current} mine={mine} board={board} names={names} notices={notices} onOpen={open} after={after} />
      ) : (
        <>
          <main data-kehikot-scroll className="flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-1">
            {said ? (
              <p role="status" data-said="" className="text-muted-foreground px-2 pt-1.5 text-xs">
                {said}
              </p>
            ) : null}
            {trouble && !drawsFooter ? (
              <p role="alert" data-trouble="" className="text-destructive px-2 pt-1.5 text-xs">
                {trouble}
              </p>
            ) : null}
            {read && arranged ? (
              <List host={host} turns={turns} read={read} arranged={arranged} filter={filter} onFilter={onFilter} api={api} now={now} offersAt={offersAt} highlight={highlight} openRow={openRow} onRow={setOpenRow} drafts={drafts.current} mine={mine} board={board} names={names} onOpen={open} after={after} setSaid={setSaid} />
            ) : null}
          </main>
          {!drawsFooter && tally ? (
            <footer className="flex shrink-0 items-center gap-2 border-t px-2 py-1 text-xs" data-own-footer="">
              <span className={cn('min-w-0 flex-1 truncate', tally.needs ? ATTENTION : 'text-muted-foreground')}>{tallySaid(tally)}</span>
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[11px]"
                disabled={next === null}
                title={nextTitle(nextSaid)}
                onClick={goNext}
              >
                {NEXT_WORDS}
              </Button>
            </footer>
          ) : null}
        </>
      )}
    </div>
  )
}

/**
 * A container one or two rows high: the count, and the top item on one line. Pressing it reads it, here,
 * under the line; it then stays the one shown until it is pressed again or is gone, whatever comes first
 * in the list meanwhile. Going to it is a button of its own.
 */
function Small({
  read,
  arranged,
  top: first,
  trouble,
  said,
  highlight,
  now,
  api,
  drafts,
  mine,
  board,
  names,
  notices,
  onOpen,
  after,
}: {
  read: InboxReadResult | null
  arranged: Arranged | null
  top: Shown | null
  trouble: string | null
  said: string | null
  highlight: string | null
  now: () => number
  api: InboxApi
  drafts: Map<string, string>
  mine: string | null
  board: Board
  names: SpaceNames
  /** How many notices stand: a count beside the line, and no more than that here. */
  notices: number
  onOpen(key: InboxKey, project?: number): void
  after: After
}) {
  const body = useId()
  const line = useRef<HTMLDivElement>(null)
  const [reading, setReading] = useState<string | null>(null)
  const held = reading && arranged ? ([...arranged.needs, ...arranged.working, ...arranged.finished, ...arranged.project].find((one) => keyOf(one.item, one.project?.id) === reading) ?? null) : null
  const top = held ?? first
  const open = held !== null
  useReveal(line, open)
  if (!read || !arranged) {
    return trouble ? (
      <p role="alert" className="text-destructive truncate px-2 py-1 text-xs">
        {trouble}
      </p>
    ) : null
  }
  const tally = tallyOf(arranged)
  const key = top ? keyOf(top.item, top.project?.id) : null
  const quiet = top ? quietWords(top.item, now()) : null
  const mark = top ? (
    <>
      <Mark state={top.item.state} quiet={quiet !== null} />
      {quiet ? (
        <Quiet words={quiet}>
          <span className="hidden @min-[28rem]/container:inline">{QUIET_SHORT}</span>
        </Quiet>
      ) : null}
    </>
  ) : null
  const go = top ? goOf(top, mine, onOpen) : undefined
  return (
    <main data-kehikot-scroll className="min-h-0 flex-1 overflow-y-auto">
      <div ref={line} className="flex min-w-0 items-center gap-2 px-2 py-1 text-xs" data-small-line="" title={said ?? undefined}>
        <span className={cn('min-w-0 tabular-nums', top ? 'max-w-[45%] shrink-0 truncate' : 'truncate', tally.needs ? ATTENTION : 'text-muted-foreground')} title={tallySaid(tally)} data-small-count="">
          {tallySaid(tally)}
        </span>
        {notices ? <NoticeCount count={notices} /> : null}
        {top ? (
          <span className="flex min-w-0 flex-1 items-center gap-1.5" data-key={key} data-highlighted={highlight === key ? '' : undefined}>
            <button
              type="button"
              data-row=""
              aria-expanded={open}
              aria-controls={open ? body : undefined}
              title={[`${bySaid(top)}: ${top.item.label}`, quiet].filter(Boolean).join('\n')}
              className="hover:bg-accent/60 focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-1.5 truncate rounded-sm px-1 text-left outline-none focus-visible:ring-[3px]"
              onClick={() => setReading(open ? null : key)}
            >
              {mark}
              <span className="text-muted-foreground min-w-0 truncate">{bySaid(top)}</span>
              <span className="min-w-0 flex-1 truncate">{top.item.label}</span>
              {open ? <ChevronDown className="text-muted-foreground size-3 shrink-0" aria-hidden /> : <ChevronRight className="text-muted-foreground size-3 shrink-0" aria-hidden />}
            </button>
            {go?.offered ? (
              <Button type="button" size="sm" data-go="" title={go.title} className="h-5 max-w-32 shrink-0 truncate px-1.5 text-[11px]" onClick={go.run}>
                {go.label}
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>
      {open && top ? (
        <Body id={body} {...bodyOf(top, now(), mine)} {...(go ? { go } : {})} acts={[...seeActs(top, api, after), ...dismissActs(top, (items, project) => void after(api.act({ do: 'dismiss', keys: keysOf(items), ...(project === undefined ? {} : { project }) }), 'done'))]}>
          <QuestionOf shown={top} api={api} drafts={drafts} />
          {top.item.notice ? <Proposal item={top.item} {...(top.project ? { project: top.project.id } : {})} api={api} mine={board} names={names} now={now()} drafts={drafts} /> : null}
          {said ? (
            <p role="status" data-said="" className="text-muted-foreground">
              {said}
            </p>
          ) : null}
        </Body>
      ) : null}
    </main>
  )
}

/* ---- what a row and the one line draw of an item, the same ---- */

/** The way to an item's place, as the page offers it: never anything but a button's press. */
const goOf = ({ item, project }: Shown, mine: string | null, onOpen: (key: InboxKey, project?: number) => void): RowGo | undefined => {
  const going = goingOf(item, project, mine)
  /* An offer, or a module's question: going there is what the item is for, so a primary button on the line. */
  return going ? { ...going, offered: item.go !== undefined || asksOf(item) !== null, run: () => onOpen(item, project?.id) } : undefined
}

const bodyOf = ({ item, project }: Shown, now: number, mine: string | null) => ({
  by: item.by,
  state: stateSaid(item),
  urgent: item.priority === 'urgent',
  where: whereSaid(item, project, mine),
  at: timeOf(now, item.entered),
  label: messageSaid(item),
  ...(item.detail ? { detail: item.detail } : {}),
  quiet: quietWords(item, now),
  heard: heardWords(item, now),
  unseen: isUnseen(item),
  /* A notice's whole text stands in the body, where its label may be cut. */
  asksLabel: item.question?.text === item.label || asksOf(item)?.text === item.label || item.notice !== undefined,
})

const keysOf = (items: readonly InboxItem[]): InboxKey[] => items.map(({ module, id }) => ({ module, id }))
const inProject = (project?: { id: number }) => (project ? { project: project.id } : {})

/** A finished thing read here is marked seen by its own press: opening it never does. */
const seeActs = ({ item, project }: Shown, api: InboxApi, after: After): RowAct[] =>
  isUnseen(item) ? [{ label: `mark ${item.label} as seen`, title: SEE_TITLE, words: SEE_WORDS, run: () => void after(api.act({ do: 'seen', keys: keysOf([item]), ...inProject(project) }), 'done') }] : []

type Dismiss = (items: readonly InboxItem[], project?: number) => void

const dismissActs = ({ item, project }: Shown, dismiss: Dismiss): RowAct[] =>
  isDismissable(item)
    ? [
        {
          icon: 'dismiss',
          label: `dismiss ${item.label}`,
          title: 'Dismiss — it returns only if it changes',
          words: 'Dismiss',
          run: () => dismiss([item], project?.id),
        },
      ]
    : []

/**
 * What an item asks, in its body: the host's own question with its controls (`answerable`); a module's
 * as text only, answered in its conversation (Go to it is the row's button); otherwise nothing.
 */
function QuestionOf({ shown, api, drafts }: { shown: Shown; api: InboxApi; drafts: Map<string, string> }) {
  if (answerable(shown.item)) return <AskedOf shown={shown} api={api} drafts={drafts} />
  const asks = asksOf(shown.item)
  return asks ? <AsksText asks={[asks]} /> : null
}

/** A conversation's questions, whole and as text: no choices, no reply field. The person answers there. */
function AsksText({ asks }: { asks: readonly Asks[] }) {
  return (
    <div data-asks="" className="flex min-w-0 flex-col gap-1">
      {asks.map((one, at) => (
        <div key={at} className="flex min-w-0 flex-col gap-0.5">
          <p data-asks-text="" className="max-h-48 overflow-y-auto text-xs leading-snug break-words whitespace-pre-wrap">
            {one.text}
          </p>
          {one.answered !== undefined ? (
            <p data-answered="" className="text-muted-foreground text-xs break-words whitespace-pre-wrap">
              Answered: {one.answered}
            </p>
          ) : null}
        </div>
      ))}
      <p data-asks-there="" className="text-muted-foreground text-[11px]">
        Answer it in its conversation: Go to it takes you there.
      </p>
    </div>
  )
}

/** The host's own question, with what was typed under it and not sent. */
function AskedOf({ shown: { item, project }, api, drafts }: { shown: Shown; api: InboxApi; drafts: Map<string, string> }) {
  const draft = draftKey(item)
  return (
    <Question
      key={draft}
      question={item.question!}
      draft={drafts.get(draft) ?? ''}
      onDraft={(text) => (text ? drafts.set(draft, text) : drafts.delete(draft))}
      onAnswer={(said) =>
        api.answer({ module: item.module, id: item.id }, said, project?.id).then(
          (got): Answered => (got.outcome === 'sent' ? { ok: true } : { ok: false, why: got.why || 'Kehikot did not send it.' }),
          (error: unknown): Answered => ({ ok: false, why: sentence(error) }),
        )
      }
    />
  )
}

/** A row's time, short and exact. */
const timeOf = (now: number, at: number) => ({ short: shortTime(now, at), exact: exactTime(at), iso: exactTime(at) && new Date(at).toISOString() })

/** Who says it and what, with another project's name first: "Other · Claude · needs you". */
const bySaid = ({ item, project }: Shown) => [project?.name, item.by, stateSaid(item)].filter(Boolean).join(' · ')

function List({
  host,
  turns,
  read,
  arranged,
  filter,
  onFilter,
  api,
  now: clock,
  offersAt,
  highlight,
  openRow,
  onRow,
  drafts,
  mine,
  board,
  names,
  onOpen,
  after,
  setSaid,
}: {
  host: Host
  /** This project's steps by whose turn, or null: no turn groups, and the list as it was. */
  turns: StepNow[] | null
  read: InboxReadResult
  arranged: Arranged
  filter: Filter
  onFilter(filter: Filter): void
  api: InboxApi
  now: () => number
  /** Bumped when the host said something changed or the page was shown again: offers are asked again. */
  offersAt: number
  highlight: string | null
  /** The one open row, by its key. */
  openRow: string | null
  onRow(key: string | null): void
  /** What was typed and not sent, by `draftKey`. */
  drafts: Map<string, string>
  /** The open project's name. */
  mine: string | null
  /** The open project's notice board, and the names of its spaces. */
  board: Board
  names: SpaceNames
  onOpen(key: InboxKey, project?: number): void
  after: After
  setSaid(said: string | null): void
}) {
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const [mutedOpen, setMutedOpen] = useState(false)
  /*
   * The finished section, unfolded: what it held as the person opened it, each seen from that press on
   * (the host leaves a seen one out of what it reads), kept on screen until they fold it again. Null:
   * folded. What is on screen only; the record is the host's.
   */
  const [heldFinished, setHeldFinished] = useState<Shown[] | null>(null)
  /* Another filter is another list: it starts folded. */
  useEffect(() => setHeldFinished(null), [filter.where, filter.show])
  const unfoldFinished = () => {
    if (heldFinished) {
      setHeldFinished(null)
      return
    }
    const done = arranged.finished.filter((one) => !one.item.go)
    setHeldFinished(done.map((one) => (isUnseen(one.item) ? { ...one, item: { ...one.item, seen: true } } : one)))
    for (const [project, items] of seenOnUnfold(done)) {
      void after(api.act({ do: 'seen', keys: keysOf(items), ...(project === undefined ? {} : { project }) }), 'done')
    }
  }
  /* Adopting an item no space names (protocol 2.88.0): what the host offers for each, read again as things change. */
  const [adoptions, setAdoptions] = useState<ReadonlyMap<string, InboxAdoptionResult>>(new Map())
  const [untracked, setUntracked] = useState<{ key: InboxKey; project?: number; label: string } | null>(null)
  const readAdoption = useCallback(
    (item: InboxItem, project?: number) => {
      const key = keyOf(item, project)
      api.adoption({ module: item.module, id: item.id }, project).then(
        (got) => got.outcome === 'ok' && setAdoptions((was) => new Map(was).set(key, got)),
        () => undefined,
      )
    },
    [api],
  )
  /* Ages tick. */
  const [now, setNow] = useState(clock)
  useEffect(() => {
    setNow(clock())
    const timer = setInterval(() => setNow(clock()), 30_000)
    return () => clearInterval(timer)
  }, [clock])
  /*
   * What the OPEN row offers, asked as it opens and again when the record changes or the host says
   * something did (`offersAt`: which agent can help — the kehikko's primary, a module installed or
   * updated — changes without the item changing), and on the person's press. Never on the clock or a
   * reread of the same record: that was a call to the host every few seconds with the same answer
   * (Jalez/kehikko#384). The times above tick on their own and ask nothing.
   */
  const opened = [...read.items.map((item): Shown => ({ item })), ...read.elsewhere.flatMap(({ project, items }) => items.map((item): Shown => ({ item, project })))].find(
    (one) => one.item.adoptable && keyOf(one.item, one.project?.id) === openRow,
  )
  useEffect(() => {
    if (opened) readAdoption(opened.item, opened.project?.id)
  }, [read.rev, offersAt, opened ? openRow : null])

  /* The highlighted row is scrolled to, once it is drawn and open. */
  useEffect(() => {
    if (!highlight) return
    const row = [...document.querySelectorAll<HTMLElement>('[data-key]')].find((one) => one.dataset.key === highlight)
    if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' })
  }, [highlight, openRow])

  /* The last dismissal, of one or of many, with its Undo: one press takes all of it back. */
  const [dismissed, setDismissed] = useState<{ key: InboxKey; project?: number; said: string } | null>(null)
  const dismiss: Dismiss = (items, project) => {
    const at = project === undefined ? {} : { project }
    const going = api.act({ do: 'dismiss', keys: keysOf(items), ...at })
    void after(going, 'done')
    going.then(
      (got) => got.outcome === 'done' && items[0] && setDismissed({ key: { module: items[0].module, id: items[0].id }, ...at, said: dismissedWords(items) }),
      () => undefined,
    )
  }
  const everything = [...arranged.needs, ...arranged.finished, ...arranged.working, ...arranged.project]
  /** Every item of a row's module in its project, put away in one press; only where that is more than the row. */
  const dismissAll = ({ item, project }: Shown): RowAct[] => {
    const all = dismissableOf(everything, item.module, project?.id)
    return all.length > 1
      ? [{ label: `dismiss all ${all.length} from ${item.by}${project ? ` in ${project.name}` : ''}`, title: `Dismiss everything ${item.by} has in this list${project ? ` from ${project.name}` : ''} — each returns only if it changes`, words: dismissAllWords(all.length, item.by), run: () => dismiss(all, project?.id) }]
      : []
  }
  const mute = (item: InboxItem): RowAct[] =>
    item.mutable ? [{ icon: 'mute', label: stopWords(item.by), title: STOP_TITLE, words: stopWords(item.by), run: () => void after(api.use(item.module, false), 'done') }] : []

  const row = (shown: Shown, member = false) => {
    const { item, project } = shown
    const key = keyOf(item, project?.id)
    const { where: _, ...drawn } = bodyOf(shown, now, mine)
    const go = goOf(shown, mine, onOpen)
    return (
      <Row
        key={`${member ? 'member:' : ''}${key}`}
        rowKey={key}
        {...drawn}
        mark={<Mark state={item.state} said={item.go ? stateSaid(item) : undefined} urgent={item.priority === 'urgent'} quiet={item.quiet} />}
        {...(item.icon ? { icon: item.icon } : {})}
        place={placeOf(item, project, mine)}
        highlighted={highlight === key}
        open={openRow === key}
        onToggle={(on) => onRow(on ? key : null)}
        asks={answerable(item) && item.question!.answered === null}
        {...(go ? { go } : {})}
        acts={[...seeActs(shown, api, after), ...mute(item), ...dismissActs(shown, dismiss), ...dismissAll(shown)]}
      >
        <QuestionOf shown={shown} api={api} drafts={drafts} />
        {item.notice ? <Proposal item={item} {...(project ? { project: project.id } : {})} api={api} mine={board} names={names} now={now} drafts={drafts} /> : null}
        {item.adoptable || item.after?.said ? (
          <AdoptBar
            item={item}
            adoption={adoptions.get(key) ?? null}
            onRead={() => readAdoption(item, project?.id)}
            onAdopt={(epic, parts) => void after(api.adopt({ module: item.module, id: item.id }, epic, parts, project?.id), 'adopted')}
            onWith={() =>
              void api.adoptWith({ module: item.module, id: item.id }, project?.id).then(
                (got) => {
                  setSaid(got.outcome === 'opened' ? null : got.why || 'Kehikot did not open it.')
                  /* What it led to (an agent chosen, a module added or updated) changes what is offered. */
                  readAdoption(item, project?.id)
                },
                (error: unknown) => setSaid(sentence(error)),
              )
            }
            onUntrack={() =>
              void after(api.untrack({ module: item.module, id: item.id }, project?.id), 'done').then(() =>
                setUntracked({ key: { module: item.module, id: item.id }, ...(project ? { project: project.id } : {}), label: item.label }),
              )
            }
            onUndo={() => void after(api.undo({ module: item.module, id: item.id }, project?.id), 'done')}
          />
        ) : null}
      </Row>
    )
  }

  /**
   * One conversation's questions as ONE row: "3 questions", every one readable in its body, oldest
   * first, one Go to it (the newest's; the host clears all of them that were open at the press once it
   * landed) and one Dismiss for all of them.
   */
  const threadRow = (group: Folded) => {
    const shown = group.head
    const { item, project } = shown
    const key = group.key
    const { where: _, ...drawn } = bodyOf(shown, now, mine)
    const go = goOf(shown, mine, onOpen)
    const members = [...group.members].sort((a, b) => a.item.entered - b.item.entered)
    const count = Math.max(members.length, item.asks?.count ?? 1)
    const all = members.map((one) => one.item)
    return (
      <Row
        key={key}
        rowKey={key}
        {...drawn}
        label={`${questionsSaid(count)}: ${messageSaid(item)}`}
        asksLabel={false}
        mark={<Mark state={item.state} urgent={members.some((one) => one.item.priority === 'urgent')} quiet={item.quiet} />}
        {...(item.icon ? { icon: item.icon } : {})}
        place={placeOf(item, project, mine)}
        highlighted={members.some((one) => highlight === keyOf(one.item, one.project?.id))}
        open={openRow === key || members.some((one) => openRow === keyOf(one.item, one.project?.id))}
        onToggle={(on) => onRow(on ? key : null)}
        {...(go ? { go } : {})}
        acts={[
          ...mute(item),
          ...(all.every((one) => isDismissable(one))
            ? [{ icon: 'dismiss' as const, label: `dismiss ${questionsSaid(all.length)} from ${item.by}`, title: 'Dismiss these questions — each returns only if it changes', words: 'Dismiss', run: () => dismiss(all, project?.id) }]
            : []),
        ]}
      >
        <AsksText asks={members.map((one) => asksOf(one.item)).filter((one): one is Asks => one !== null)} />
      </Row>
    )
  }

  /**
   * The one press of a row of items waiting to be adopted: the host's dialog for all of them, one agent
   * conversation (`inbox.adoptWith` on the newest; the host takes every item waiting in that project).
   */
  const adoptGo = (head: InboxItem, project?: { id: number }): RowGo => ({
    label: ADOPT_WORDS,
    title: ADOPT_GROUP_TITLE,
    offered: true,
    run: () =>
      void api.adoptWith({ module: head.module, id: head.id }, project?.id).then(
        (got) => setSaid(got.outcome === 'opened' ? null : got.why || 'Kehikot did not open it.'),
        (error: unknown) => setSaid(sentence(error)),
      ),
  })

  const folded = (list: readonly Shown[]) =>
    fold(list).flatMap((group) => {
      const { item: head, project } = group.head
      if (group.members.length === 1) return [row(group.head)]
      if (group.thread) return [threadRow(group)]
      /* A fold never hides the row that is open: another of its module arriving must not close it, and Next may go inside. */
      const holdsOpen = group.members.some((one) => keyOf(one.item, one.project?.id) === openRow)
      const open = unfolded.has(group.key) || holdsOpen
      /* One module's, so quiet together; should one not be, the fold is not and each row inside says its own. */
      const quiet = group.members.every((one) => one.item.quiet) ? quietWords(head, now) : null
      const out = [
        <Row
          key={group.key}
          rowKey={group.key}
          mark={<Mark state={head.state} urgent={group.members.some((one) => one.item.priority === 'urgent')} quiet={quiet !== null} />}
          by={head.by}
          {...(head.icon ? { icon: head.icon } : {})}
          state={stateSaid({ state: head.state })}
          label={group.adopt ? adoptGroupSaid(group.members.length, head.by) : foldSaid(group.members)}
          {...(group.adopt ? { go: adoptGo(head, project) } : {})}
          place={placeOf(head, project, mine)}
          at={timeOf(now, head.entered)}
          urgent={group.members.some((one) => one.item.priority === 'urgent')}
          quiet={quiet}
          count={group.members.length}
          open={open}
          pressTitle={open ? 'Fold these' : `Show all ${group.members.length}`}
          onToggle={(on) => {
            if (!on && holdsOpen) onRow(null)
            setUnfolded((was) => {
              const next = new Set(was)
              if (on) next.add(group.key)
              else next.delete(group.key)
              return next
            })
          }}
          acts={[
            ...mute(head),
            ...(group.members.every((one) => isDismissable(one.item))
              ? [
                  {
                    icon: 'dismiss' as const,
                    label: `dismiss ${group.members.length} from ${head.by}${project ? ` in ${project.name}` : ''}`,
                    title: project ? `Dismiss all of these in ${project.name}` : 'Dismiss all of these',
                    words: 'Dismiss all',
                    run: () => dismiss(group.members.map((one) => one.item), project?.id),
                  },
                ]
              : []),
          ]}
        />,
      ]
      if (open) {
        out.push(
          <li key={`${group.key}:members`} className="border-border/60 ml-3 border-l">
            <ul>{group.members.map((member) => row(member, true))}</ul>
          </li>,
        )
      }
      return out
    })

  /* Unfolded: what it held at the press, under anything that finished since (newest first). */
  const heldKeys = new Set((heldFinished ?? []).map((one) => keyOf(one.item, one.project?.id)))
  /* An agent's offer to take the person somewhere is open until taken or dismissed: drawn, never folded away. */
  const offers = arranged.finished.filter((one) => one.item.go)
  const done = arranged.finished.filter((one) => !one.item.go)
  const finishedRows = heldFinished ? [...done.filter((one) => !heldKeys.has(keyOf(one.item, one.project?.id))), ...heldFinished] : done
  const nothing = isNothing(arranged) && finishedRows.length === 0
  /* Now by whose turn, on a host that says whose turn steps are; else the list as it was. */
  const groups = turns ? turnGroups(arranged.needs, arranged.working, turns, filter.show) : null
  /* A module the record names by id only (a step's record): by its name where the Inbox has it. */
  const nameOfModule = (module: string): string =>
    [...read.items, ...read.elsewhere.flatMap((one) => one.items)].find((one) => one.module === module)?.by ?? read.muted.find((one) => one.id === module)?.name ?? nameFromId(module)
  const muted = read.muted
  /* "Needs you only" is what emptied it: the same Inbox, shown whole, would have rows. */
  const hiddenByFilter = nothing && filter.show === 'needs' && !isNothing(arrange(read, { ...filter, show: 'all' }))
  const moreElsewhere = filter.where === 'here' && read.items.some((one) => !one.here && !one.project && (filter.show === 'all' || one.state === 'attention'))

  return (
    <>
      {arranged.elsewhere ? (
        <button
          type="button"
          data-elsewhere={arranged.elsewhere}
          title="Show all projects"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 mx-1.5 mt-1 w-fit max-w-full shrink-0 rounded-sm text-left text-[11px] underline underline-offset-2 outline-none focus-visible:ring-[3px]"
          onClick={() => onFilter({ ...filter, where: 'everywhere' })}
        >
          {elsewhereWords(arranged.elsewhere)}
        </button>
      ) : null}
      {untracked ? (
        <div className="text-muted-foreground flex items-center gap-1.5 px-2 py-1 text-[11px]" data-untracked="" role="status">
          <span className="min-w-0 truncate">Not tracked: {untracked.label}</span>
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-[11px]"
            onClick={() => void after(api.undo(untracked.key, untracked.project), 'done').then(() => setUntracked(null))}
            data-undo-untrack=""
          >
            {UNDO_WORDS}
          </Button>
        </div>
      ) : null}
      {dismissed ? (
        <div className="text-muted-foreground flex items-center gap-1.5 px-2 py-1 text-[11px]" data-dismissed="" role="status">
          <span className="min-w-0 truncate">{dismissed.said}</span>
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-[11px]"
            onClick={() => {
              setDismissed(null)
              void after(api.undo(dismissed.key, dismissed.project), 'done')
            }}
            data-undo-dismiss=""
          >
            {UNDO_WORDS}
          </Button>
        </div>
      ) : null}
      {nothing && !groups ? (
        <Empty data-empty="" className="py-6 md:p-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon aria-hidden />
            </EmptyMedia>
            <EmptyTitle className="text-base">{nothingTitle(filter.where)}</EmptyTitle>
            <EmptyDescription>{emptyWords({ filter, hiddenByFilter, moreElsewhere })}</EmptyDescription>
          </EmptyHeader>
          {hiddenByFilter || moreElsewhere ? (
            <EmptyContent className="flex-row justify-center">
              {hiddenByFilter ? (
                <Button size="sm" variant="outline" onClick={() => onFilter({ ...filter, show: 'all' })}>
                  Show everything
                </Button>
              ) : null}
              {moreElsewhere ? (
                <Button size="sm" variant="outline" onClick={() => onFilter({ ...filter, where: 'project' })}>
                  Show this project
                </Button>
              ) : null}
            </EmptyContent>
          ) : null}
        </Empty>
      ) : null}

      {groups ? (
        TURN_GROUPS.map((turn) => {
          const items = turn === 'needs' ? groups.needs : turn === 'agent' ? groups.agent : []
          const steps = groups.steps[turn]
          /* Needs you is always drawn: that nothing does is the news. The others only with something in them. */
          if (turn !== 'needs' && items.length + steps.length === 0) return null
          return (
            <section key={turn} aria-label={TURN_WORDS[turn].toLowerCase()} data-section={turn === 'needs' ? 'needs' : turn}>
              <SectionHeading count={(turn === 'needs' ? countOf(items) : items.length) + steps.length}>{TURN_WORDS[turn]}</SectionHeading>
              {items.length + steps.length ? (
                <ul>
                  {folded(items)}
                  {steps.map((step) => (
                    <StepRow key={stepKey(step)} step={step} turn={turn} now={now} open={openRow === stepKey(step)} onToggle={(on) => onRow(on ? stepKey(step) : null)} />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground px-2 py-1 text-xs" data-nothing-needs="">
                  {NOTHING_NEEDS_YOU}
                </p>
              )}
            </section>
          )
        })
      ) : (
        <>
          {arranged.needs.length ? (
            <section aria-label="needs you" data-section="needs">
              <SectionHeading count={countOf(arranged.needs)}>Needs you</SectionHeading>
              <ul>{folded(arranged.needs)}</ul>
            </section>
          ) : null}
          {arranged.working.length ? (
            <section aria-label="working" data-section="working">
              <SectionHeading count={arranged.working.length}>Working</SectionHeading>
              <ul>{folded(arranged.working)}</ul>
            </section>
          ) : null}
        </>
      )}
      {arranged.project.length ? (
        <section aria-label="this project" data-section="project">
          <SectionHeading count={arranged.project.length}>{PROJECT_GROUP}</SectionHeading>
          <ul>{folded(arranged.project)}</ul>
        </section>
      ) : null}
      {offers.length || finishedRows.length ? (
        /* Under everything that needs the person, folded into one line: history out of the way, never stacked above the project's items. */
        <section aria-label="finished" data-section="finished" data-open={heldFinished ? 'true' : 'false'}>
          {offers.length ? <ul>{folded(offers)}</ul> : null}
          {finishedRows.length ? (
          <h3 className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 px-1 pt-2 pb-0.5 text-[11px]">
            <button
              type="button"
              aria-expanded={heldFinished !== null}
              title={FINISHED_FOLD_TITLE}
              data-finished-fold=""
              className="hover:text-foreground focus-visible:ring-ring/50 flex items-center gap-1 rounded-sm px-0.5 outline-none focus-visible:ring-[3px]"
              onClick={unfoldFinished}
            >
              {heldFinished ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              {finishedFoldWords(finishedRows.length)}
            </button>
            {seenAllReaches(arranged.finished) ? (
              <button
                type="button"
                className="hover:text-foreground ml-auto"
                onClick={() => void after(api.act({ do: 'seen-all', scope: scopeOf(filter.where) }), 'done')}
              >
                {seenAllWords(arranged.finished)}
              </button>
            ) : null}
          </h3>
          ) : null}
          {heldFinished && finishedRows.length ? <ul>{folded(finishedRows)}</ul> : null}
        </section>
      ) : null}

      {groups && turns && filter.show === 'all' ? (
        <Today host={host} api={api} steps={turns} where={filter.where} rev={read.rev} now={now} mine={mine} nameOf={nameOfModule} openRow={openRow} onRow={onRow} />
      ) : null}

      {filter.show === 'all' && (board.board || board.trouble) ? (
        <Notices
          key={board.board ? 'read' : 'unread'}
          board={board}
          where={filter.where}
          names={names}
          now={now}
          mine={mine}
          openRow={openRow}
          onRow={onRow}
          drafts={drafts}
          api={api}
          onEverything={() => onFilter({ ...filter, where: 'project' })}
        />
      ) : null}

      {filter.show === 'all' ? (
        <Earlier read={read} seen={arranged.seen.map((one) => one.item)} where={filter.where} api={api} now={now} mine={mine} openRow={openRow} onRow={onRow} after={after} setSaid={setSaid} onDismiss={(item) => dismiss([item])} />
      ) : null}

      {muted.length ? (
        <Collapsible open={mutedOpen} onOpenChange={setMutedOpen} asChild>
          <section aria-label="muted modules" data-muted={muted.length}>
            <h3 className="px-1 pt-2 pb-0.5">
              <CollapsibleTrigger className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex w-full items-center gap-1 rounded-sm px-0.5 text-[11px] outline-none focus-visible:ring-[3px]">
                {mutedOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                <BellOff className="size-3" aria-hidden />
                {mutedWords(muted.length)}
              </CollapsibleTrigger>
            </h3>
            <CollapsibleContent asChild>
              <ul>
                {muted.map((one) => (
                  <li key={one.id} data-muted-module={one.id} className="flex items-center gap-2 px-2 py-0.5 text-xs">
                    <span className="min-w-0 flex-1 truncate">{one.name}</span>
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground text-[11px] underline underline-offset-2"
                      aria-label={`show ${one.name} in the Inbox again`}
                      onClick={() => void after(api.use(one.id, true), 'done')}
                    >
                      Show again
                    </button>
                  </li>
                ))}
              </ul>
            </CollapsibleContent>
          </section>
        </Collapsible>
      ) : null}
    </>
  )
}

/** Earlier: collapsed; what finished and was seen, then the log of what closed, a page at a time. */
function Earlier({
  read,
  seen,
  where,
  api,
  now,
  mine,
  openRow,
  onRow,
  after,
  setSaid,
  onDismiss,
}: {
  read: InboxReadResult
  seen: InboxItem[]
  where: Filter['where']
  api: InboxApi
  now: number
  mine: string | null
  openRow: string | null
  onRow(key: string | null): void
  after: After
  setSaid(said: string | null): void
  onDismiss(item: InboxItem): void
}) {
  const scope = scopeOf(where)
  const [open, setOpen] = useState(false)
  const [log, setLog] = useState<InboxLogResult | null>(null)
  const [more, setMore] = useState(false)

  /* The first page whenever it is opened, and again when the record or the kehikko shown changes. */
  useEffect(() => {
    if (!open) return
    let live = true
    api.log(scope, 0, PAGE).then(
      (got) => {
        if (live) setLog(got)
      },
      (error: unknown) => {
        if (live) setSaid(sentence(error))
      },
    )
    return () => {
      live = false
    }
  }, [open, scope, read.rev, api, setSaid])

  const loadMore = () => {
    if (!log || more) return
    setMore(true)
    api.log(scope, log.rows.length, PAGE).then(
      (got) => {
        setMore(false)
        setLog((was) => (was ? { rows: [...was.rows, ...got.rows], more: got.more, total: got.total } : got))
      },
      (error: unknown) => {
        setMore(false)
        setSaid(sentence(error))
      },
    )
  }

  const total = (log?.total ?? read.earlier) + seen.length
  if (total === 0) return null

  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <section aria-label="earlier" data-section="earlier">
        <h3 className="px-1 pt-2 pb-0.5">
          <CollapsibleTrigger className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex w-full items-center gap-1 rounded-sm px-0.5 text-[11px] font-medium tracking-wide uppercase outline-none focus-visible:ring-[3px]">
            {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            {earlierWords(where)}
            <span className="font-normal tabular-nums normal-case">{total}</span>
          </CollapsibleTrigger>
        </h3>
        <CollapsibleContent asChild>
          <div>
            <ul data-earlier="">
              {seen.map((item) => (
                <Row
                  key={`seen:${keyOf(item)}`}
                  rowKey={`seen:${keyOf(item)}`}
                  mark={<Ring label="finished, seen" />}
                  by={item.by}
                  {...(item.icon ? { icon: item.icon } : {})}
                  state="finished, seen"
                  label={messageSaid(item)}
                  {...(item.detail ? { detail: item.detail } : {})}
                  place={placeOf(item, undefined, mine)}
                  at={timeOf(now, item.entered)}
                  quiet={quietWords(item, now)}
                  heard={heardWords(item, now)}
                  dim
                  open={openRow === `seen:${keyOf(item)}`}
                  onToggle={(on) => onRow(on ? `seen:${keyOf(item)}` : null)}
                  acts={[{ icon: 'dismiss', label: `dismiss ${item.label}`, title: 'Dismiss — it returns only if it changes', words: 'Dismiss', run: () => onDismiss(item) }]}
                />
              ))}
              {log === null ? (
                <li className="text-muted-foreground px-2 py-1 text-[11px]">Reading…</li>
              ) : log.rows.length === 0 && seen.length === 0 ? (
                <li className="text-muted-foreground px-2 py-1 text-[11px]">{where === 'here' ? 'Nothing earlier on this kehikko.' : 'Nothing earlier.'}</li>
              ) : (
                log.rows.map((one) => (
                  <Row
                    key={one.key}
                    rowKey={`log:${one.key}`}
                    mark={<Ring label={one.what} />}
                    by={one.by}
                    {...(one.icon ? { icon: one.icon } : {})}
                    state={one.what}
                    label={one.label}
                    place={placeOf(one, undefined, mine)}
                    at={timeOf(now, one.at)}
                    urgent={one.priority === 'urgent'}
                    dim
                    open={openRow === `log:${one.key}`}
                    onToggle={(on) => onRow(on ? `log:${one.key}` : null)}
                    acts={[
                      {
                        icon: 'dismiss',
                        label: `forget ${one.label}`,
                        title: 'Forget — remove it from the log',
                        words: 'Forget',
                        run: () => void after(api.act({ do: 'forget', keys: [{ module: one.module, id: one.id }], scope }), 'done'),
                      },
                    ]}
                  />
                ))
              )}
              {log?.more ? (
                <li className="px-1.5 py-0.5">
                  <button type="button" className="text-muted-foreground hover:text-foreground text-[11px] underline underline-offset-2" onClick={loadMore}>
                    {more ? 'Reading…' : `show ${Math.min(PAGE, log.total - log.rows.length)} more`}
                  </button>
                </li>
              ) : null}
            </ul>
            {log && log.total > 0 ? (
              <div className="px-2 py-1">
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground text-[11px]"
                  title="Remove from the log what is shown here — what is open is not touched"
                  onClick={() => void after(api.act({ do: 'forget', scope }), 'done')}
                >
                  {forgetWords(where)}
                </button>
              </div>
            ) : null}
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

/** The page's own height, as the person resizes the container. Null until measured. */
function useHeight(element: React.RefObject<HTMLElement | null>): number | null {
  const [height, setHeight] = useState<number | null>(null)
  useLayoutEffect(() => {
    const at = element.current
    if (!at || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect || (rect.width === 0 && rect.height === 0)) return
      setHeight(Math.round(rect.height))
    })
    watch.observe(at)
    return () => watch.disconnect()
  }, [element])
  return height
}
