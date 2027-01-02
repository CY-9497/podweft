import {
  revisionTasks,
  finishNode,
  isCheck,
  recordStep,
  workflowNext,
  type Workflow,
} from '../engine/workflow'
import { LEAD } from '../engine/labels'
import { ensure, nonempty, ValueError } from './collections'
import { val } from './fields'
import { waits } from './assignment'
import { pending, start, type Reviewing } from './review-state'
import { QA, REVIEWER } from './roles'
import type { TransitionTask, TransitionEvent } from './transition-types'

type Skip = TransitionEvent<'workflow-skip'>
const remaining = (flow: Workflow) =>
  flow.stages
    .slice(flow.current)
    .flatMap((group, n) => group.filter((_, i) => n > 0 || !flow.completed.includes(i)))

// After a rejected approval, only the authors of the material can revise it.
// This does not rewind the stage or count a revision as the user's approval.
export function revisionRoles(flow?: Workflow) {
  return revisionTasks(flow).map((n) => n.role)
}
// The original SOP still owns evidence, code review and recovery. A template
// can add constraints but cannot substitute for any of those checks.
export function requireWorkflow(t: TransitionTask, event: TransitionEvent) {
  const flow = t.workflow
  if (!flow) return
  const next = workflowNext(flow)
  if (!next) throw new ValueError('流程快照无效，请核对本单流程')
  const { tasks, step } = next
  const finalLead = flow.current === flow.stages.length - 1 && tasks.length === 1 && tasks[0].role === LEAD
  if (event.op === 'verdict' && event.result === 'PASS') {
    ensure(flow.current === flow.stages.length || finalLead, '流程未完成，不能通过 · ' + step)
  }
  if (event.op === 'candidate' && tasks.length && !finalLead) {
    ensure(
      tasks.some(isCheck) && tasks.every((n) => isCheck(n) || n.kind === 1),
      '流程未完成，暂不能提交候选 · ' + step,
    )
  }
  if (event.op !== 'reserve') return
  const role = val(event, 'role')
  if (flow.business) {
    if (flow.failure) {
      const authors = revisionRoles(flow)
      const revising = authors.includes(role)
      const failed = [flow.failure, ...(flow.otherFailures ?? [])].map((f) => f.role)
      const active = [
        ...Object.values(t.jobs),
        ...Object.values(waits(t)),
        ...Object.values(t.checkStop ?? {}),
      ]
      ensure(
        !(flow.policyPending && (revising || failed.includes(role))) &&
          !active.some((job) =>
            revising ? failed.includes(job.role) : failed.includes(role) && authors.includes(job.role),
          ),
        '先核实在途派工和修订回执，再派修订或复审',
      )
    }
    ensure(
      !event.restartFor &&
        !event.parentRef &&
        !event.jointCheck &&
        (tasks.some((n) => n.kind === 0 && n.role === role) || revisionRoles(flow).includes(role)),
      '只能派给当前业务节点或原修订岗位',
    )
    return
  }
  if (
    (role === 'Worker' && event.parentRef) ||
    event.restartFor ||
    t.stage === 'fix' ||
    t.stage === 'diagnose'
  )
    return
  const current = tasks.find((n) => n.role === role)
  if (current && isCheck(current)) ensure(t.stage === 'test', '先冻结候选版本，再按流程验收或审查')
  if (flow.mode !== 'strict') return
  // devcheck.prepare still checks the original owner, version and read-only resources.
  if (event.jointCheck === true || revisionRoles(flow).includes(role)) return
  // A missing test or review node never waives an independent check required
  // by the base SOP, including a recheck of a new candidate after a fix.
  if (
    t.stage === 'test' &&
    (role === QA || role === REVIEWER) &&
    !remaining(flow).some((n) => n.role === role)
  )
    return
  ensure(
    current && current.kind !== 1 && role !== LEAD,
    '严格流程仅可派当前未完成岗位 · ' + (step || '已完成'),
  )
}
export function skipWorkflow(t: Reviewing, event: Skip) {
  const flow = t.workflow
  if (!flow || flow.current !== event.workflowIndex || !['plan', 'build'].includes(t.stage) || !t.run)
    throw new ValueError('请核对当前流程阶段')
  ensure(
    !pending(t) &&
      ![
        t.approval,
        t.changeDraft,
        t.jobs,
        waits(t),
        t.checkStop,
        t.handoffs,
        t.recoveryLimit,
        t.workspaceWait,
        t.repair,
        flow.failure,
      ].some(nonempty),
    '先核实审批、派工及失败记录',
  )
  const role = val(event, 'role'),
    reason = val(event, 'note', 500)
  const node = workflowNext(flow)?.tasks.find((n) => n.role === role)
  if (!node || node.kind !== 0 || role === QA || role === REVIEWER || role === LEAD)
    throw new ValueError('只允许调整当前待执行的普通岗位')
  if (flow.mode === 'strict') {
    return start(
      t,
      {
        note: '申请跳过流程节点「' + node.label + '」 · ' + role + ' · ' + reason,
        artifact: node.work || node.label,
      },
      'workflow',
      {
        workflowIndex: flow.current,
        workflowRevision: flow.revision,
        workflowSkip: { role, reason },
      },
    )
  }
  omit(flow, role, reason)
  t.next = '已记录流程调整 · ' + reason
  return null
}

export function omit(flow: Workflow, role: string, reason: string, request?: string) {
  const stage = flow.current,
    group = flow.stages[stage]
  const index = group?.findIndex((n, i) => n.role === role && !flow.completed.includes(i))
  ensure(index >= 0, '流程节点已变化')
  ;(flow.skipped ??= []).push({
    stage,
    role,
    label: group[index].label,
    reason,
    ...(request ? { request } : {}),
  })
  finishNode(flow, index)
}

// Batch and phase advances enter plan directly. Consume the same initial lead
// step as a normal plan without importing a newly published template.
export function restartWorkflow(flow: Workflow) {
  flow.current = 0
  flow.completed = []
  delete flow.failure
  delete flow.otherFailures
  delete flow.policyPending
  delete flow.skipped
  recordStep(flow, { op: 'plan' })
}
