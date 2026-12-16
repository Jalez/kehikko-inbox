import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { CONTENT_HOST, CONTENT_STEPS, CONTENT_STEP_RECORD, CONTENT_STEP_STATUS, NEWS_COALESCE_MS, NEWS_SAFETY_MS, NewsReader, type InboxLogRow } from 'kehikot-module-protocol'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from 'kehikot-module-protocol/client/ui'

import { Ring, Row, TurnMark } from '@/components/parts'
import { exactTime, placeOf, scopeOf, shortTime, type Where } from '@/inbox'
import { NOTHING_TODAY, TODAY_TITLE, TODAY_WORDS, startOfDay, stepAt, stepBy, stepKey, stepState, todayOf, type StepNow, type TodayRow, type Turn } from '@/turns'
import type { InboxApi } from '@/wire/inbox-api'
import { answersRecords, answersTurns, freshKept, readRecords, readTurns } from '@/wire/steps-api'
import { heardEpics, useMoved } from '@/wire/moved'
import type { Host } from '@/wire/use-kehikot'

/** What the epics and their titles move with (read whole again); what whose turn a step is moves with (read only the epics it names); what a step's record moves with. */
const PLAN_SOURCES = [CONTENT_STEPS, CONTENT_HOST]
const STATUS_SOURCES = [CONTENT_STEP_STATUS]
const RECORD_SOURCES = [CONTENT_STEP_RECORD]

/** Whether the browser shows the page: a hidden tab is not on screen, whatever the host says of its container. */
function useDocumentShown(): boolean {
  const [shown, setShown] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden')
  useEffect(() => {
    const changed = () => setShown(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])
  return shown
}

/** The epics news said moved since the last read: `all` for news of no one epic. */
interface Owed {
  all: boolean
  epics: Set<string>
}

/**
 * The open project's steps, by whose turn the host says each is (`steps.status`), or null: a host that
 * did not say it answers that, one that refused it, or before the first read. Never on a timer of its own, and
 * nothing of it is kept: it is the host's reading, drawn.
 *
 * Read whole on the greeting, in another project or epic, and when the epics or the plans move (`PLAN_SOURCES`).
 * Whose turn a step is moves on every agent's activity (`CONTENT_STEP_STATUS`), so that news is read through the
 * protocol's `NewsReader`: once per burst, never while the page is not on screen (once when it is shown again, if
 * news came meanwhile), and only for the epics the news names. Its safety read (`NEWS_SAFETY_MS`, while on screen)
 * is the one read with no news.
 */
export function useTurns(host: Host, where: Where): StepNow[] | null {
  const asks = host.where === 'hosted' && answersTurns(host.answers)
  /* Space: steps are still read per top-level space (`steps.status { epic }`), so a Space container reads its top-level
     space's steps until a step names its own space; with none open, the whole project. */
  const only = where === 'here' ? (host.epic ?? null) : null
  /* The epics and titles move only with the epics and the plans: kept until those do (`Kept`), and read whole then. */
  const planStamp = useMoved(host.context?.content, PLAN_SOURCES, host.projectPath)
  const kept = useMemo(() => freshKept(), [host.projectPath, only, planStamp])
  /* Whose turn moved, and in which epics: only NEWER news (`heardEpics`, #548), gathered until it is read. */
  const news = useRef<{ scope: string | null | undefined; known: Map<string, number>; owed: Owed; count: number }>({
    scope: host.projectPath,
    known: new Map(),
    owed: { all: false, epics: new Set() },
    count: 0,
  })
  if (news.current.scope !== host.projectPath) news.current = { scope: host.projectPath, known: new Map(), owed: { all: false, epics: new Set() }, count: 0 }
  const heard = heardEpics(news.current.known, host.context?.content, STATUS_SOURCES)
  if (heard.length) {
    for (const epic of heard) {
      if (epic === null) news.current.owed.all = true
      else news.current.owed.epics.add(epic)
    }
    news.current.count += 1
  }
  const shown = useDocumentShown()
  const visible = (host.visible ?? true) && shown

  const [steps, setSteps] = useState<StepNow[] | null>(null)
  /* Another project's steps are never drawn in this one, not even until the new ones are read. */
  useEffect(() => setSteps(null), [host.projectPath])
  /* Each whole read starts a new generation: what an older one brings back is not drawn. */
  const generation = useRef(0)
  /* One read of news at a time: news while one is out is read once when it lands, however much came (#548). */
  const reading = useRef<{ out: boolean; again: boolean }>({ out: false, again: false })
  const settled = () => {
    reading.current.out = false
    if (!reading.current.again) return
    reading.current.again = false
    readNews.current()
  }

  const readNews = useRef(() => {})
  const [reader] = useState(() => new NewsReader(() => readNews.current(), NEWS_COALESCE_MS, NEWS_SAFETY_MS))
  useEffect(() => () => reader.stop(), [reader])

  /* Whole: the greeting, another project or epic, the epics or the plans moved. */
  useEffect(() => {
    generation.current += 1
    news.current.owed = { all: false, epics: new Set() }
    /* What news said before this read is read with it: the next stamp is taken as read. */
    reader.reset()
    if (!asks) {
      setSteps(null)
      return
    }
    const mine = generation.current
    reading.current.out = true
    readTurns(host.request, only, kept)
      .then(
        (got) => mine === generation.current && setSteps(got),
        () => mine === generation.current && setSteps(null),
      )
      .finally(settled)
  }, [asks, host.request, host.projectPath, only, kept, reader])

  /* The epics the news named (all of them for news of none, or for the safety read), merged into what is drawn. */
  readNews.current = () => {
    if (!asks) return
    if (reading.current.out) {
      reading.current.again = true
      return
    }
    const owed = news.current.owed
    news.current.owed = { all: false, epics: new Set() }
    const whole = owed.all || owed.epics.size === 0
    if (only && !whole && !owed.epics.has(only)) return
    const among = whole || only ? null : [...owed.epics]
    const mine = generation.current
    reading.current.out = true
    readTurns(host.request, only, kept, among)
      .then(
        (got) => {
          if (mine !== generation.current) return
          if (!among) return setSteps(got)
          setSteps((was) => {
            if (!was) return got
            const order = kept.epics?.map((one) => one.slug) ?? []
            const others = was.filter((one) => !among.includes(one.epic))
            return [...others, ...got].sort((a, b) => order.indexOf(a.epic) - order.indexOf(b.epic))
          })
        },
        /* A read of a few epics that failed leaves what was drawn; a whole one is read as a host that does not answer. */
        () => mine === generation.current && !among && setSteps(null),
      )
      .finally(settled)
  }
  useEffect(() => {
    if (asks) reader.saw(`${host.projectPath ?? ''}\u0001${news.current.count}`, visible)
  }, [reader, asks, host.projectPath, news.current.count, visible])
  return steps
}

const timeOf = (now: number, at: number | null) => (at === null ? { short: '', exact: '', iso: '' } : { short: shortTime(now, at), exact: exactTime(at), iso: exactTime(at) && new Date(at).toISOString() })

/** One step in a group of now: its turn's mark, whose turn it is by name, its title, and why in its body. Read only: the step is moved where it is kept. */
export function StepRow({ step, turn, now, open, onToggle }: { step: StepNow; turn: Turn; now: number; open: boolean; onToggle(open: boolean): void }) {
  return (
    <Row
      rowKey={stepKey(step)}
      mark={<TurnMark turn={turn} />}
      by={stepBy(step)}
      state={stepState(step, turn)}
      label={step.decision ? step.decision.title : step.title}
      {...(step.why ? { detail: step.why } : {})}
      place={{ project: '', above: [], leaf: step.epicTitle, kehikko: '' }}
      at={timeOf(now, stepAt(step))}
      open={open}
      onToggle={onToggle}
    />
  )
}

/**
 * Today, folded into one line under now: what closed, merged and was said today, from the step records
 * (`record.read`, protocol 2.124.0) and the Inbox's own closed entries (`inbox.log`). Read only while it is
 * open — on the press that opens it, and again when the record or a step's record moves. Nothing is kept.
 */
export function Today({
  host,
  api,
  steps,
  where,
  rev,
  now,
  mine,
  nameOf,
  openRow,
  onRow,
}: {
  host: Host
  api: InboxApi
  steps: readonly StepNow[]
  where: Where
  /** The record's revision: a new one may have closed something. */
  rev: number
  now: number
  mine: string | null
  nameOf(module: string): string
  openRow: string | null
  onRow(key: string | null): void
}) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<TodayRow[] | null>(null)
  const records = answersRecords(host.answers)
  const recordStamp = useMoved(host.context?.content, RECORD_SOURCES, host.projectPath)
  const day = startOfDay(now)
  const stepsSaid = steps.map(stepKey).join('\n')

  useEffect(() => {
    if (!open) return
    let live = true
    const log = api.log(scopeOf(where), 0, 100).then(
      (got) => got.rows,
      (): InboxLogRow[] => [],
    )
    const kept = records ? readRecords(host.request, steps, day) : Promise.resolve([])
    void Promise.all([kept, log]).then(([recordRows, logRows]) => {
      if (live) setRows(todayOf(recordRows, logRows, now, nameOf))
    })
    return () => {
      live = false
    }
  }, [open, where, rev, records, recordStamp, stepsSaid, day])

  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <section aria-label="today" data-section="today">
        <h3 className="px-1 pt-2 pb-0.5">
          <CollapsibleTrigger title={TODAY_TITLE} data-today-fold="" className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex w-full items-center gap-1 rounded-sm px-0.5 text-[11px] outline-none focus-visible:ring-[3px]">
            {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            {TODAY_WORDS}
            {open && rows?.length ? <span className="tabular-nums">{rows.length}</span> : null}
          </CollapsibleTrigger>
        </h3>
        <CollapsibleContent asChild>
          <ul data-today="">
            {rows === null ? (
              <li className="text-muted-foreground px-2 py-1 text-[11px]">Reading…</li>
            ) : rows.length === 0 ? (
              <li className="text-muted-foreground px-2 py-1 text-[11px]" data-nothing-today="">
                {NOTHING_TODAY}
              </li>
            ) : (
              rows.map((one) => (
                <Row
                  key={one.key}
                  rowKey={`today:${one.key}`}
                  mark={<Ring label={one.what} />}
                  by={one.by}
                  {...(one.icon ? { icon: one.icon } : {})}
                  state={one.what}
                  label={one.label}
                  place={placeOf({ where: one.where, ...(one.place ? { place: one.place } : {}) }, undefined, mine)}
                  at={timeOf(now, one.at)}
                  dim
                  open={openRow === `today:${one.key}`}
                  onToggle={(on) => onRow(on ? `today:${one.key}` : null)}
                />
              ))
            )}
          </ul>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}
