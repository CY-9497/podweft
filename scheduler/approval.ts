import { omit, revisionRoles } from './workflow-guard'
import { isDeepStrictEqual } from 'node:util'
import { HOLD, CLOSED } from '../engine/queue-policy'
import { workflowNext, recordStep, type Workflow } from '../engine/workflow'
import { waits } from './assignment'
import * as caseChanges from './case_changes'
import { ensure, nonempty, ValueError } from './collections'
import { val, names } from './fields'
import { busy, decided } from './ops_guard'
import { LABELS } from './review-policy'
import {
  pending,
  start,
  type Request,
  type Reviewing,
  type Proposal,
  type ScopeHistory,
} from './review-state'
import { configure, reset } from './routing_policy'
import { reset_check, now } from './task-helpers'
import type { TransitionEvent, TransitionTask } from './transition-types'

export { LABELS, FIELDS, options, policy } from './review-policy'
export { pending, start }
export { ask, update } from './review-card'

type Task = Reviewing & {
  workflow?: Workflow
  integrationOwner?: unknown
  changes?: ScopeHistory[]
  decisions?: (Request & { replyRef: string; choice: string; feedback: string; at: string })[]
  repairExtensions?: { request: string; rounds: number; reason: string }[]
}
interface Action {
  job?: string
  op: string
  result?: string
  wholeTask?: boolean
  verification?: string
  role?: string
  dataMode?: string
  buildTool?: string
  resources?: string[]
}
type Intent =
  | { awaiting: 'user'; reviewStep: string; request: string; artifact: string }
  | { awaiting: 'change-review' }
  | { nextAction: 'prepare-review'; reviewStep: string }
  | Record<string, never>

export function intent(t: Task): Intent {
  const a = t.approval
  if (a) return { awaiting: 'user', reviewStep: a.step, request: a.id, artifact: a.artifact }
  if ([t.handoffs, t.recoveryLimit, t.slotWait, t.accountWait, t.jobs].some(nonempty)) return {}
  if (nonempty(t.changeDraft) && !HOLD.has(t.stage) && !CLOSED.has(t.stage))
    return { awaiting: 'change-review' }
  const step = pending(t)
  if (t.stage === 'plan' && step && !nonempty(t.workspaceWait))
    return { nextAction: 'prepare-review', reviewStep: step }
  if (
    ['plan', 'build', 'test', 'fix'].includes(t.stage) &&
    !step &&
    !t.workspaceWait &&
    !busy(t) &&
    workflowNext(t.workflow)?.reviewStep
  )
    return { nextAction: 'prepare-review', reviewStep: 'workflow' }
  return {}
}

export function guard(t: Task, x: Action) {
  const { op } = x
  const step = pending(t)
  const prior = x.job ? waits(t)[x.job.trim()] : undefined
  const writes = (v?: Pick<Action, 'buildTool' | 'dataMode' | 'resources'>) =>
    v?.buildTool ||
    v?.dataMode === 'write' ||
    v?.dataMode === 'create' ||
    v?.resources?.some((k) => k.trim().toLowerCase().startsWith('file:'))
  const authors = revisionRoles(t.workflow)
  const revision = op === 'reserve' && x.role && authors.includes(x.role)
  const commitRevision = op === 'commit' && x.job && authors.includes(t.jobs[x.job]?.role)
  if (
    !revision &&
    !commitRevision &&
    workflowNext(t.workflow)?.reviewStep &&
    ((op === 'reserve' && (writes(x) || writes(prior))) ||
      ['build', 'candidate', 'commit', 'integrate', 'adopt', 'reconcile-branch'].includes(op) ||
      (op === 'verdict' && x.result === 'PASS'))
  )
    throw new ValueError('当前流程确认尚未完成，先提交本步材料并核实用户答复')
  if (nonempty(t.approval)) {
    ensure(
      ['answer', 'sync', 'note', 'cancel', 'guides', 'authority'].includes(op),
      '等待本次明确答复，不能代批或直接恢复',
    )
    if (op === 'cancel') ensure(x.wholeTask === true, '需明确取消整单，审批选项使用 answer')
  }
  if (nonempty(t.changeDraft)) {
    if (
      [
        'build',
        'commit',
        'candidate',
        'integrate',
        'verdict',
        'reserve',
        'append',
        'revise',
        'review',
        'ruling',
        'review-decision',
      ].includes(op) &&
      !(op === 'reserve' && x.role && Object.hasOwn(t.handoffs ?? {}, x.role))
    )
      throw new ValueError('先核对待处理的增量，保留原实现')
    if (op === 'cancel')
      ensure(x.wholeTask === true, '如需取消整单请核实用户选择；仅放弃增量用 change 重新提交后答复')
  }
  if (step && ['build', 'commit', 'candidate', 'integrate', 'adopt', 'reconcile-branch'].includes(op))
    throw new ValueError('先完成本单审批 · ' + LABELS[step])
  if (op === 'build' && ['L', 'XL'].includes(t.review?.size ?? ''))
    ensure(
      x.verification === undefined || x.verification === 'independent' || x.verification === 'design',
      '较大研发交付保留独立验收',
    )
  if (step && op === 'reserve') {
    if (t.stage === 'plan' && ['prototype', 'experience'].includes(step))
      ensure(x.role !== '测试工程师', '原型由前端自检后交负责人按授权核实，不派测试工程师')
    ensure(
      t.stage === 'plan' &&
        x.dataMode !== 'write' &&
        !x.buildTool &&
        !(x.resources ?? []).some((k) => k.trim().toLowerCase().startsWith('file:')),
      '待审时只做分析、设计和独立原型，不写业务源码',
    )
  }
  if (op === 'revise' && t.projectId)
    ensure(
      ['plan', 'queued'].includes(t.stage) && !nonempty(t.review?.accepted),
      '已有审批或正在实施，请使用 change 增量变更',
    )
  if (op === 'append' && t.review?.steps?.length)
    throw new ValueError('审批范围内的变更走 change，保留原有结论')
  return null
}

export function review(t: Task, x: { step: string; artifact: string; note: string }) {
  const step = val(x, 'step')
  if (step === 'workflow') {
    const stage = workflowNext(t.workflow)
    ensure(
      stage?.reviewStep === 'workflow' &&
        !pending(t) &&
        t.run &&
        ['plan', 'build', 'test', 'fix'].includes(t.stage),
      '核对当前流程的待确认步骤和原有审批',
    )
    return start(t, x, step, { workflowIndex: stage?.index, workflowRevision: stage?.revision })
  }
  ensure(step === pending(t) && t.stage === 'plan' && t.run, '审批阶段不符或已确认')
  return start(t, x, step)
}

type Change = Omit<TransitionEvent<'change'>, 'op' | 'risk'> & { risk?: string }
export function delta(t: Task, x: Change) {
  ensure(
    t.projectId &&
      ['build', 'test', 'fix', 'plan', 'diagnose', 'escalate'].includes(t.stage) &&
      ![t.recoveryLimit, t.integrationOwner, t.workspaceWait].some(nonempty),
    '当前不能应用新范围，先记录影响并核实执行现场',
  )
  const criteria = names(x, 'criteria')
  ensure(!criteria.some((k) => t.nextBatch?.includes(k)), '下一批项目不能重复计入')
  const proposal: Proposal = {
    criteria,
    impact: val(x, 'impact', 500),
    note: val(x, 'note', 600),
    affected: names(x, 'affected'),
    origin: val(x, 'origin', 240),
  }
  const original = new Set(t.criteria)
  const incoming = new Set(criteria)
  const affected = new Set(proposal.affected)
  ensure(
    proposal.affected.every((k) => original.has(k) || incoming.has(k)),
    '标明受影响的验收项',
  )
  ensure(
    [...original, ...incoming].every((k) => original.has(k) === incoming.has(k) || affected.has(k)),
    '新增、移除项必须纳入影响范围',
  )
  for (const k of ['touches', 'checks'] as const) if (Object.hasOwn(x, k)) proposal[k] = x[k]
  const draft = t.changeDraft
  if (Object.hasOwn(x, 'cases')) proposal.cases = x.cases
  else if (
    draft?.proposal.cases &&
    (['criteria', 'affected', 'origin', 'impact'] as const).every((k) =>
      isDeepStrictEqual(draft.proposal[k], proposal[k]),
    )
  )
    proposal.cases = draft.proposal.cases

  configure({ criteria }, proposal)
  caseChanges.validate(t, proposal)
  const needsReview = !(
    x.risk === 'low' &&
    x.reviewed === true &&
    !x.required &&
    !nonempty(t.review?.accepted) &&
    t.criteria.every((k) => incoming.has(k))
  )
  if ([t.jobs, t.checkStop, waits(t), t.handoffs].some(nonempty)) {
    ensure(!nonempty(draft), '已有待决变更，核对后合并')
    t.changeDraft = { proposal, required: needsReview }
    t.next = '先完成不受影响的工作，核实受影响派工后处理增量'
    return null
  }
  delete t.changeDraft
  if (!needsReview && !draft?.required) return apply_delta(t, proposal)
  return start(t, x, 'change', { proposal })
}

export function apply_delta(t: Task, p: Proposal) {
  const changes = (t.changes ??= [])
  changes.push({
    version: t.version,
    prior: t.criteria,
    candidate: t.candidate,
    evidence: t.evidence ?? '',
    testRef: t.testRef ?? null,
    stage: t.stage,
    ...p,
  })
  t.version++
  t.criteria = p.criteria
  t.candidate = ''
  t.evidence = ''
  t.next = '沿用已有实现，仅补变更与相关回归'
  reset(t, p)
  caseChanges.install(t, p)
  delete t.build
  delete t.lastStep
  reset_check(t)
  if (['plan', 'build', 'test'].includes(t.stage)) {
    t.stage = t.stage === 'plan' ? 'plan' : 'build'
    t.owner = '研发总负责人'
  } else if (t.repair) {
    delete t.repair.fixRef
    delete t.repair.diagnoseRef
    if (t.stage === 'escalate') {
      t.stage = 'diagnose'
      t.owner = '架构师'
      t.next = '保留缺陷次数，复核本次变更与未解决根因'
    }
  }
  if (t.repair && (t.repair.failed.some((k) => !t.criteria.includes(k)) || t.repair.owner === '测试工程师')) {
    t.stage = 'build'
    t.owner = '研发总负责人'
    delete t.repair
  }
  for (const d of Object.values(t.defects ?? {}))
    if (!t.criteria.includes(d.criterion) && d.state === 'open') d.state = 'scope-changed'
  return null
}

interface Reply {
  request: string
  choice: string
  replyRef: string
  note: string
  op?: string
}
export function answer(t: Task, x: Reply) {
  const a = t.approval
  if (!a || x.request !== a.id || a.version !== t.version || t.stage !== 'decision')
    throw new ValueError('找不到对应的待审版本，迟到答复不执行')
  const choice = val(x, 'choice')
  ensure(['approve', 'revise', 'hold', 'cancel'].includes(choice), '答复无效')
  const replyRef = val(x, 'replyRef', 240)
  const decisions = (t.decisions ??= [])
  ensure(!decisions.some((d) => d.replyRef === replyRef), '答复已经处理')
  const note = val(x, 'note', 600)
  decisions.push({ ...a, replyRef, choice, feedback: note, at: now() })
  if (choice === 'hold') {
    t.next = '暂缓，保留当前审批与已完成工作'
    return null
  }
  delete t.approval
  const { step } = a
  t.stage = a.prior
  t.next = note
  if (step === 'operations') return decided(t, a, choice)
  if (step === 'choice') {
    t.next =
      (choice === 'cancel'
        ? '放弃本方案，原需求保留'
        : choice === 'revise'
          ? '按用户意见修订本方案'
          : '按已确认方案继续') +
      ' · ' +
      note
    return null
  }
  if (a.workflowSkip) {
    const flow = t.workflow
    if (
      !flow ||
      step !== 'workflow' ||
      a.workflowIndex !== flow.current ||
      a.workflowRevision !== flow.revision
    )
      throw new ValueError('流程调整已过期')
    if (choice === 'approve') omit(flow, a.workflowSkip.role, a.workflowSkip.reason, a.id)
    else t.next = '保留原流程 · ' + note
    return null
  }
  if (choice === 'cancel') {
    if (step === 'change') {
      delete t.changeDraft
      t.next = '本次增量已取消，原计划继续'
    } else t.stage = 'canceled'
    return null
  }
  if (choice === 'revise') {
    if (step === 'workflow') recordStep(t.workflow, { op: 'answer', choice })
    // A user who requested changes owns the next review of that material.
    if (t.review && !t.review.manual?.includes(step)) (t.review.manual ??= []).push(step)
    if (step === 'repair' && t.authority) t.authority.repairUsed = t.version
    t.next = '原岗位只修订本次材料 · ' + note
    if (step === 'change') {
      if (!a.proposal) throw new ValueError('缺少字段 proposal')
      t.changeDraft = { proposal: a.proposal, required: true, feedback: note, artifact: a.artifact }
    }
    return null
  }
  if (step === 'workflow') {
    const flow = t.workflow
    if (
      !flow ||
      a.workflowIndex !== flow.current ||
      a.workflowRevision !== flow.revision ||
      workflowNext(flow)?.reviewStep !== 'workflow'
    )
      throw new ValueError('流程确认已过期')
    recordStep(flow, { op: x.op ?? '', choice: x.choice })
  } else if (step === 'change') {
    if (!a.proposal) throw new ValueError('缺少字段 proposal')
    delete t.changeDraft
    apply_delta(t, a.proposal)
  } else if (step === 'repair') {
    const extensions = (t.repairExtensions ??= [])
    extensions.push({ request: a.id, rounds: t.rounds, reason: note })
    t.stage = 'escalate'
    t.extraRepair = true
    t.owner = '研发总负责人'
    t.next = '已明确授权一次新方案，负责人核实后裁决'
    delete t.previous
  } else {
    if (!t.review?.accepted) throw new ValueError('缺少字段 accepted')
    t.review.accepted[step] = { artifact: a.artifact, request: a.id, version: a.version }
    const next = pending(t)
    t.next = next ? '准备 · ' + LABELS[next] : '已核实审批，按计划推进'
  }
  return null
}

// Preserve defect identity across reworded causes and scope changes.
export function track(t: TransitionTask, _x: unknown, failed: string[]) {
  const bugs = (t.defects ??= {})
  return failed.map((ac) => {
    let key = Object.keys(bugs).find((k) => bugs[k].criterion === ac && bugs[k].state !== 'passed')
    if (!key) {
      key = 'BUG-' + String(Object.keys(bugs).length + 1).padStart(2, '0')
      bugs[key] = { criterion: ac, attempts: 0, failures: 0, state: 'open' }
    }
    const bug = bugs[key]
    Object.assign(bug, {
      state: 'open',
      candidate: t.candidate,
      version: t.version,
      failures: bug.failures + 1,
    })
    return key
  })
}
export function retry(t: TransitionTask) {
  for (const key of t.repair?.defects ?? []) {
    const bug = t.defects?.[key]
    if (!bug) throw new ValueError('缺少字段 ' + key)
    bug.attempts++
  }
  return null
}
