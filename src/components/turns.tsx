import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { CONTENT_HOST, CONTENT_STEPS, CONTENT_STEP_RECORD, CONTENT_STEP_STATUS, type InboxLogRow } from 'kehikot-module-protocol'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from 'kehikot-module-protocol/client/ui'

import { Ring, Row, TurnMark } from '@/components/parts'
import { exactTime, placeOf, scopeOf, shortTime, type Where } from '@/inbox'
import { NOTHING_TODAY, TODAY_TITLE, TODAY_WORDS, startOfDay, stepAt, stepBy, stepKey, stepState, todayOf, type StepNow, type TodayRow, type Turn } from '@/turns'
import type { InboxApi } from '@/wire/inbox-api'
import { answersRecords, answersTurns, freshKept, readRecords, readTurns } from '@/wire/steps-api'
import { useMoved } from '@/wire/moved'
import type { Host } from '@/wire/use-kehikot'

/** What whose turn a step is moves with; what the epics and their titles move with; what a step's record moves with. */
const STATUS_SOURCES = [CONTENT_STEP_STATUS, CONTENT_STEPS, CONTENT_HOST]
const PLAN_SOURCES = [CONTENT_STEPS, CONTENT_HOST]
const RECORD_SOURCES = [CONTENT_STEP_RECORD]

/**
 * The open project's steps, by whose turn the host says each is (`steps.status`), or null: a host that
 * did not say it answers that, one that refused it, or before the first read. Read on the greeting, in
 * another project or epic, when the page is shown again (`shownAt`), and when the host says what it reads
 * moved (`CONTENT_STEP_STATUS`, and the steps and epics themselves). Never on a timer, and nothing of it is
 * kept: it is the host's reading, drawn.
 */
export function useTurns(host: Host, where: Where, shownAt: number): StepNow[] | null {
  const asks = host.where === 'hosted' && answersTurns(host.answers)
  /* Space: steps are still read per top-level space (`steps.status { epic }`), so a Space container reads its top-level
     space's steps until a step names its own space; with none open, the whole project. */
  const only = where === 'here' ? (host.epic ?? null) : null
  /* Moved only by NEWER news of these sources, never by a change the host pushed out of its list (`useMoved`, #548). */
  const stamp = useMoved(host.context?.content, STATUS_SOURCES, host.projectPath)
  /* The epics and titles move only with the epics and the plans: kept until those do (`Kept`). */
  const planStamp = useMoved(host.context?.content, PLAN_SOURCES, host.projectPath)
  const kept = useMemo(() => freshKept(), [host.projectPath, only, planStamp])
  const [steps, setSteps] = useState<StepNow[] | null>(null)
  /* One read at a time: news while one is out is read once when it lands, however much came (#548). */
  const reading = useRef<{ out: boolean; again: (() => void) | null }>({ out: false, again: null })
  /* Another project's steps are never drawn in this one, not even until the new ones are read. */
  useEffect(() => setSteps(null), [host.projectPath])
  useEffect(() => {
    if (!asks) {
      setSteps(null)
      return
    }
    let live = true
    const read = () => {
      reading.current.out = true
      readTurns(host.request, only, kept)
        .then(
          (got) => live && setSteps(got),
          () => live && setSteps(null),
        )
        .finally(() => {
          reading.current.out = false
          const again = reading.current.again
          reading.current.again = null
          again?.()
        })
    }
    if (reading.current.out) reading.current.again = read
    else read()
    return () => {
      live = false
      /* A read owed by this effect is not owed once it is gone: the next one owes its own. */
      if (reading.current.again === read) reading.current.again = null
    }
  }, [asks, host.request, host.projectPath, only, stamp, shownAt, kept])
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
