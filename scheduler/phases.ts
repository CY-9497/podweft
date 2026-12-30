import { ensure } from './collections'
import { names, val } from './fields'
import type { TransitionTask } from './transition-types'
export type Phase = { criteria: string[]; label?: string }
export function recordIssue(t: TransitionTask, result: 'FAIL' | 'BLOCKED') {
  if (!t.currentPhase && !t.phaseQueue?.length) return
  ;(t.phaseIssues ??= []).push({ version: t.version, criteria: [...t.criteria], result })
}
export function enqueue(t: TransitionTask, queue: Phase[]) {
  ensure(Array.isArray(queue) && queue.length > 0, 'phaseQueue 需要非空阶段数组')
  ensure(!t.nextBatch?.length && !t.smallBatch, '阶段队列不能与小改合批混用')
  const ids = new Set([...t.criteria, ...(t.phaseQueue ?? []).flatMap((p) => p.criteria)])
  const added = queue.map((p) => {
    ensure(
      p && typeof p === 'object' && Object.keys(p).every((k) => k === 'criteria' || k === 'label'),
      '阶段只传 criteria 和可选 label',
    )
    const criteria = names(p, 'criteria')
    for (const id of criteria) {
      ensure(!ids.has(id), '阶段验收编号重复，请核对已登记的阶段')
      ids.add(id)
    }
    return { criteria, ...(p.label === undefined ? {} : { label: val(p, 'label', 100) }) }
  })
  t.phaseQueue = [...(t.phaseQueue ?? []), ...added]
  t.currentPhase ??= t.criteria.join('、')
  return null
}
