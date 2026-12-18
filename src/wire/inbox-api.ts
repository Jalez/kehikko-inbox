import {
  hostTooOld,
  inboxActResult,
  inboxAnswerResult,
  inboxSayResult,
  type AgentSessionRef,
  inboxItemSchema,
  agentSessionRefSchema,
  inboxNextKeySchema,
  inboxLogRowSchema,
  inboxOpenResult,
  inboxUseResult,
  inboxAdoptionResult,
  inboxAdoptResult,
  inboxAdoptWithResult,
  inboxUntrackResult,
  inboxUndoResult,
  inboxNoticeActResult,
  inboxNoticeReplyResult,
  inboxNoticeSchema,
  inboxNoticeUseResult,
  inboxNoticeWriteResult,
  inboxOverlapSchema,
  type InboxNotice,
  type InboxNoticeAct,
  type InboxNoticeActResult,
  type InboxNoticeReplyResult,
  type InboxNoticeWriteResult,
  type InboxNoticesResult,
  type InboxOverlap,
  type InboxAdoptionResult,
  type InboxAdoptResult,
  type InboxAdoptWithResult,
  type InboxActResult,
  type InboxAnswerResult,
  type InboxItem,
  type InboxKey,
  type InboxLogResult,
  type InboxLogRow,
  type InboxOpenResult,
  type InboxReadResult,
  type InboxScope,
  type InboxUseResult,
} from 'kehikot-module-protocol'
import { z } from 'zod'

import { nameOf } from '../inbox.ts'
import type { Written } from '../notices.ts'

/**
 * The person's Inbox, asked of the host (protocol 2.79.0, `inbox:person`). Every call is the
 * frame's `request`; a page asks these and no server can. Every act but reading and `seen` is
 * taken only on the person's fresh press, so they are called straight from a click handler, never
 * from an effect or a timer — the one exception is opening the item a host's `next` named.
 *
 * A host older than 2.79.0 does not answer: `TooOld` is thrown, and the page says one sentence.
 */

/** What a host that does not answer the Inbox is said to be. */
export class TooOld extends Error {
  constructor() {
    super('This host does not answer the Inbox.')
    this.name = 'TooOld'
  }
}

/** Whether a refusal means the host is older than the Inbox. */
export const isTooOld = (error: unknown): boolean => error instanceof TooOld || hostTooOld(error) !== null

/** What the host's `request` is, as far as this file needs it. */
export type Request = (method: string, params?: Record<string, unknown>) => Promise<unknown>

export interface ActParams {
  do: 'seen' | 'dismiss' | 'forget' | 'seen-all'
  keys?: InboxKey[]
  scope?: InboxScope
  project?: number
}

export interface InboxApi {
  read(): Promise<InboxReadResult>
  log(scope: InboxScope, offset: number, limit: number): Promise<InboxLogResult>
  act(params: ActParams): Promise<InboxActResult>
  say(to: AgentSessionRef, body: string, project?: number): Promise<InboxAnswerResult>
  answer(key: InboxKey, said: { choice: string } | { answer: string }, project?: number): Promise<InboxAnswerResult>
  open(key: InboxKey, project?: number): Promise<InboxOpenResult>
  use(module: string, use: boolean): Promise<InboxUseResult>
  /** 2.88.0. What to offer for adopting an item no epic names: a read, no press needed. */
  adoption(key: InboxKey, project?: number): Promise<InboxAdoptionResult>
  /** 2.88.0. The person's press: add the item's ref to an epic (and parts). */
  adopt(key: InboxKey, epic: string, parts: readonly string[], project?: number): Promise<InboxAdoptResult>
  /** 2.88.0. The person's press: open Kehikot's dialog with their agent for its own tasks. */
  adoptWith(key: InboxKey, project?: number): Promise<InboxAdoptWithResult>
  /** 2.88.0. The person's press: tell nothing more about this item here. */
  untrack(key: InboxKey, project?: number): Promise<InboxActResult>
  /** 2.88.0. The person's press: take back the last adopt or untrack of an item. */
  undo(key: InboxKey, project?: number): Promise<InboxActResult>
  /** 2.114.0. The project's notice board: a read, no press needed. */
  notices(project?: number): Promise<InboxNoticesResult>
  /** 2.114.0. The person's press: keep or decline what they read at `rev`, or end one as it is. */
  noticeAct(act: { do: InboxNoticeAct; id: number; rev?: number }, project?: number): Promise<InboxNoticeActResult>
  /** 2.114.0. The person's press: post a notice of their own in this project. */
  noticeWrite(params: Written): Promise<InboxNoticeWriteResult>
  /** 2.114.0. The person's press: a message of their own to the session that posted a notice. */
  noticeReply(id: number, body: string, project?: number): Promise<InboxNoticeReplyResult>
  /** 2.114.0. The person's press: a module's notices off or on, in every project. */
  noticeUse(module: string, use: boolean): Promise<InboxActResult>
}

/** One line for something this Inbox could not read and left out: what it was, and the field. */
export type Skip = (line: string) => void

const issueWords = (issue: z.ZodIssue | undefined): string => `${issue?.path.length ? issue.path.join('.') : 'the answer'}: ${issue?.message ?? 'malformed'}`

/** A whole number of ms or a count as this Inbox uses it; a float or a negative from an older host is read, not refused. */
const count = z.number().finite().transform((n) => (n > 0 ? Math.floor(n) : 0))

// Protocol 2.208 strips this optional host field. A bad address loses only the editor.
const addressedItem = inboxItemSchema.extend({
  writeTo: agentSessionRefSchema.refine(to => to.session.trim() === to.session && !/[\x00-\x1f\x7f]/.test(to.session)).optional().catch(undefined),
})
export const writeTarget = (item: InboxItem & { writeTo?: AgentSessionRef }) => item.writeTo

/**
 * The envelope of an answer, read leniently: the lists are read one entry at a time below, so one
 * item over a limit costs that item and not the whole Inbox.
 */
const readEnvelope = z.object({
  rev: count,
  items: z.array(z.unknown()),
  next: inboxNextKeySchema.nullable().catch(null).default(null),
  elsewhere: z.array(z.unknown()).catch([]).default([]),
  earlier: count.catch(0).default(0),
  muted: z.array(z.unknown()).catch([]).default([]),
})
const projectEnvelope = z.object({
  project: z.object({ id: z.number().int().positive(), name: z.string() }),
  items: z.array(z.unknown()),
})
const mutedSchema = z.object({ id: z.string().min(1), name: z.string() })
const logEnvelope = z.object({ rows: z.array(z.unknown()), more: z.boolean().catch(false), total: count.catch(0) })

/** The entries of a list that read, each one that does not said in one line naming its field. */
function each<S extends z.ZodTypeAny>(list: readonly unknown[], schema: S, what: string, skip: Skip): z.infer<S>[] {
  const out: z.infer<S>[] = []
  list.forEach((one, index) => {
    const got = schema.safeParse(one)
    if (got.success) out.push(got.data)
    else skip(`Inbox: skipped ${what} ${index}${named(one)} — ${issueWords(got.error.issues[0])}`)
  })
  return out
}

const named = (one: unknown): string => {
  if (typeof one !== 'object' || one === null) return ''
  const { module, id } = one as { module?: unknown; id?: unknown }
  return typeof module === 'string' && typeof id === 'string' ? ` (${module.slice(0, 64)} ${id.slice(0, 64)})` : ''
}

/** Each with its by-line as the name alone (`nameOf`). */
const byName = <T extends { by: string }>(list: T[]): T[] => list.map((one) => ({ ...one, by: nameOf(one.by) }))

/** The error for an answer whose envelope does not read at all: the method, the field and zod's words. */
const unreadable = (method: string, error: z.ZodError): Error =>
  new Error(`The host answered ${method} in a shape this Inbox does not read (${issueWords(error.issues[0])}).`)

/**
 * `inbox.read`, read item by item: the items that fit are kept, each one that does not is skipped
 * with one line naming the field. Only an envelope that does not read is an error.
 */
export function readInbox(data: unknown, skip: Skip = defaultSkip): InboxReadResult {
  const envelope = readEnvelope.safeParse(data)
  if (!envelope.success) throw unreadable('inbox.read', envelope.error)
  const { rev, items, next, elsewhere, earlier, muted } = envelope.data
  return {
    rev,
    items: byName(each(items, addressedItem, 'item', skip) as InboxItem[]),
    next,
    elsewhere: each(elsewhere, projectEnvelope, 'project', skip).map(({ project, items: theirs }) => ({
      project,
      items: byName(each(theirs, addressedItem, `item of ${project.name.slice(0, 60)}`, skip) as InboxItem[]),
    })),
    earlier,
    muted: each(muted, mutedSchema, 'muted module', skip),
  }
}

/** `inbox.log`, read row by row, as `readInbox` is. */
export function readLog(data: unknown, skip: Skip = defaultSkip): InboxLogResult {
  const envelope = logEnvelope.safeParse(data)
  if (!envelope.success) throw unreadable('inbox.log', envelope.error)
  return { rows: byName(each(envelope.data.rows, inboxLogRowSchema, 'row', skip) as InboxLogRow[]), more: envelope.data.more, total: envelope.data.total }
}

const boardEnvelope = z.object({
  rev: count.catch(0).default(0),
  notices: z.array(z.unknown()),
  overlaps: z.array(z.unknown()).catch([]).default([]),
  off: z.array(z.unknown()).catch([]).default([]),
  ended: count.catch(0).default(0),
})

/** `inbox.notices`, read notice by notice, as `readInbox` is. */
export function readNotices(data: unknown, skip: Skip = defaultSkip): InboxNoticesResult {
  const envelope = boardEnvelope.safeParse(data)
  if (!envelope.success) throw unreadable('inbox.notices', envelope.error)
  const { rev, notices, overlaps, off, ended } = envelope.data
  return {
    rev,
    notices: each(notices, inboxNoticeSchema, 'notice', skip) as InboxNotice[],
    overlaps: each(overlaps, inboxOverlapSchema, 'overlap', skip) as InboxOverlap[],
    off: each(off, mutedSchema, 'module turned off', skip),
    ended,
  }
}

const defaultSkip: Skip = (line) => console.warn(line)

const withProject = <T extends object>(params: T, project?: number): T & { project?: number } =>
  project === undefined ? params : { ...params, project }

export function inboxApi(request: Request, skip: Skip = defaultSkip): InboxApi {
  async function call(method: string, params: Record<string, unknown>): Promise<unknown> {
    try {
      return await request(method, params)
    } catch (error) {
      if (hostTooOld(error)) throw new TooOld()
      throw error
    }
  }
  async function ask<S extends z.ZodTypeAny>(method: string, params: Record<string, unknown>, schema: S): Promise<z.infer<S>> {
    const data = await call(method, params)
    const parsed = schema.safeParse(data)
    if (!parsed.success) throw unreadable(method, parsed.error)
    return parsed.data
  }
  return {
    read: async () => readInbox(await call('inbox.read', {}), skip),
    log: async (scope, offset, limit) => readLog(await call('inbox.log', { scope, offset, limit }), skip),
    act: (params) => ask('inbox.act', { ...params }, inboxActResult),
    say: (to, body, project) => ask('inbox.say', withProject({ to, body }, project), inboxSayResult),
    answer: (key, said, project) => ask('inbox.answer', withProject({ module: key.module, id: key.id, ...said }, project), inboxAnswerResult),
    open: (key, project) => ask('inbox.open', withProject({ module: key.module, id: key.id }, project), inboxOpenResult),
    use: (module, use) => ask('inbox.use', { module, use }, inboxUseResult),
    adoption: (key, project) => ask('inbox.adoption', withProject({ module: key.module, id: key.id }, project), inboxAdoptionResult),
    adopt: (key, epic, parts, project) => ask('inbox.adopt', withProject({ module: key.module, id: key.id, epic, parts: [...parts] }, project), inboxAdoptResult),
    adoptWith: (key, project) => ask('inbox.adoptWith', withProject({ module: key.module, id: key.id }, project), inboxAdoptWithResult),
    untrack: (key, project) => ask('inbox.untrack', withProject({ module: key.module, id: key.id }, project), inboxUntrackResult),
    undo: (key, project) => ask('inbox.undo', withProject({ module: key.module, id: key.id }, project), inboxUndoResult),
    notices: async (project) => readNotices(await call('inbox.notices', withProject({}, project)), skip),
    noticeAct: (act, project) => ask('inbox.noticeAct', withProject({ ...act }, project), inboxNoticeActResult),
    noticeWrite: (params) => ask('inbox.noticeWrite', { ...params }, inboxNoticeWriteResult),
    noticeReply: (id, body, project) => ask('inbox.noticeReply', withProject({ id, body }, project), inboxNoticeReplyResult),
    noticeUse: (module, use) => ask('inbox.noticeUse', { module, use }, inboxNoticeUseResult),
  }
}

/** Whether a host's greeting says it will not answer the Inbox: it named what it answers, without `inbox.read`. */
export const answersNoInbox = (answers: readonly string[] | null | undefined): boolean => Array.isArray(answers) && !answers.includes('inbox.read')

/** Whether a host's greeting says it has no notice board to show (before protocol 2.114.0). */
export const answersNoNotices = (answers: readonly string[] | null | undefined): boolean => Array.isArray(answers) && !answers.includes('inbox.notices')

/** Whether a refusal of `inbox.notices` means there is no board to show, rather than that it could not be read now. */
export const isNoBoard = (error: unknown): boolean => isTooOld(error) || (error as { refusal?: { reason?: unknown } } | null)?.refusal?.reason === 'unknown-method'

/** A thrown thing in one sentence. */
export const sentence = (error: unknown): string => (error instanceof Error ? error.message : String(error))
