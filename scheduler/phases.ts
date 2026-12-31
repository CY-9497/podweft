import { ensure } from './collections'
import { names, val } from './fields'
import type { TransitionTask } from './transition-types'
export type Phase = { criteria: string[]; label?: string }
export { recordedPhaseBlock } from '../engine/report-phase'
export const blockHint =
  '已登记当前候选受阻。条件已恢复时补验。若计划允许保留未验证结论，用 act phase-blocked，传 reviewed=true、evidence 和 note。勿重复 decide 或直接 reopen。'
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
