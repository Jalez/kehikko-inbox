import { BellOff, ChevronDown, ChevronRight, CircleAlert, CircleCheck, LoaderCircle, OctagonAlert, Unplug, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { LIMITS, type InboxItem } from 'kehikot-module-protocol'
import { Badge, Button, Textarea, Tooltip, TooltipContent, TooltipTrigger, cn } from 'kehikot-module-protocol/client/ui'

import { useFit } from '../fit.ts'
import { useReveal } from '../reveal.ts'
import { BESIDE, IN, QUIET_SHORT, STATE_WORDS, UNDO_WORDS, UNSEEN_SAID, placeWords, type Place } from '../inbox.ts'
import { ModuleIcon } from './module-icon'

/**
 * The pieces of the Inbox's list. Every string here is the host's or a module's TEXT: drawn as
 * text, never as markup or a link, and no URL in one is ever opened. Never colour alone: every state
 * has its own shape and says itself in words.
 */

/** The attention colour, the same the host bar's count uses, so the bar and the module read as one thing. */
export const ATTENTION = 'text-amber-600 dark:text-amber-400'

const LOOK: Record<InboxItem['state'], string> = {
  attention: ATTENTION,
  done: 'text-emerald-600 dark:text-emerald-400',
  working: 'text-neutral-500 dark:text-neutral-400',
}
const TURNS = 'motion-safe:animate-spin motion-safe:[animation-duration:3s]'
const MARK = { attention: CircleAlert, done: CircleCheck, working: LoaderCircle } as const

/** An item's state: a shape of its own for each, named in words; the colour only repeats it. A quiet one keeps its state and stands still. */
export function Mark({ state, said, urgent = false, quiet = false }: { state: InboxItem['state']; said?: string; urgent?: boolean; quiet?: boolean }) {
  const Icon = urgent && state === 'attention' ? OctagonAlert : MARK[state]
  return (
    <span role="img" aria-label={`${said ?? STATE_WORDS[state]}${urgent ? ', urgent' : ''}`} data-mark={state} className="inline-flex shrink-0">
      <Icon className={cn('size-3', LOOK[state], state === 'working' && !quiet && TURNS)} aria-hidden />
    </span>
  )
}

/** That an item's module is not running: a shape of its own, named by all of its words (`quietWords`), with as many of them beside it as there is room for. */
export function Quiet({ words, children }: { words: string; children?: React.ReactNode }) {
  return (
    <span role="img" aria-label={words} data-quiet="" className="text-muted-foreground inline-flex shrink-0 items-center gap-1 text-[11px] whitespace-nowrap">
      <Unplug className="size-3 shrink-0" aria-hidden />
      {children}
    </span>
  )
}

/** A closed thing's mark: a hollow ring, with what became of it as its name. */
export function Ring({ label }: { label: string }) {
  return <span role="img" aria-label={label} className="ring-muted-foreground/60 inline-block size-1.5 shrink-0 rounded-full ring-1 ring-inset" />
}

export function Urgent() {
  return (
    <Badge variant="outline" className={cn('h-4 border-amber-500/60 px-1 text-[10px] tracking-wide uppercase', ATTENTION)}>
      urgent
    </Badge>
  )
}

export function SectionHeading({ children, count, after, dismiss }: { children: string; count: number; after?: React.ReactNode; dismiss?: SectionDismissProps | null }) {
  return (
    <h3 className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 px-1.5 pt-2 pb-0.5 text-[11px] font-medium tracking-wide uppercase">
      {children}
      <span className="font-normal tabular-nums normal-case">{count}</span>
      {after ? <span className="ml-auto font-normal normal-case">{after}</span> : null}
      {dismiss ? <SectionDismiss {...dismiss} className={after ? undefined : 'ml-auto'} /> : null}
    </h3>
  )
}

/** A section's one Dismiss all: what it reaches, and its words ("Dismiss all 3 in Needs you"). */
export interface SectionDismissProps {
  words: string
  run: () => void
  className?: string
}

/**
 * The one "Dismiss all" of a section, beside its title: an X with its words as tooltip and name, the same in
 * every section. An item's own Dismiss stays on the item.
 */
export function SectionDismiss({ words, run, className }: SectionDismissProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={words} data-section-dismiss="" className={cn('text-muted-foreground size-5 normal-case', className)} onClick={run}>
          <X className="size-3" aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{words}</TooltipContent>
    </Tooltip>
  )
}

/** One act of a row: on hover and focus as an icon where it has one, and in words in the open body. */
export interface RowAct {
  label: string
  title: string
  words: string
  icon?: 'dismiss' | 'mute'
  run(): void
}

export interface RowGo {
  secondary?: Pick<RowGo, 'label' | 'title' | 'run'>
  label: string
  title: string
  offered: boolean
  run(): void
}

export interface RowProps {
  /** `data-key`: the item's identity on the page, for the highlight and the scroll. */
  rowKey: string
  mark: React.ReactNode
  by: string
  /** The key of the module's icon; its letter without one. */
  icon?: string
  /** The state in words, said in the tooltip and the open body. */
  state: string
  /** Whether it needs the person: its line then says `detail`, what it waits for, after the message. */
  needs?: boolean
  /** The message, on one line here and whole in the body. */
  label: string
  detail?: string
  place: Place
  /** When, short; and exactly. `long`: in words where they fit; `title`: what its hover says in place of `exact`. */
  at: { short: string; exact: string; iso: string; long?: string; title?: string }
  /** The rest of the tooltip. */
  tip?: string
  urgent?: boolean
  /** Its module is not running, in words (`quietWords`): on the line where they fit, always in the tooltip, the mark's name and the body. */
  quiet?: string | null
  /** The fewer words of `quiet`, where they do not fit: "not running". */
  quietShort?: string
  /** When its module last said it, in words (`heardWords`): in the body only. */
  heard?: string | null
  /** A folded row's member count; pressing it opens and closes the members. */
  count?: number
  /** Whether the body (or a folded row's members) is open. */
  open: boolean
  onToggle(open: boolean): void
  highlighted?: boolean
  dim?: boolean
  /** A fold's: what a press on it does. */
  pressTitle?: string
  acts?: readonly RowAct[]
  /** The way to where it is: a button in the body. `offered`: what the item is for (an agent's offer), so a primary one, on the line too. */
  go?: RowGo
  /** Finished and not seen yet, which opening it does not change. */
  unseen?: boolean
  /** Keep the editor discoverable even when secondary actions no longer fit. */
  compose?: 'Answer' | 'Write'
  /** The question below is this very message: the body says it once. */
  asksLabel?: boolean
  children?: React.ReactNode
}

const ACT_ICON = { dismiss: X, mute: BellOff } as const

/**
 * Where an item is, on its row: its kehikko and its space's ancestors are whole or not there
 * (`fit.ts`), and the space is cut only when it is too long by itself. Another project's name is cut
 * to make room and never goes: at the narrowest it is the one that stays, so the row is not taken for
 * one of this project's. `tight` on a quiet row: it, and not the message, makes the room for the mark.
 * Whole in the row's tooltip and its body.
 */
function PlaceOf({ place: { project, above, leaf, kehikko }, tight = false }: { place: Place; tight?: boolean }) {
  if (!project && !leaf) return null
  const beside = project && leaf
  return (
    <span
      className={cn(
        'text-muted-foreground flex min-w-6 shrink-[4] overflow-hidden whitespace-pre',
        beside
          ? tight ? 'group-data-[drop~=above]/line:max-w-[30%]' : 'group-data-[drop~=above]/line:max-w-[38%]'
          : tight ? 'group-data-[drop~=above]/line:max-w-[20%]' : 'group-data-[drop~=above]/line:max-w-[30%]',
      )}
      data-place=""
    >
      {project ? (
        <span className="min-w-0 truncate" data-place-project="" data-cuts="">
          {project}
        </span>
      ) : null}
      {beside ? <span className="hidden shrink-0 @min-[16rem]/container:inline">{BESIDE}</span> : null}
      {above.length ? (
        <span className="shrink-0 group-data-[drop~=above]/line:hidden" data-place-above="">
          {above.map((name) => `${name}${IN}`).join('')}
        </span>
      ) : null}
      {leaf ? (
        <span className={cn('shrink-0 truncate', beside ? 'hidden max-w-[calc(100%-2.25rem)] @min-[16rem]/container:inline' : 'max-w-full')} data-place-leaf="" data-cuts="">
          {leaf}
        </span>
      ) : null}
      {kehikko ? (
        <span className="shrink-0 group-data-[drop~=kehikko]/line:hidden" data-place-kehikko="">
          {BESIDE}
          {kehikko}
        </span>
      ) : null}
    </span>
  )
}

/**
 * One item, one line: its state's mark, the place, who says it, the message cut to the width that is
 * left, and when. Pressing the line, the chevron or Right opens the whole of it below, and again (or
 * Left) closes it: no press on a row goes anywhere. What gives way to the message, and in which order,
 * is `fit.ts`.
 */
export function Row({ rowKey, mark, by, icon, state, needs, label, detail, place, at, tip, urgent, quiet, quietShort = QUIET_SHORT, heard, count, open, onToggle, highlighted, dim, pressTitle, acts = [], go, unseen, compose, asksLabel, children }: RowProps) {
  const body = useId()
  const where = placeWords(place)
  /* What it waits for, on the line of one that needs the person; a question's line is its own words already. */
  const why = needs && !asksLabel ? detail : undefined
  const line = useRef<HTMLDivElement>(null)
  useFit(line, JSON.stringify([where, by, label, urgent, quiet, count, compose && !open, go?.offered && go.label, at.short, at.long]))
  const folds = count !== undefined && count > 1
  const icons = acts.filter((one) => one.icon !== undefined)
  useReveal(line, open && !folds)
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    onToggle(event.key === 'ArrowRight')
  }
  return (
    <li
      data-key={rowKey}
      data-highlighted={highlighted ? '' : undefined}
      className={cn('group/row hover:bg-accent/60 rounded-sm', dim && 'opacity-80', highlighted && 'bg-amber-500/10 ring-1 ring-amber-500/50')}
    >
      <div ref={line} className="group/line flex h-6 min-w-0 items-center gap-1.5 px-1.5 text-xs" data-line="" onKeyDown={onKeyDown}>
        <div className="relative flex h-full min-w-0 flex-1 items-center">
          <button
            type="button"
            data-row=""
            aria-expanded={open}
            aria-controls={open && !folds ? body : undefined}
            onClick={() => onToggle(!open)}
            title={[...(pressTitle ? [pressTitle] : [`${by} · ${state}${urgent ? ', urgent' : ''}`, label, detail, where, tip]), quiet].filter(Boolean).join('\n')}
            className="focus-visible:ring-ring/50 flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-left outline-none focus-visible:ring-[3px]"
          >
            {mark}
            <PlaceOf place={place} tight={Boolean(quiet)} />
            <span className="text-foreground/80 flex shrink-0 items-center gap-1" data-by="">
              <ModuleIcon icon={icon} by={by} />
              <span className="max-w-24 truncate group-data-[drop~=name]/line:sr-only">{by}</span>
            </span>
            {urgent ? (
              <span className="inline-flex shrink-0 group-data-[drop~=urgent]/line:hidden" data-urgent="">
                <Urgent />
              </span>
            ) : null}
            {quiet ? (
              <Quiet words={quiet}>
                <span className="group-data-[drop~=heard]/line:hidden" data-quiet-words="">
                  {quiet}
                </span>
                <span className="hidden group-data-[drop~=heard]/line:inline group-data-[drop~=quiet]/line:hidden" data-quiet-short="">
                  {quietShort}
                </span>
              </Quiet>
            ) : null}
            <span className={cn('min-w-8 truncate', !why && 'flex-1')} data-label="">
              {label}
            </span>
            {/* Only what the message leaves: it takes no width of its own, so it never cuts the message or the place. */}
            {why ? (
              <span className="text-muted-foreground min-w-0 flex-1 basis-0 truncate" data-why="">
                {why}
              </span>
            ) : null}
            {folds ? <span className="bg-muted text-muted-foreground shrink-0 rounded-full px-1.5 text-[10px] tabular-nums">{count}</span> : null}
          </button>
          {icons.length ? (
            <span className="bg-accent pointer-events-none absolute inset-y-0.5 right-0 flex items-center rounded-sm opacity-0 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100 group-hover/row:pointer-events-auto group-hover/row:opacity-100">
              {icons.map((one) => {
                const Icon = ACT_ICON[one.icon!]
                return (
                  <Button key={one.label} variant="ghost" size="icon" onClick={one.run} aria-label={one.label} title={one.title} data-act={one.icon} className="text-muted-foreground size-5">
                    <Icon className="size-3" />
                  </Button>
                )
              })}
            </span>
          ) : null}
        </div>
        {go?.offered ? (
          <Button type="button" size="sm" onClick={go.run} title={go.title} data-go="" className="inline-flex h-5 max-w-32 shrink-0 truncate px-1.5 text-[11px] group-data-[drop~=press]/line:hidden">
            {go.label}
          </Button>
        ) : null}
        {compose && !open ? (
          <Button type="button" size="sm" variant="outline" data-answer="" aria-label={`${compose} ${label}`} onClick={() => onToggle(true)} className="inline-flex h-5 shrink-0 px-1.5 text-[11px]">
            {compose}
          </Button>
        ) : null}
        <time dateTime={at.iso} title={at.title ?? at.exact} className="text-muted-foreground/80 shrink-0 text-[11px] whitespace-nowrap tabular-nums">
          {at.long ? (
            <>
              <span className="group-data-[drop~=kehikko]/line:sr-only">{at.long}</span>
              <span aria-hidden className="hidden group-data-[drop~=kehikko]/line:inline" data-at-short="">
                {at.short}
              </span>
            </>
          ) : (
            at.short
          )}
        </time>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open && !folds ? body : undefined}
          aria-label={folds ? `${open ? 'Fold' : 'Show all'} ${count} from ${by}` : `${open ? 'Less of' : 'More of'} ${label}`}
          data-expand=""
          onClick={() => onToggle(!open)}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 shrink-0 rounded-sm outline-none focus-visible:ring-[3px]"
        >
          {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        </button>
      </div>
      {open && !folds ? (
        <Body {...{ id: body, by, state, urgent, where, at, label, detail, quiet, heard, unseen, asksLabel, go, acts }}>{children}</Body>
      ) : null}
    </li>
  )
}

/** The whole of an item, under its line: its text, who and where and when, its question, and every act in words, going there first. */
export function Body({
  id,
  by,
  state,
  urgent,
  where,
  at,
  label,
  detail,
  quiet,
  heard,
  unseen,
  asksLabel,
  go,
  acts = [],
  children,
}: Pick<RowProps, 'by' | 'state' | 'urgent' | 'at' | 'label' | 'detail' | 'quiet' | 'heard' | 'unseen' | 'asksLabel' | 'go' | 'acts' | 'children'> & { id: string; where: string }) {
  return (
    <div id={id} data-body="" className="flex min-w-0 flex-col gap-1 px-1.5 pb-1.5 pl-6 text-xs">
      {asksLabel ? null : (
        <p data-full="" className="max-h-48 overflow-y-auto break-words whitespace-pre-wrap">
          {label}
        </p>
      )}
      {detail ? <p className="text-muted-foreground break-words whitespace-pre-wrap">{detail}</p> : null}
      <p className="text-muted-foreground text-[11px]" data-byline="">
        {[`${by} · ${state}${urgent ? ', urgent' : ''}${unseen ? `, ${UNSEEN_SAID}` : ''}`, where, at.exact].filter(Boolean).join(' · ')}
      </p>
      {quiet || heard ? (
        <p className="text-muted-foreground flex items-center gap-1 text-[11px]" data-fresh="">
          {quiet ? <Unplug className="size-3 shrink-0" aria-hidden /> : null}
          {quiet || heard}
        </p>
      ) : null}
      {children}
      {go || acts.length ? (
        <div className="flex flex-wrap gap-1" data-acts="">
          {go ? (
            <Button
              type="button"
              size="sm"
              variant={go.offered ? 'default' : 'outline'}
              title={go.title}
              onClick={go.run}
              data-go-there=""
              className="h-auto min-h-6 max-w-full min-w-0 shrink px-2 py-0.5 text-left text-[11px] break-words whitespace-normal"
            >
              {go.label}
            </Button>
          ) : null}
          {go?.secondary && (
            <Button type="button" size="sm" variant="outline" title={go.secondary.title} onClick={go.secondary.run} className="h-auto min-h-6 max-w-full px-2 text-[11px] whitespace-normal">
              {go.secondary.label}
            </Button>
          )}
          {acts.map((one) => (
            <Button key={one.label} type="button" size="sm" variant="ghost" title={one.title} onClick={one.run} className="h-6 max-w-full truncate px-2 text-[11px]">
              {one.words}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export type Said = { choice: string } | { answer: string }
/** What an answer came to: sent, or not and why. */
export type Answered = { ok: true } | { ok: false; why: string }

/** Separate messages never carry a choice or close a question. */
type EditorProps = {
  draft: string
  onDraft(text: string): void
} & (
  | { conversation: boolean; question: NonNullable<InboxItem['question']> & { delivery?: 'pending' | 'delivered' }; onAnswer(said: Said): Promise<Answered> }
  | { recipient: string; onWrite(text: string): Promise<Answered> }
)

export function ItemEditor(props: EditorProps) {
  const { draft, onDraft } = props
  const question = 'question' in props ? props.question : null
  const recipient = 'recipient' in props ? props.recipient : null
  const conversation = 'conversation' in props && props.conversation
  const [sent, setSent] = useState(false)
  const [text, setTyped] = useState(draft)
  const setText = (next: string) => {
    setSent(false)
    setTyped(next)
    onDraft(next)
  }
  const [sending, setSending] = useState(false)
  const [why, setWhy] = useState<string | null>(null)

  const send = (deliver: () => Promise<Answered>) => {
    if (sending) return
    setSending(true)
    setWhy(null)
    void deliver().then((got) => {
      setSending(false)
      if (got.ok) {
        setText('')
        setSent(true)
      } else setWhy(got.why)
    })
  }
  const submit = () => {
    const said = text.trim()
    if (said) send(() => 'onWrite' in props ? props.onWrite(said) : props.onAnswer({ answer: said }))
  }

  return (
    <div data-conversation-reply={conversation ? '' : undefined} data-question="" className="flex min-w-0 flex-col gap-1">
      {question ? (
        <p data-question-text="" className="max-h-48 overflow-y-auto text-xs leading-snug break-words whitespace-pre-wrap">
          {question.text}
        </p>
      ) : (
        <p className="text-xs font-medium">Write to {recipient} · Questions stay open</p>
      )}
      {question && question.answered !== null ? (
        <p data-answered="" className="text-muted-foreground text-xs break-words whitespace-pre-wrap">
          Answered: {question.answered}
          {question.delivery && <span role="status" className="block">
            {question.delivery === 'pending' ? 'Answer saved. Waiting for an agent.' : 'Answer delivered to an agent.'}
          </span>}
        </p>
      ) : (
        <>
          {'onAnswer' in props && question?.choices.length ? (
            <span role="group" aria-label="choices" className="flex max-w-full min-w-0 flex-wrap gap-1">
              {question.choices.map((choice, at) => (
                <Button
                  key={`${at}:${choice}`}
                  type="button"
                  size="sm"
                  variant="outline"
                  title={choice}
                  aria-keyshortcuts={conversation && at < 9 ? String(at + 1) : undefined}
                  data-choice=""
                  disabled={sending}
                  className="data-[lit]:ring-primary block h-6 max-w-full min-w-0 shrink truncate px-2 text-left text-[11px] data-[lit]:ring-2"
                  onClick={() => send(() => props.onAnswer({ choice }))}
                >
                  {conversation && at < 9 && <kbd aria-hidden="true" className="mr-1 opacity-70">{at + 1}</kbd>}
                  {choice}
                </Button>
              ))}
            </span>
          ) : null}
          {!recipient && <span className="text-xs font-medium">Type your answer</span>}
          <form
            className="flex min-w-0 items-end gap-1"
            data-reply=""
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <Textarea
              rows={1}
              disabled={sending}
              value={text}
              maxLength={LIMITS.MESSAGE_BODY}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  submit()
                }
              }}
              placeholder={recipient ? "Write a message…" : "Reply…"}
              aria-label={recipient ? `Message to ${recipient}` : "Your answer"}
              className="min-h-12 min-w-0 flex-1 resize-y rounded-sm px-1.5 py-0.5 text-xs md:text-xs"
            />
            <Button type="submit" size="sm" className="h-6 shrink-0 px-2 text-[11px]" disabled={sending || !text.trim()}>
              Send
            </Button>
          </form>
          {recipient && sent && <p role="status">Message sent.</p>}
          {why !== null ? (
            <p role="alert" data-answer-why="" className="text-xs break-words">
              Not sent: {why}
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}

/**
 * What the last act on an item no space named did — adopted into a space, or not tracked, by an agent with
 * the host's adopt skill or by the person — with Undo, which only the person presses.
 */
export function AfterLine({ after, onUndo }: { after: NonNullable<InboxItem['after']>; onUndo(): void }) {
  return (
    <div className="text-muted-foreground flex items-center gap-1.5 text-[11px]" data-after="">
      <span className="min-w-0 truncate">{after.said}</span>
      {after.undo ? (
        <Button variant="link" size="sm" className="h-auto p-0 text-[11px]" onClick={onUndo} data-undo="">
          {UNDO_WORDS}
        </Button>
      ) : null}
    </div>
  )
}
