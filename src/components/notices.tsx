import { BellOff, ChevronDown, ChevronRight, Megaphone, MessageCircleQuestion, Pin, UserRound, Users } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { LIMITS, NOTICE_LIMITS, type InboxItem, type InboxNotice, type InboxNoticeAct, type InboxNoticesResult } from 'kehikot-module-protocol'
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, Textarea, cn } from 'kehikot-module-protocol/client/ui'

import { exactTime, type Where } from '../inbox.ts'
import {
  CHANGED_SAID,
  DECLINE_TITLE,
  END_TITLE,
  KEEP_TITLE,
  LENGTHS,
  LOOK_WORDS,
  NO_DRAFT,
  OFF_TITLE,
  STALE_SAID,
  STALE_SHORT,
  aboutLines,
  endedWords,
  fromSaid,
  isOffWords,
  leftWordsOf,
  lookOf,
  mayKeep,
  moduleOf,
  noticeCount,
  noticePlace,
  noticeTip,
  noticesWhere,
  offSaid,
  offWords,
  placesOf,
  preview,
  readsAs,
  sessionOf,
  sharedAt,
  sharingOf,
  sharingSaid,
  sharingWho,
  shownNotices,
  spaceNames,
  toSaid,
  untilOf,
  whoOf,
  written,
  type Draft,
  type NoticeLook,
  type Said,
  type SpaceNames,
} from '../notices.ts'
import { isNoBoard, sentence, type InboxApi } from '../wire/inbox-api.ts'
import { ATTENTION, Row, SectionDismiss } from './parts'
import { NativeSelect, NativeSelectOption } from './ui/native-select'

/**
 * The project's notice board (protocol 2.114.0): read by anybody who opens the section, acted on by the
 * person's presses alone. Every string is TEXT. Opening a notice is all a press on its row does; each act is
 * a button of its own, called straight from its press. Nothing here makes a sound or counts as needing the
 * person, and nothing already drawn moves when the board changes but the rows themselves.
 */

/* ---- reading it ---- */

export interface Board {
  /** The board of the open project; null before it is read, and on a host that has none. */
  board: InboxNoticesResult | null
  trouble: string | null
  /** The project it is of: what is written for one is never posted in another. */
  project: string | null
  /** Read it again: after an act. */
  again(): void
}

/** The board, read when the record changes (`rev`: the host moves it with the board), when the page is shown again (`shownAt`) and after an act: never on a timer, and no more once a host has none. */
export function useBoard(api: InboxApi, on: boolean, project: string | null, rev: number | null, shownAt = 0): Board {
  const [got, setGot] = useState<{ project: string | null; board: InboxNoticesResult } | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const none = useRef(false)
  const asked = useRef(0)
  const again = useCallback(() => {
    if (!on || none.current) return
    const mine = ++asked.current
    api.notices().then(
      (board) => {
        if (mine !== asked.current) return
        setGot({ project, board })
        setTrouble(null)
      },
      (error: unknown) => {
        if (mine !== asked.current) return
        if (isNoBoard(error)) none.current = true
        else setTrouble(sentence(error))
      },
    )
  }, [api, on, project])
  useEffect(() => {
    if (rev !== null) again()
  }, [again, rev, shownAt])
  return { board: got && got.project === project ? got.board : null, trouble, project, again }
}

/* ---- one notice ---- */

const LOOK_ICON = { stands: Megaphone, asks: MessageCircleQuestion, kept: Pin, yours: UserRound } as const

/** What a notice is: a shape of its own for each, named in words; only one that asks takes the attention colour. */
function NoticeMark({ look, stale }: { look: NoticeLook; stale?: boolean }) {
  const Icon = LOOK_ICON[look]
  return (
    <span role="img" aria-label={`${LOOK_WORDS[look]}${stale ? `, ${STALE_SHORT}` : ''}`} data-notice-mark={look} className="inline-flex shrink-0">
      <Icon className={cn('size-3', look === 'asks' ? ATTENTION : 'text-muted-foreground')} aria-hidden />
    </span>
  )
}

/** How many notices stand, where one line is all there is. */
export function NoticeCount({ count }: { count: number }) {
  return (
    <span role="img" aria-label={noticeCount(count)} title={noticeCount(count)} data-notice-count={count} className="text-muted-foreground inline-flex shrink-0 items-center gap-0.5 tabular-nums">
      <Megaphone className="size-3" aria-hidden />
      {count}
    </span>
  )
}

/** A notice's own words, and what the host says of it: the same for one that stands, one that asks to be kept and one being written. */
function Words({ notice, names, now }: { notice: Said; names: SpaceNames; now: number }) {
  return (
    <>
      <p data-notice-text="" className="border-border max-h-48 overflow-y-auto border-l-2 pl-2 break-words whitespace-pre-wrap">
        {notice.text}
      </p>
      <div className="text-muted-foreground flex flex-col gap-0.5 text-[11px] break-words">
        {aboutLines(notice.about, names).map(({ what, said }) => (
          <p key={what} data-notice-about={what}>
            {what}: {said}
          </p>
        ))}
        <p data-notice-to="">For {toSaid(notice, names)}.</p>
        <p data-notice-until="">{untilOf(notice, now).whole}</p>
      </div>
    </>
  )
}

/** What a notice's open body does for the person: each called from a press, its answer said beside it. */
export interface NoticeActs {
  act(act: { do: InboxNoticeAct; id: number; rev?: number }): Promise<{ outcome: string; why: string }>
  reply(id: number, body: string): Promise<{ outcome: string; why: string }>
  /** Turn its module's notices off. Absent in a proposal's row. */
  off?(module: string): Promise<{ outcome: string; why: string }>
  again(): void
}

/** The Notices section's X: ending, for every session, each notice shown — what a row's "End now" does. */
export const endAllWords = (count: number): string => `End all ${count} in Notices`

/**
 * The whole of a notice, and what the person may do with it. What is kept is what they READ: the words are
 * held as they were when they were opened, Keep and Decline name the `rev` they were read at, and one that
 * says something else meanwhile says so and takes neither until it is looked at again.
 */
export function NoticeBody({
  notice: live,
  names,
  now,
  acts,
  isOff = false,
  proposal = false,
  drafts,
  draftAs,
}: {
  notice: InboxNotice
  names: SpaceNames
  now: number
  acts: NoticeActs
  isOff?: boolean
  /** The Inbox's own item of it: Keep and Decline, and nothing else. */
  proposal?: boolean
  drafts: Map<string, string>
  draftAs: string
}) {
  const [read, setRead] = useState(live)
  const changed = readsAs(read) !== readsAs(live)
  const notice = changed ? read : live
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [replying, setReplying] = useState(() => drafts.has(draftAs))
  const who = whoOf(notice)
  const module = moduleOf(notice)

  const run = (press: Promise<{ outcome: string; why: string }>, taken: string, done: string | null = null, then?: () => void) => {
    setBusy(true)
    setSaid(null)
    press.then(
      (got) => {
        setBusy(false)
        if (got.outcome === taken) {
          setSaid(done)
          then?.()
        } else setSaid(got.outcome === 'changed' ? `${CHANGED_SAID} Nothing was done.` : got.why || 'Kehikot did not do that.')
        acts.again()
      },
      (error: unknown) => {
        setBusy(false)
        setSaid(sentence(error))
      },
    )
  }
  const button = 'h-6 max-w-full truncate px-2 text-[11px]'

  return (
    <div data-notice={live.id} className="flex min-w-0 flex-col gap-1">
      <Words notice={notice} names={names} now={now} />
      {proposal ? (
        <p className="text-muted-foreground text-[11px] break-words" data-notice-from="">
          {`From ${fromSaid(notice)}, posted ${exactTime(Date.parse(notice.at))}`}
          {notice.stale ? `; ${STALE_SAID}` : ''}
        </p>
      ) : null}
      {isOff ? <p className="text-muted-foreground text-[11px]">{offSaid(who)}</p> : null}
      {changed ? (
        <p role="status" data-notice-changed="" className={cn('flex flex-wrap items-center gap-1 text-[11px]', ATTENTION)}>
          {CHANGED_SAID}
          <Button type="button" size="sm" variant="outline" className={button} onClick={() => (setRead(live), setSaid(null))}>
            Show what it says now
          </Button>
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1" data-notice-acts="">
        {mayKeep(notice) ? (
          <Button type="button" size="sm" variant={notice.wants ? 'default' : 'outline'} title={KEEP_TITLE} disabled={busy || changed} className={button} onClick={() => run(acts.act({ do: 'keep', id: notice.id, rev: notice.rev }), 'done')}>
            Keep
          </Button>
        ) : null}
        {notice.wants ? (
          <Button type="button" size="sm" variant="outline" title={DECLINE_TITLE} disabled={busy || changed} className={button} onClick={() => run(acts.act({ do: 'decline', id: notice.id, rev: notice.rev }), 'done')}>
            Decline
          </Button>
        ) : null}
        {!proposal && notice.replies ? (
          <Button type="button" size="sm" variant="ghost" aria-expanded={replying} title={`Write to the session that posted it. The notice stays`} className={button} onClick={() => setReplying(!replying)}>
            Reply
          </Button>
        ) : null}
        {!proposal ? (
          <Button type="button" size="sm" variant="ghost" title={END_TITLE} disabled={busy} className={button} onClick={() => run(acts.act({ do: 'end', id: notice.id }), 'done')}>
            End now
          </Button>
        ) : null}
        {!proposal && module && acts.off && !isOff ? (
          <Button type="button" size="sm" variant="ghost" title={OFF_TITLE} disabled={busy} className={cn(button, 'text-muted-foreground')} onClick={() => run(acts.off!(module), 'done')}>
            {offWords(who)}
          </Button>
        ) : null}
      </div>
      {!proposal && replying && notice.replies ? (
        <ReplyForm
          to={who}
          busy={busy}
          draft={drafts.get(draftAs) ?? ''}
          onDraft={(text) => (text ? drafts.set(draftAs, text) : drafts.delete(draftAs))}
          onSend={(body) =>
            run(acts.reply(notice.id, body), 'sent', `Sent to ${who}.`, () => {
              drafts.delete(draftAs)
              setReplying(false)
            })
          }
        />
      ) : null}
      {said !== null ? (
        <p role="status" data-notice-said="" className="text-[11px] break-words">
          {said}
        </p>
      ) : null}
    </div>
  )
}

function ReplyForm({ to, busy, draft, onDraft, onSend }: { to: string; busy: boolean; draft: string; onDraft(text: string): void; onSend(body: string): void }) {
  const [text, setText] = useState(draft)
  const send = () => {
    const body = text.trim()
    if (body && !busy) onSend(body)
  }
  return (
    <form
      className="flex min-w-0 items-end gap-1"
      data-notice-reply=""
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <Textarea
        rows={1}
        value={text}
        maxLength={LIMITS.MESSAGE_BODY}
        onChange={(event) => {
          setText(event.target.value)
          onDraft(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            send()
          }
        }}
        placeholder={`Reply to ${to}…`}
        aria-label={`Reply to ${to}`}
        className="min-h-6 flex-1 resize-none rounded-sm px-1.5 py-0.5 text-xs md:text-xs"
      />
      <Button type="submit" size="sm" className="h-6 shrink-0 px-2 text-[11px]" disabled={busy || !text.trim()}>
        Send
      </Button>
    </form>
  )
}

const actsOf = (api: InboxApi, again: () => void, project?: number): NoticeActs => ({
  act: (act) => api.noticeAct(act, project),
  reply: (id, body) => api.noticeReply(id, body, project),
  again,
})

/* ---- an Inbox item that is a proposal ---- */

/**
 * A notice its author asks to keep, in its Inbox row: the whole text with Keep and Decline. Its text is the
 * board's, as an item's label may cut it; without it there is nothing to keep. Another project's board is
 * read as the row opens, and after a press: a read, and only then.
 */
export function Proposal({ item, project, api, mine, names, now, drafts }: { item: InboxItem; project?: number; api: InboxApi; mine: Board; names: SpaceNames; now: number; drafts: Map<string, string> }) {
  const asked = item.notice!
  const [theirs, setTheirs] = useState<{ board: InboxNoticesResult | null; why: string | null } | null>(null)
  const other = project !== undefined
  const readTheirs = useCallback(() => {
    if (project === undefined) return
    api.notices(project).then(
      (board) => setTheirs({ board, why: null }),
      (error: unknown) => setTheirs({ board: null, why: sentence(error) }),
    )
  }, [api, project])
  useEffect(readTheirs, [readTheirs, asked.id, asked.rev])
  const board = other ? (theirs?.board ?? null) : mine.board
  const why = other ? (theirs?.why ?? null) : mine.trouble
  const again = other ? readTheirs : mine.again
  const notice = board?.notices.find((one) => one.id === asked.id)
  if (notice) {
    const own = other ? spaceNames(placesOf(null, board)) : names
    return <NoticeBody key={`${project ?? ''}:${asked.id}:${asked.rev}`} notice={notice} names={own} now={now} acts={actsOf(api, again, project)} proposal drafts={drafts} draftAs="" />
  }
  return (
    <div className="flex min-w-0 flex-col gap-1" data-notice-unread="">
      <p className="break-words whitespace-pre-wrap">{item.label}</p>
      <p className="text-muted-foreground flex flex-wrap items-center gap-1 text-[11px]">
        {board ? 'It is no longer on the notice board.' : why ? `The whole notice could not be read: ${why}` : 'Reading the notice…'}
        {why ? (
          <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={again}>
            Read again
          </Button>
        ) : null}
      </p>
    </div>
  )
}

/* ---- the section ---- */

export function Notices({
  board: { board, trouble, project, again },
  where,
  names,
  now,
  mine,
  openRow,
  onRow,
  drafts,
  api,
  onEverything,
}: {
  board: Board
  where: Where
  names: SpaceNames
  now: number
  mine: string | null
  openRow: string | null
  onRow(key: string | null): void
  drafts: Map<string, string>
  api: InboxApi
  /** Show this whole project: what "This kehikko" leaves out. */
  onEverything(): void
}) {
  /* Open when there was something to read as it was first drawn; from then on it is the person's to open
     and close, so that a notice that arrives opens nothing under what they read. */
  const [open, setOpen] = useState(() => (board?.notices.length ?? 0) > 0)
  const [writing, setWriting] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  if (!board) {
    return trouble ? (
      <section aria-label="notices" data-section="notices">
        <p role="alert" data-notices-trouble="" className="text-muted-foreground flex flex-wrap items-center gap-1 px-1.5 pt-2 text-[11px]">
          {trouble}
          <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={again}>
            Read again
          </Button>
        </p>
      </section>
    ) : null
  }
  const { shown, left } = shownNotices(board.notices, where)
  const sharing = sharingOf(board.overlaps)
  const off = new Set(board.off.map((one) => one.id))
  const acts: NoticeActs = { ...actsOf(api, again), off: (module) => api.noticeUse(module, false) }
  const use = (module: string) =>
    void api.noticeUse(module, true).then(
      (got) => {
        setSaid(got.outcome === 'done' ? null : got.why || 'Kehikot did not do that.')
        again()
      },
      (error: unknown) => setSaid(sentence(error)),
    )
  const muted = 'text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 rounded-sm outline-none focus-visible:ring-[3px]'

  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <section aria-label="notices" data-section="notices">
        <h3 className="flex min-w-0 items-center gap-1 px-1 pt-2 pb-0.5">
          <CollapsibleTrigger className={cn(muted, 'flex min-w-0 flex-1 items-center gap-1 px-0.5 text-[11px] font-medium tracking-wide uppercase')}>
            {open ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0" />}
            <span className="min-w-0 truncate">
              Notices<span className="sr-only @min-[19rem]/container:not-sr-only">{noticesWhere(where)}</span>
            </span>
            <span className="shrink-0 font-normal tabular-nums normal-case" data-notices-count="">
              {shown.length}
              {sharing.length ? <span className="sr-only @min-[15rem]/container:not-sr-only">{` · ${sharing.length} shared`}</span> : null}
            </span>
          </CollapsibleTrigger>
          {shown.length ? (
            /* The section's X, as every section has: a notice has no dismiss, so it is what each row's "End now" does, for the notices shown. */
            <SectionDismiss
              words={endAllWords(shown.length)}
              run={() =>
                void Promise.all(shown.map((notice) => acts.act({ do: 'end', id: notice.id }))).then(
                  () => again(),
                  (error: unknown) => (setSaid(sentence(error)), again()),
                )
              }
            />
          ) : null}
          <button
            type="button"
            aria-expanded={writing && open}
            title="Write a notice: every agent session in this project is told it until it ends"
            data-notice-write=""
            className={cn(muted, 'shrink-0 px-0.5 text-[11px]')}
            onClick={() => {
              setWriting(!(writing && open))
              setOpen(true)
            }}
          >
            Write one
          </button>
        </h3>
        <CollapsibleContent asChild>
          <div>
            {writing ? <WriteForm api={api} names={names} now={now} drafts={drafts} draftAs={`notice-write\u0001${project ?? ''}`} onClose={() => setWriting(false)} onPosted={again} /> : null}
            {shown.length ? (
              <ul data-notices="">
                {shown.map((notice) => {
                  const key = `notice:${notice.id}`
                  const look = lookOf(notice)
                  const until = untilOf(notice, now)
                  const posted = exactTime(Date.parse(notice.at))
                  const module = moduleOf(notice)
                  return (
                    <Row
                      key={key}
                      rowKey={key}
                      mark={<NoticeMark look={look} stale={notice.stale} />}
                      by={whoOf(notice)}
                      {...(notice.icon ? { icon: notice.icon } : {})}
                      state={[LOOK_WORDS[look], sessionOf(notice)].filter(Boolean).join(', ')}
                      label={notice.text}
                      place={noticePlace(notice, mine)}
                      at={{ short: until.short, long: until.long, iso: notice.until ?? '', exact: posted && `posted ${posted}`, title: until.whole }}
                      tip={noticeTip(notice, names, now)}
                      quiet={notice.stale ? STALE_SAID : null}
                      quietShort={STALE_SHORT}
                      dim={module !== null && off.has(module)}
                      open={openRow === key}
                      onToggle={(on) => onRow(on ? key : null)}
                      asksLabel
                    >
                      <NoticeBody notice={notice} names={names} now={now} acts={acts} isOff={module !== null && off.has(module)} drafts={drafts} draftAs={`notice-reply\u0001${notice.id}`} />
                    </Row>
                  )
                })}
              </ul>
            ) : (
              <p className="text-muted-foreground px-2 py-1 text-[11px]">{left ? 'No notices for this kehikko.' : 'No notices. Agents post here what others should work around.'}</p>
            )}
            {left ? (
              <button type="button" data-notices-left={left} className={cn(muted, 'mx-2 text-[11px] underline underline-offset-2')} title="Show this project" onClick={onEverything}>
                {leftWordsOf(left)}
              </button>
            ) : null}
            {sharing.length ? (
              <div data-overlaps="" className="pt-1">
                <h4 className="text-muted-foreground px-2 text-[11px]">Seen by Kehikot now</h4>
                <ul>
                  {sharing.map((one) => (
                    <li key={one.key} data-overlap={one.kind} className="flex min-w-0 items-start gap-1.5 px-2 py-0.5 text-xs" title={one.at}>
                      <Users className="text-muted-foreground mt-0.5 size-3 shrink-0" aria-hidden />
                      <span className="min-w-0 break-words">
                        {sharingSaid(one)}, {sharedAt(one, names)}: <span className="text-muted-foreground">{sharingWho(one)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {board.off.length ? (
              <ul data-notices-off={board.off.length} className="pt-1">
                {board.off.map((one) => (
                  <li key={one.id} data-notices-off-module={one.id} className="text-muted-foreground flex min-w-0 items-center gap-1.5 px-2 py-0.5 text-[11px]">
                    <BellOff className="size-3 shrink-0" aria-hidden />
                    <span className="min-w-0 flex-1 truncate" title={isOffWords(one.name)}>
                      {isOffWords(one.name)}
                    </span>
                    <button type="button" className={cn(muted, 'shrink-0 underline underline-offset-2')} aria-label={`turn notices from ${one.name} on again`} onClick={() => use(one.id)}>
                      Turn on
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {board.ended ? <p className="text-muted-foreground px-2 pt-1 text-[11px]">{endedWords(board.ended)}</p> : null}
            {said ?? trouble ? (
              <p role="status" data-notices-said="" className="px-2 text-[11px] break-words">
                {said ?? trouble}
              </p>
            ) : null}
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

/* ---- writing one ---- */

const draftOf = (kept: string | undefined): Draft => {
  try {
    return { ...NO_DRAFT, ...(JSON.parse(kept ?? '{}') as Partial<Draft>) }
  } catch {
    return NO_DRAFT
  }
}

const FIELD = 'border-input focus-visible:border-ring focus-visible:ring-ring/50 h-7 w-full min-w-0 rounded-md border bg-transparent px-2 py-0.5 text-xs outline-none focus-visible:ring-[3px]'

/** The person's own notice: what it says, what it is about, how long; and exactly what the sessions are told, before it is posted. Posted by its button alone. */
function WriteForm({ api, names, now, drafts, draftAs, onClose, onPosted }: { api: InboxApi; names: SpaceNames; now: number; drafts: Map<string, string>; draftAs: string; onClose(): void; onPosted(): void }) {
  const [draft, setDraft] = useState(() => draftOf(drafts.get(draftAs)))
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [more, setMore] = useState(() => Boolean(draft.paths || draft.refs || draft.branch))
  const set = (over: Partial<Draft>) => {
    const next = { ...draft, ...over }
    setDraft(next)
    setSaid(null)
    drafts.set(draftAs, JSON.stringify(next))
  }
  const post = written(draft)
  const send = () => {
    if (busy || !post?.ok) return
    setBusy(true)
    setSaid(null)
    api.noticeWrite(post.params).then(
      (got) => {
        setBusy(false)
        if (got.outcome !== 'posted') {
          setSaid(`Not posted: ${got.why || 'Kehikot did not take it.'}`)
          return
        }
        drafts.delete(draftAs)
        onPosted()
        onClose()
      },
      (error: unknown) => {
        setBusy(false)
        setSaid(`Not posted: ${sentence(error)}`)
      },
    )
  }
  const field = (at: 'paths' | 'refs' | 'branch', label: string, hint: string) => (
    <label className="text-muted-foreground flex min-w-0 flex-col gap-0.5 text-[11px]">
      {label}
      <input className={cn(FIELD, 'text-foreground')} value={draft[at]} placeholder={hint} autoComplete="off" spellCheck={false} onChange={(event) => set({ [at]: event.target.value })} />
    </label>
  )
  return (
    <form data-notice-form="" aria-label="Write a notice" className="bg-muted/40 mx-1 mb-1 flex min-w-0 flex-col gap-1.5 rounded-md border p-2 text-xs" onSubmit={(event) => event.preventDefault()}>
      <Textarea
        rows={2}
        value={draft.text}
        onChange={(event) => set({ text: event.target.value })}
        placeholder="What is true now, for every agent session here…"
        aria-label="What the notice says"
        className="min-h-12 resize-y rounded-sm px-1.5 py-1 text-xs md:text-xs"
      />
      {more ? (
        <div className="grid min-w-0 gap-1.5 @min-[24rem]/container:grid-cols-3">
          {field('paths', 'Files', 'server/auth/**')}
          {field('refs', 'Changes or issues', '!12, owner/repo#7')}
          {field('branch', 'Branch', 'feat/login')}
        </div>
      ) : (
        <button type="button" className="text-muted-foreground hover:text-foreground w-fit text-[11px] underline underline-offset-2" onClick={() => setMore(true)}>
          Say what it is about (optional)
        </button>
      )}
      <label className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11px]">
        <span className="shrink-0">Stands for</span>
        <NativeSelect aria-label="How long it stands" value={draft.length} onChange={(event) => set({ length: event.target.value })}>
          {LENGTHS.map((one) => (
            <NativeSelectOption key={one.id} value={one.id}>
              {one.words}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </label>
      {post?.ok ? (
        <div data-notice-preview="" className="flex min-w-0 flex-col gap-1">
          <p className="text-muted-foreground text-[11px]">What they are told, as from you:</p>
          <Words notice={preview(post.params, now)} names={names} now={now} />
        </div>
      ) : post ? (
        <p role="alert" data-notice-why="" className="text-[11px] break-words">
          {post.why}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1">
        <Button type="button" size="sm" className="h-6 px-2 text-[11px]" disabled={busy || !post?.ok} title="Posts it on this project’s notice board. It warns, and blocks nothing" onClick={send}>
          Post
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={onClose}>
          Cancel
        </Button>
        <span className={cn('ml-auto text-[11px] tabular-nums', draft.text.length > NOTICE_LIMITS.TEXT ? ATTENTION : 'text-muted-foreground')} aria-label={`${draft.text.length} of ${NOTICE_LIMITS.TEXT} characters`}>
          {draft.text.length}/{NOTICE_LIMITS.TEXT}
        </span>
      </div>
      {said !== null ? (
        <p role="alert" data-notice-said="" className="text-[11px] break-words">
          {said}
        </p>
      ) : null}
    </form>
  )
}
