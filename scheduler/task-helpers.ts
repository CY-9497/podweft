import { encodeLedger } from '../engine/codec'
import type { TransitionTask, DispatchJob } from './transition-types'
import { assignment } from './assignment'
import { nonempty, at } from './collections'

export const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00')
export const dump = (x: unknown) => encodeLedger(x, { ensure_ascii: false, sort_keys: true })

// A helper or an independent check cannot replace the assigned role's evidence.
export function save_proof(
  t: TransitionTask,
  job: Pick<DispatchJob, 'role' | 'ref' | 'jointCheck' | 'parentRef'>,
  completed: unknown,
) {
  if (job.jointCheck || job.parentRef || job.role !== assignment(t) || t.stage === 'build') return null
  const target = t.stage === 'test' ? t : at(t, 'repair')
  const key = t.stage + 'Ref'
  Reflect.deleteProperty(target, key)
  if (nonempty(completed)) Reflect.set(target, key, at(job, 'ref'))
  return null
}
export function reset_check(t: object) {
  for (const key of ['verification', 'inlineProof', 'testRef', 'runtimeProof', 'tester'])
    Reflect.deleteProperty(t, key)
  return null
}
