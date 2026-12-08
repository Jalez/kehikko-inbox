import { recordReadResult, stepsStatusResult } from 'kehikot-module-protocol'
import { z } from 'zod'

import type { StepNow, StepRecordRow } from '../turns.ts'
import type { Request } from './inbox-api.ts'

/**
 * Whose turn the open project's steps are, and what their records say today, asked of the host:
 * `epics.list`, `steps.list` for the titles, `steps.status` (protocol 2.119.0, under `steps:read`) and
 * `record.read` (2.124.0, `steps:read`). Reads only: nothing here is a press, and nothing read is kept
 * anywhere but on the screen. Every answer is read one entry at a time; what does not read costs that
 * entry, never the list.
 */

/** Whether the host said it answers whose turn steps are. Only a host that said so is asked. */
export const answersTurns = (answers: readonly string[] | null | undefined): boolean => Array.isArray(answers) && answers.includes('steps.status')

/** Whether the host said it keeps a step's record. */
export const answersRecords = (answers: readonly string[] | null | undefined): boolean => Array.isArray(answers) && answers.includes('record.read')

const epicsEnvelope = z.object({ epics: z.array(z.unknown()).catch([]) })
const epicOf = z.object({ slug: z.string().min(1), title: z.string().optional() })
const stepsEnvelope = z.object({ steps: z.array(z.unknown()).optional().catch(undefined) }).passthrough()
const stepOf = z.object({ module: z.string().min(1), id: z.string().min(1), title: z.string().optional() })

const entries = <S extends z.ZodTypeAny>(list: readonly unknown[], schema: S): z.infer<S>[] =>
  list.flatMap((one) => {
    const got = schema.safeParse(one)
    return got.success ? [got.data] : []
  })

/** The most epics read at once: a project with more is read for the first so many. */
export const EPICS_READ = 24

/**
 * Every step of the open project's epics (or of `only`), with whose turn the host says it is. An epic
 * that cannot be read is left out, and not one read is thrown; `steps.list` that fails costs only the titles.
 */
export async function readTurns(request: Request, only: string | null = null): Promise<StepNow[]> {
  const epics = only
    ? [{ slug: only, title: undefined as string | undefined }]
    : entries(epicsEnvelope.parse(await request('epics.list', {})).epics, epicOf).slice(0, EPICS_READ)
  const failed: unknown[] = []
  const each = await Promise.all(
    epics.map(async ({ slug, title }) => {
      const [status, listed] = await Promise.all([
        request('steps.status', { epic: slug }).then((got) => stepsStatusResult.parse(got).steps),
        request('steps.list', { epic: slug }).then(
          (got) => entries(stepsEnvelope.parse(got).steps ?? [], stepOf),
          () => [],
        ),
      ]).catch((error: unknown) => {
        failed.push(error)
        return [[], []] as const
      })
      const titles = new Map(listed.map((one) => [`${one.module}\u0001${one.id}`, one.title?.trim()]))
      return status.map(
        (one): StepNow => ({
          module: one.module,
          epic: slug,
          epicTitle: title?.trim() || slug,
          id: one.id,
          title: titles.get(`${one.module}\u0001${one.id}`) || one.id,
          turn: one.turn,
          why: one.why,
          runs: one.runs,
          ...(one.decision ? { decision: one.decision } : {}),
        }),
      )
    }),
  )
  /* Not one epic read: the host does not answer it after all, and the list is drawn as before. */
  if (epics.length > 0 && failed.length === epics.length) throw failed[0]
  return each.flat()
}

/** The most steps whose records Today reads. */
export const RECORDS_READ = 60

/** Today's rows of these steps' records, from `since` on. A record that cannot be read is left out. */
export async function readRecords(request: Request, steps: readonly StepNow[], since: number): Promise<StepRecordRow[]> {
  const at = new Date(since).toISOString()
  const each = await Promise.all(
    steps.slice(0, RECORDS_READ).map((step) =>
      request('record.read', { step: { module: step.module, epic: step.epic, id: step.id }, since: at }).then(
        (got) => recordReadResult.parse(got).rows.map((row): StepRecordRow => ({ step, row })),
        () => [],
      ),
    ),
  )
  return each.flat()
}
