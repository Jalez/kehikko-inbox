import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'

import { CONTENT_STEP_RECORD, type InboxLogRow } from 'kehikot-module-protocol'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from 'kehikot-module-protocol/client/ui'

import { Ring, Row } from '@/components/parts'
import { exactTime, placeOf, scopeOf, shortTime, type Where } from '@/inbox'
import { NOTHING_TODAY, TODAY_TITLE, TODAY_WORDS, startOfDay, todayOf, type TodayRow } from '@/turns'
import type { InboxApi } from '@/wire/inbox-api'
import { answersRecords, readRecords, readSteps } from '@/wire/steps-api'
import { useMoved } from '@/wire/moved'
import type { Host } from '@/wire/use-kehikot'

/** What a step's record moves with. */
const RECORD_SOURCES = [CONTENT_STEP_RECORD]

const timeOf = (now: number, at: number | null) => (at === null ? { short: '', exact: '', iso: '' } : { short: shortTime(now, at), exact: exactTime(at), iso: exactTime(at) && new Date(at).toISOString() })

/**
 * Today, folded into one line under now: what closed, merged and was said today, from the step records
 * (`record.read`, protocol 2.124.0) and the Inbox's own closed entries (`inbox.log`). Read only while it is
 * open — on the press that opens it, and again when the record or a step's record moves. Nothing is kept.
 */
export function Today({
  host,
  api,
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
  /* Steps are read per top-level space: a container of one space reads its own, else the whole project. */
  const only = where === 'here' ? (host.epic ?? null) : null

  useEffect(() => {
    if (!open) return
    let live = true
    const log = api.log(scopeOf(where), 0, 100).then(
      (got) => got.rows,
      (): InboxLogRow[] => [],
    )
    const kept = records
      ? readSteps(host.request, only).then(
          (steps) => readRecords(host.request, steps, day),
          () => [],
        )
      : Promise.resolve([])
    void Promise.all([kept, log]).then(([recordRows, logRows]) => {
      if (live) setRows(todayOf(recordRows, logRows, now, nameOf))
    })
    return () => {
      live = false
    }
  }, [open, where, rev, records, recordStamp, only, host.projectPath, day])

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
