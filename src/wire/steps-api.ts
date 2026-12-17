import { recordReadResult } from 'kehikot-module-protocol'
import { z } from 'zod'

import type { StepNamed, StepRecordRow } from '../turns.ts'
import type { Request } from './inbox-api.ts'

/**
 * What the open project's step records say today, asked of the host when a person opens Today: `epics.list` and
 * `steps.list` for the steps and their titles, and `record.read` (protocol 2.124.0, `steps:read`). Reads only, and
 * nothing read is kept anywhere but on the screen. Every answer is read one entry at a time; what does not read costs
 * that entry, never the list.
 */

/** Whether the host is one that says whose turn things are (protocol 2.119.0): now is drawn in its groups, with Today under it. */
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

/** Every step of the open project's epics (or of `only`), by name. An epic that cannot be read is left out. */
export async function readSteps(request: Request, only: string | null = null): Promise<StepNamed[]> {
  const epics = only
    ? [{ slug: only, title: undefined as string | undefined }]
    : entries(epicsEnvelope.parse(await request('epics.list', {})).epics, epicOf).slice(0, EPICS_READ)
  const each = await Promise.all(
    epics.map(({ slug, title }) =>
      request('steps.list', { epic: slug }).then(
        (got) =>
          entries(stepsEnvelope.parse(got).steps ?? [], stepOf).map((one): StepNamed => ({ module: one.module, epic: slug, epicTitle: title?.trim() || slug, id: one.id, title: one.title?.trim() || one.id })),
        () => [],
      ),
    ),
  )
  return each.flat()
}

/** The most steps whose records Today reads. */
export const RECORDS_READ = 60

/** Today's rows of these steps' records, from `since` on. A record that cannot be read is left out. */
export async function readRecords(request: Request, steps: readonly StepNamed[], since: number): Promise<StepRecordRow[]> {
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
