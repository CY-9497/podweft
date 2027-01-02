import type { Workflow } from '../engine/workflow'
import { ensure } from './collections'
import type { Stage } from './transition-types'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { QA, REVIEWER } from './roles'
interface Target {
  stage: Stage
  previous?: Stage
  owner: string
  next: string
  workflow?: Pick<Workflow, 'failure' | 'business' | 'policyPending'>
  jobs: object
}
// Both act review and raw release must use the same semantics. The delivery
// of a rejection is complete and must pass the native receipt check.
export function checkBusinessResult(
  flow: Workflow | undefined,
  job: { flowStage?: number; flowRevision?: string; role: string } | undefined,
  event: {
    result?: string
    completed?: boolean
    confirmed?: boolean
    reviewed?: boolean
    receipt?: unknown
    outcome?: unknown
    smokeStatus?: unknown
    results?: unknown
  },
) {
  if (flow?.business)
    ensure(
      event.outcome === undefined && event.smokeStatus === undefined && event.results === undefined,
      '业务节点请用 result=PASS 或 FAIL，不能混用 outcome、smokeStatus 或 results',
    )
  if (event.result === undefined) return
  ensure(
    flow?.business &&
      (event.result === 'PASS' || event.result === 'FAIL') &&
      event.completed === true &&
      event.confirmed === true &&
      event.reviewed === true &&
      typeof event.receipt === 'string' &&
      !!event.receipt.trim(),
    '业务结论须有完整交付、核实标记和原岗位 receipt',
  )
  if (event.result === 'FAIL')
    ensure(
      flow &&
        job &&
        job.flowStage === flow.current &&
        job.flowRevision === flow.revision &&
        flow.stages[flow.current]?.some(
          (n, i) => n.kind === 0 && n.role === job.role && !flow.completed.includes(i),
        ),
      '仅当前业务执行节点可打回，修订交付不改变原结论',
    )
}
// Wait for the verdict. Pausing on the first receipt would strand parallel jobs,
// skip failure attribution and suppress the owner's independent decision.
export function applyFailurePolicy(
  t: Target,
  event: { op: string; result?: string; choice?: string; decision?: string },
) {
  const f = t.workflow?.failure
  if (!f || CLOSED.has(t.stage) || HOLD.has(t.stage) || t.stage === 'escalate') return
  const business =
    t.workflow?.business && event.op === 'release' && (event.result === 'FAIL' || t.workflow.policyPending)
  if (Object.keys(t.jobs).length) {
    if (business && t.workflow) t.workflow.policyPending = true
    return
  }
  if (business && t.workflow) delete t.workflow.policyPending
  const confirmed =
    business ||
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
