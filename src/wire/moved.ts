import { useRef } from 'react'

import type { ContentChange } from 'kehikot-module-protocol'

/**
 * Whether the host's content news says something moved, for these sources, since what was heard before (#548).
 *
 * The host keeps only the newest changes on the context (`LIMITS.CONTENT`): every module that announces pushes
 * the oldest change out of the list. `contentStamp` joins what is in the list, so a change that was only pushed
 * out moved the stamp too, and every busy agent module's news re-read whose turn every step is, and the epics and
 * every epic's titles with it: ~256 `steps.list` and `steps.status` in two minutes, a full core on a work machine.
 *
 * So this keeps the newest instant heard for each `(source, epic)`. Only a NEWER one is news. One that left the
 * list, one said again, or another source's, is not. Pure but for `known`, which it updates.
 */
export function heardMoved(known: Map<string, number>, content: readonly ContentChange[] | undefined, sources: readonly string[]): boolean {
  return heardEpics(known, content, sources).length > 0
}

/**
 * A number that moves only when the host says these sources moved (`heardMoved`): what an effect that re-reads
 * them depends on, instead of `contentStamp`. Starts afresh for each `scope` (a project), whose news is its own.
 */
export function useMoved(content: readonly ContentChange[] | undefined, sources: readonly string[], scope: string | null | undefined): number {
  const state = useRef<{ scope: string | null | undefined; known: Map<string, number>; count: number }>({ scope, known: new Map(), count: 0 })
  if (state.current.scope !== scope) state.current = { scope, known: new Map(), count: state.current.count + 1 }
  if (heardMoved(state.current.known, content, sources)) state.current.count += 1
  return state.current.count
}

/**
 * Which epics the host's news says moved, for these sources, since what was heard before: `heardMoved`, naming them.
 * `null` in the list is news of no one epic (several epics moved in one second, or a turn of the Inbox), which a
 * reader takes as any. Empty: nothing new. Pure but for `known`, which it updates.
 */
export function heardEpics(known: Map<string, number>, content: readonly ContentChange[] | undefined, sources: readonly string[]): (string | null)[] {
  const moved = new Set<string | null>()
  for (const one of content ?? []) {
    if (!sources.includes(one.source)) continue
    const key = `${one.source}\u0001${one.epic ?? '*'}`
    const at = Date.parse(one.at)
    if (Number.isNaN(at)) continue
    const had = known.get(key)
    if (had !== undefined && at <= had) continue
    known.set(key, at)
    moved.add(one.epic ?? null)
  }
  return [...moved]
}
