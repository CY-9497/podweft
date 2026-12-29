import type { Workflow } from '../engine/workflow'
import type { Stage } from './transition-types'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { QA, REVIEWER } from './roles'
interface Target {
  stage: Stage
  previous?: Stage
  owner: string
  next: string
  workflow?: Pick<Workflow, 'failure'>
  jobs: object
}
// Wait for the verdict. Pausing on the first receipt would strand parallel jobs,
// skip failure attribution and suppress the owner's independent decision.
export function applyFailurePolicy(
  t: Target,
  event: { op: string; result?: string; choice?: string; decision?: string },
) {
  const f = t.workflow?.failure
  if (!f || Object.keys(t.jobs).length || CLOSED.has(t.stage) || HOLD.has(t.stage) || t.stage === 'escalate')
    return
  const confirmed =
    (event.op === 'verdict' && event.result === 'FAIL' && f.role === QA) ||
    (event.op === 'answer' && event.choice === 'revise' && f.role === '用户') ||
    (event.op === 'review-decision' && event.decision === 'fix' && f.role === REVIEWER)
  if (!confirmed) return
  const action = {
    return: '按证据退回原责任岗',
    decide: '负责人核定修复范围',
    hold: '按流程暂缓，核实恢复条件后续办',
  }[f.action]
  t.next = (f.label + ' · ' + action + ' · ' + t.next).slice(0, 500)
  if (f.action === 'hold') {
    t.previous = t.stage
    t.stage = 'paused'
  }
}
