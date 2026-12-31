import { decideReview } from './code-review'
import { enqueue, recordIssue, recordedPhaseBlock, blockHint } from './phases'
import { gaps } from './handoff'
import { scopeValue, inferScope } from './session-policy'
import { assignment, waits } from './assignment'
import { engineer, route_failure } from './failure'
import { HOLD } from '../engine/queue-policy'
import { names, val } from './fields'
import { QA } from './roles'
import { reset_check } from './task-helpers'
import { at, ensure, equal, nonempty, ValueError, type Connection } from './runtime'
import * as approval from './approval'
import * as casebook from './casebook'
import { requireCoverage } from './case_changes'
import * as delivery from './delivery-evidence'
import * as devcheck from './devcheck'
import * as evolution from './evolution'
import { reconcileRounds } from './followup'
import * as policy from './routing_policy'
import { candidate, verdict } from './transition-verdict'
import type { Hold, TransitionEvent, TransitionTask } from './transition-types'

type StageEvent = TransitionEvent<
  | Hold
  | 'phase-blocked'
  | 'cancel'
  | 'resume'
  | 'reassign'
  | 'revise'
  | 'plan'
  | 'build'
  | 'independent'
  | 'candidate'
  | 'verdict'
  | 'review-decision'
  | 'route'
  | 'ruling'
>

export function reopen(t: TransitionTask, event: TransitionEvent<'reopen'>): null {
  ensure(event.workType !== 'maintenance', 'Git 维护用独立关联单，无需重开研发任务')
  ensure(!nonempty(t.jobs) && !nonempty(t.checkStop) && !nonempty(waits(t)), '有在途或未核实的结果，先核对')
  ensure(!recordedPhaseBlock(t), blockHint)
  ensure(t.stage === 'done', '只允许重新打开已验收的需求，取消后另建关联需求')
  const previousMode = Object.hasOwn(t, 'mode') ? t.mode : 'delivery'
  const mode = Object.hasOwn(event, 'mode') ? event.mode : previousMode
  ensure(mode === 'delivery' || mode === 'report', '核实本次授权范围')
  if (mode && mode !== previousMode) {
    if (t.projectId && mode === 'delivery' && event.workType !== 'research') {
      ensure(
        Object.hasOwn(event, 'size') && Object.hasOwn(event, 'hasUI'),
        '由报告进入实施先按本次授权重新判定规模和审批',
      )
    }
    const scopeReason: string = val(event, 'scopeReason')
    t.mode = mode
    t.scopeReason = scopeReason
  }
  if (t.review?.steps?.length) {
    const prior = (t.priorReviews ??= [])
    prior.push(at(t.review, 'accepted'))
    t.review.accepted = {}
  }
  if (t.maintenance && nonempty(t.maintenance)) {
    const prior = (t.priorMaintenance ??= [])
    prior.push(t.maintenance)
    delete t.maintenance
    ensure(
      Object.hasOwn(event, 'criteria') && Object.hasOwn(event, 'size') && Object.hasOwn(event, 'hasUI'),
      '维护后恢复研发，请按实际研发范围重新标明本次需求及规模',
    )
  }
  evolution.reopen(t, event)
  delete t.currentPhase
  delete t.sessionScope
  delete t.testMode
  delete t.blind
  if (t.phaseQueue?.length) {
    ensure(equal(t.criteria, t.phaseQueue[0].criteria), '上轮仍有排队阶段，请按原队首续办')
    const resumed = t.phaseQueue.shift()!
    t.currentPhase = resumed.label ?? t.criteria.join('、')
  } else delete t.phaseIssues
  if (event.phaseQueue !== undefined) enqueue(t, event.phaseQueue)
  // Reopening starts another request version. An exception was granted only
  // to the original request, so restore its frozen role defaults.
  if (t.authority?.override) {
    delete t.authority.override
    t.authority.revision++
  }
  policy.reset(t, event)
  delete t.codeReview
  delete t.codeReviewRequired
  delete t.reviewRisk
  delete t.reportedFailures
  delete t.reportGaps
  delete t.externalClosure
  delete t.extraRepair
  delete t.repair
  reset_check(t)
  const next: string = val(event, 'note')
  t.stage = 'plan'
  t.version++
  t.candidate = ''
  t.evidence = ''
  t.rounds = 0
  t.causes = {}
  t.owner = '研发总负责人'
  t.next = next
  return null
}

function cancel(t: TransitionTask, event: TransitionEvent<'cancel'>): null {
  ensure(!nonempty(t.checkStop), '先核实副作用，不能通过取消提前释放资源')
  delete t.slotWait
  delete t.handoffs
  delete t.recoveryLimit
  delete t.accountWait
  delete t.checkStop
  delete t.workspaceWait
  delete t.approval
  t.next = val(event, 'note')
  t.stage = 'canceled'
  return null
}

function resume(t: TransitionTask, event: TransitionEvent<'resume'>, db: Connection | null): null {
  ensure(HOLD.has(t.stage), '当前状态无需恢复')
  if (nonempty(t.recoveryLimit)) {
    val(event, 'userDecision')
    delete t.recoveryLimit
  }
  ensure(
    !(nonempty(t.repair) && t.rounds >= 3 && !t.extraRepair && t.previous === 'escalate'),
    '返工已用完，请提交新方案由用户决定是否再试一次或取消',
  )
  ensure(!nonempty(t.checkStop), '请先逐项 checked 核实停止现场')
  if (db) reconcileRounds(t, db)
  const previous: TransitionTask['stage'] = at(t, 'previous')
  delete t.previous
  t.next = val(event, 'note')
  t.stage = previous
  if (nonempty(t.pausedWorkspace)) {
    delete t.build
    delete t.testRef
    delete t.verification
    t.candidate = ''
    t.next = '重新申请主工作区，按最新基线核实验收范围'
  }
  return null
}

function reassign(t: TransitionTask, event: TransitionEvent<'reassign'>): null {
  ensure(t.stage === 'fix' || t.stage === 'test', '仅在主修或验收人员不可用时换岗')
  const old: string | null = assignment(t)
  let dest: string
  if (t.stage === 'test') {
    dest = val(event, 'tester')
    ensure(dest === QA, '独立验收由测试工程师完成')
    reset_check(t)
    t.tester = dest
  } else {
    dest = engineer(event, t)
    reset_check(t)
    ensure(dest !== old, '同岗位换聊天请用 replacementReason')
    const repair: NonNullable<TransitionTask['repair']> = at(t, 'repair')
    delete repair.fixRef
    repair.owner = dest
  }
  t.next = val(event, 'note')
  t.owner = dest
  return null
}

function revise(t: TransitionTask, event: TransitionEvent<'revise'>): null {
  ensure(
    !nonempty(t.repair) &&
      !nonempty(t.recoveryLimit) &&
      !nonempty(t.checkStop) &&
      !nonempty(t.handoffs) &&
      t.stage !== 'decision',
    '变更不能清空未结缺陷、待决策或中断记录',
  )
  delete t.slotWait
  if (nonempty(t.accountWait)) {
    t.scopeChange = val(event, 'scopeChange')
    ensure(!equal(new Set(names(event, 'criteria')), new Set(t.criteria)), '验收未变，不重置返工')
  }
  delete t.repair
  delete t.testRef
  delete t.previous
  delete t.accountWait
  delete t.recoveryLimit
  delete t.handoffs
  delete t.lastStep
  reset_check(t)
  const criteria: string[] = names(event, 'criteria')
  const next: string = val(event, 'note')
  t.stage = 'plan'
  t.version++
  t.criteria = criteria
  t.candidate = ''
  t.evidence = ''
  t.owner = '研发总负责人'
  t.next = next
  return null
}

function build(t: TransitionTask, event: TransitionEvent<'build'>, db: Connection | null): null {
  ensure(t.stage === 'plan', '请先定义方案及验收条件')
  const scope =
    event.sessionScope !== undefined
      ? scopeValue(event.sessionScope)
      : !t.projectId || event.repository
        ? inferScope(event)
        : undefined
  if (scope) t.sessionScope = scope
  if (event.blind !== undefined) {
    ensure(typeof event.blind === 'boolean', 'blind 传布尔值')
    t.blind = event.blind
  }
  if (event.testMode !== undefined) {
    ensure(
      ['business', 'reproduction', 'technical'].includes(event.testMode),
      'testMode 取 business、reproduction 或 technical',
    )
    t.testMode = event.testMode
  }
  ensure(!Object.hasOwn(event, 'copyFrom') || Object.hasOwn(event, 'fromItem'), '复制来源须关联原测试事项')
  if (Object.hasOwn(event, 'fromItem')) {
    const prior: { cases: NonNullable<TransitionTask['cases']>; source: TransitionTask['caseSource'] } =
      casebook.selected(db, t, event)
    ensure(
      Object.entries(prior.cases).every(([id, value]) => equal(event.cases?.[id], value)),
      '原定义已变化，重新确认本次范围',
    )
    t.caseSource = prior.source
  }
  // A bounded low-risk source change may use the implementing engineer's
  // same-version proof. An explicit independent request still wins.
  if (
    event.verification === undefined &&
    event.risk === 'low' &&
    t.strategy?.exposure === 'low' &&
    t.review?.size === 'S' &&
    t.workspace?.mode === 'write' &&
    event.integration === 'source' &&
    !t.independentRequired &&
    !t.workflow?.stages.some((group) => group.some((n) => n.kind === 2))
  ) {
    event = { ...event, verification: 'self', validation: 'source', role: event.role ?? t.owner }
  }
  policy.plan(t, event)
  if (
    t.projectId &&
    (event.verification ?? 'independent') === 'independent' &&
    event.integration !== 'source' &&
    nonempty(t.cases)
  ) {
    requireCoverage(t)
  }
  if (event.risk === 'high' || event.exposure === 'high') {
    const strategy = (t.strategy ??= {})
    strategy.exposure = 'high'
  }
  const independent = !Object.hasOwn(event, 'verification') || event.verification === 'independent'
  if (t.workflow?.stages.some((group) => group.some((n) => n.kind === 2)))
    ensure(independent, '当前流程要求独立验收')
  if (t.independentRequired) ensure(independent, '本单已明确独立核验')
  if (t.strategy?.exposure === 'high') ensure(independent, '高风险保留独立验收')
  if (event.codeReviewRequired !== undefined) {
    ensure(
      typeof event.codeReviewRequired === 'boolean' &&
        t.projectId &&
        t.workspace?.mode === 'write' &&
        t.mode === 'delivery',
      '代码审查仅用于代码交付，传 codeReviewRequired 布尔值',
    )
    if (event.codeReviewRequired) t.codeReviewRequired = true
  }
  delivery.plan_check(t, event)
  devcheck.configure(t, event)
  t.next = val(event, 'note')
  t.stage = 'build'
  return null
}

function independent(t: TransitionTask, event: TransitionEvent<'independent'>): null {
  ensure(nonempty(t.verification) && ['build', 'fix', 'test'].includes(t.stage), '原岗实测才需切换')
  if (t.stage === 'fix') {
    const repair: NonNullable<TransitionTask['repair']> = at(t, 'repair')
    if (t.verification?.kind === 'design') repair.tester = QA
    if (repair.owner === QA) {
      const owner: string = engineer(event, {})
      repair.owner = owner
      delete repair.fixRef
      t.owner = owner
    }
  }
  devcheck.transfer_self(t)
  reset_check(t)
  delete t.caseReport
  if (t.stage === 'test') {
    t.owner = QA
    t.tester = QA
    if (nonempty(t.cases) && t.build?.validation === 'runtime') t.build.caseDesign = true
  } else if (t.stage === 'build') {
    t.owner = '研发总负责人'
  }
  t.next = val(event, 'note')
  return null
}

function ruling(t: TransitionTask, event: TransitionEvent<'ruling'>): null {
  ensure(t.stage === 'escalate' && (t.rounds < 3 || t.extraRepair), '裁决不能绕过返工上限')
  ensure(
    event.reviewed === true && (t.repair?.reviewRef || t.testRef) && t.evidence,
    '负责人须核对本轮失败回执与证据，再记录裁决依据',
  )
  const repair: NonNullable<TransitionTask['repair']> = at(t, 'repair')
  const owner: string = engineer(event, t)
  repair.owner = owner
  if (nonempty(t.verification) && t.verification?.role !== owner) delete t.verification
  const plan: string = val(event, 'note')
  const failed = repair.failed
  ensure(
    !t.rulings?.some((r) => r.plan === plan && equal(new Set(r.failed), new Set(failed))),
    '同一失败项需调整处理方案',
  )
  const rulings = (t.rulings ??= [])
  rulings.push({ plan, failed })
  approval.retry(t)
  delete t.extraRepair
  repair.ruling = repair.reviewRef
    ? { note: plan, reviewRef: repair.reviewRef }
    : { note: plan, testRef: at(t, 'testRef') }
  t.stage = 'fix'
  t.rounds++
  t.owner = owner
  t.next = plan
  return null
}

function unsupported(_event: never): never {
  throw new ValueError('不支持的操作')
}

export function advance(t: TransitionTask, event: StageEvent, db: Connection | null): null {
  switch (event.op) {
    case 'cancel':
      return cancel(t, event)
    case 'resume':
      return resume(t, event, db)
    case 'blocked':
    case 'paused':
    case 'decision':
      if (t.stage === 'test' && event.op === 'blocked') delete t.testRef
      if (!HOLD.has(t.stage)) t.previous = t.stage
      t.next = val(event, 'note')
      t.stage = event.op
      return null
  }

  const previousBlock = recordedPhaseBlock(t)
  if (previousBlock && event.op === 'verdict' && event.result === 'BLOCKED') throw new ValueError(blockHint)
  const reconcileBlock = event.op === 'phase-blocked' && previousBlock
  ensure(
    reconcileBlock || !HOLD.has(t.stage) || (t.stage === 'decision' && event.op === 'revise'),
    '请先核实恢复条件',
  )
  ensure(!nonempty(t.handoffs) || event.op === 'revise', '有未接手的任务，先核实原派工')
  ensure(!nonempty(t.recoveryLimit) || event.op === 'revise', '接管次数已达上限，请转 decision')
  ensure(
    !nonempty(t.checkStop) || (event.op === 'verdict' && event.result === 'BLOCKED'),
    '先核实中断现场并逐项 checked',
  )
  ensure(!nonempty(waits(t)) || event.op === 'revise', '仍有资源排队项，先核实处理')
  switch (event.op) {
    case 'phase-blocked': {
      // Isolated reports can hit a prerequisite failure before any candidate
      // exists. No pass, test reference or development evidence is invented.
      ensure(
        t.mode === 'report' &&
          !t.projectId &&
          t.currentPhase &&
          event.reviewed === true &&
          !t.verification &&
          (reconcileBlock || ['plan', 'build', 'test'].includes(t.stage)) &&
          !t.approval &&
          !casebook.required(t) &&
          (reconcileBlock || !t.candidate || !!t.testRef),
        '仅限已核实且无在途的非项目分阶段报告。',
      )
      const missing = t.testRef ? gaps(t) : Object.fromEntries(t.criteria.map((k) => [k, 'BLOCKED']))
      if (t.testRef)
        ensure(
          t.stage === 'test' &&
            t.caseReport?.candidate === t.candidate &&
            Object.keys(missing).length &&
            Object.values(missing).every((v) => v === 'BLOCKED'),
          '仅可登记本候选已确认的阻塞。失败和通过仍需按原回执裁定。',
        )
      t.evidence = policy.safe(event.evidence, 500)
      t.next = val(event, 'note')
      t.reportGaps = missing
      recordIssue(t, 'BLOCKED')
      delete t.previous
      t.stage = 'done'
      t.owner = '研发总负责人'
      return null
    }
    case 'reassign':
      return reassign(t, event)
    case 'revise':
      return revise(t, event)
    case 'plan':
      ensure(t.stage === 'queued', '已受理')
      policy.plan(t, event)
      t.next = val(event, 'note')
      t.stage = 'plan'
      return null
    case 'build':
      return build(t, event, db)
    case 'independent':
      return independent(t, event)
    case 'candidate':
      return candidate(t, event)
    case 'review-decision':
      return decideReview(t, event)
    case 'verdict':
      return verdict(t, event)
    case 'route':
      ensure(t.stage === 'diagnose' && nonempty(t.repair?.diagnoseRef), '先核实定位回执')
      route_failure(t, event)
      return null
    case 'ruling':
      return ruling(t, event)
    default:
      return unsupported(event)
  }
}
