import { HOLD, CLOSED } from '../engine/queue-policy'
import { val, names } from './fields'
import { ensure, nonempty } from './collections'
import { waits } from './assignment'
import { reset_check } from './task-helpers'
import * as policy from './routing_policy'
import type { TransitionTask, TransitionEvent } from './transition-types'
type Batch = TransitionTask & {
  smallBatch?: boolean
  batchBase?: string
  batchExtended?: boolean
  batches?: (Record<string, unknown> & { criteria: string[] })[]
  smoke?: unknown
  workspace?: { base?: string }
}
type Append = Extract<TransitionEvent, { op: 'append' }> & { independentRequired?: boolean }
export function append_small(t: Batch, x: Append) {
  ensure(
    t.smallBatch &&
      t.projectId === x.projectId &&
      t.mode === 'delivery' &&
      x.risk === 'low' &&
      x.exposure !== 'high' &&
      !x.independentRequired &&
      !HOLD.has(t.stage) &&
      !CLOSED.has(t.stage) &&
      !nonempty(t.checkStop) &&
      !nonempty(t.recoveryLimit),
    '仅允许同项目、同授权、同验收边界的小项加入活动批次',
  )
  const added = names(x, 'criteria')
  const prior = new Set([
    ...(t.batches ?? []).flatMap((b) => b.criteria),
    ...t.criteria,
    ...(t.nextBatch ?? []),
  ])
  ensure(!added.some((a) => prior.has(a)), '小项重复，请沿用原编号')
  const early = ['queued', 'plan'].includes(t.stage) && !nonempty(t.jobs) && !nonempty(waits(t))
  // Once validation or a second batch starts, keep the current acceptance scope frozen.
  const safe =
    t.stage === 'build' &&
    x.compatible === true &&
    !nonempty(t.verification) &&
    !t.candidate &&
    !nonempty(t.handoffs) &&
    !t.batchExtended &&
    !nonempty(t.smoke) &&
    !t.rounds &&
    !Object.values(t.jobs).some((j) => j.jointCheck || nonempty(j.before) || nonempty(j.after)) &&
    t.workspace?.head === (t.batchBase ?? t.workspace?.base)
  const deferred = !(early || safe) || nonempty(t.nextBatch) || !!x.defer
  if (deferred) (t.nextBatch ??= []).push(...added)
  else t.criteria.push(...added)
  policy.extend(t, x, deferred)
  if (!deferred && !early) t.batchExtended = true
  val(x, 'note')
  return null
}
export function advance_batch(t: Batch) {
  if (!t.smallBatch || t.stage !== 'done') return null
  const snapshot: Record<string, unknown> & { criteria: string[] } = { criteria: t.criteria }
  for (const k of [
    'version',
    'candidate',
    'codeReview',
    'testRef',
    'evidence',
    'build',
    'verification',
    'runtimeProof',
    'assessment',
    'checks',
    'touches',
  ]) {
    if (Object.hasOwn(t, k)) snapshot[k] = Reflect.get(t, k)
  }
  ;(t.batches ??= []).push(snapshot)
  if (!t.nextBatch?.length) return null
  reset_check(t)
  for (const k of ['build', 'batchExtended', 'lastStep', 'waitingGrant']) Reflect.deleteProperty(t, k)
  if (t.workspace) t.batchBase = t.workspace.head
  policy.reset(t, {}, true)
  delete t.codeReview
  delete t.codeReviewRequired
  delete t.reviewRisk
  t.criteria = t.nextBatch
  delete t.nextBatch
  Object.assign(t, {
    stage: 'plan',
    version: t.version + 1,
    rounds: 0,
    causes: {},
    candidate: '',
    evidence: '',
    next: '上一批已通过，在本卡继续下一批计划',
  })
  return null
}
