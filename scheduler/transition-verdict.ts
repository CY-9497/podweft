import { requireWorkflow } from './workflow-guard'
import { requireReview } from './code-review'
import { recordIssue } from './phases'
import * as evolution from './evolution'
import { delegatedStep } from './delegation'
import { assignment } from './assignment'
import { dump, reset_check } from './task-helpers'
import { names, val } from './fields'
import { QA } from './roles'
import { route_failure } from './failure'
import { at, ensure, equal, nonempty } from './runtime'
import * as approval from './approval'
import * as casebook from './casebook'
import { requireCoverage } from './case_changes'
import * as devcheck from './devcheck'
import { validateFailure } from './followup'
import * as receipt from './handoff'
import * as policy from './routing_policy'
import type { TransitionEvent, TransitionTask } from './transition-types'

type Verdict = TransitionEvent<'verdict'>

export function candidate(t: TransitionTask, event: TransitionEvent<'candidate'>): null {
  ensure(t.stage === 'build' || t.stage === 'fix', '当前不能提交候选版本')
  if (t.stage === 'fix' && nonempty(t.repair)) {
    ensure(t.repair?.fixRef, '缺少对应工程师的修复派工回执')
  }
  receipt.prepare(t, event)
  if (
    t.projectId &&
    !nonempty(t.verification) &&
    (event.validation === undefined || event.validation === 'runtime') &&
    (nonempty(t.cases) || t.intakeId)
  ) {
    requireCoverage(t)
  }
  devcheck.candidate(t, event)
  const id: string = val(event, 'candidate')
  ensure(!t.history?.includes(id), '使用新的唯一构建标识')
  const history = (t.history ??= [])
  history.push(id)
  delete t.assessment
  policy.reasons(t, event)
  const inline = nonempty(t.verification)
  const tester: string = inline ? at(t.verification, 'role') : QA
  ensure(!Object.hasOwn(event, 'tester') || event.tester === tester, '验收人不符，核实本轮验收方式')
  delete t.testRef
  t.stage = 'test'
  t.candidate = id
  t.next = inline ? (t.verification?.kind === 'design' ? '负责人复核设计文档' : '负责人核验实测') : '独立验收'
  t.owner = inline ? '研发总负责人' : tester
  t.tester = tester
  t.evidence = ''
  return null
}

function requirePassEvidence(t: TransitionTask) {
  if (!nonempty(t.verification) && casebook.required(t)) {
    ensure(casebook.valid(t) && t.caseReport?.file, '缺少测试设计或结果文档')
  }
  if (nonempty(t.cases)) {
    const covered = new Set(Object.values(t.cases ?? {}).map((c) => c.ac))
    ensure(equal(covered, new Set(t.criteria)), '有验收项缺用例')
  }
  const gaps: Record<string, string> = receipt.gaps(t)
  ensure(!nonempty(gaps), '必验场景缺证或验证方式不符 ' + dump(gaps))
}

function pass(t: TransitionTask, event: Verdict): null {
  const passed: string[] = names(event, 'passed')
  ensure(equal(new Set(passed), new Set(t.criteria)), '用例不全或未匹配')
  ensure(!nonempty(event.failed) && !nonempty(event.blocked), '仍有失败或阻塞')
  if (nonempty(t.verification)) {
    ensure(event.independent === false && event.reviewed === true, '原岗实测需负责人核验，不能标作独立测试')
  } else {
    ensure(event.independent === true, '需要独立实测证据')
  }
  for (const defect of Object.values(t.defects ?? {})) {
    if (t.criteria.includes(defect.criterion)) defect.state = 'passed'
  }
  delete t.repair
  const phase = t.phaseQueue?.shift()
  if (phase) {
    reset_check(t)
    t.stage = 'plan'
    t.version++
    evolution.reopen(t, { criteria: phase.criteria })
    delete t.cases
    delete t.sessionScope
    delete t.testMode
    delete t.blind
    if (t.authority?.override) {
      delete t.authority.override
      t.authority.revision++
    }
    delete t.codeReview
    delete t.reviewRisk
    delete t.extraRepair
    delete t.reportedFailures
    delete t.reportGaps
    t.rounds = 0
    t.causes = {}
    policy.reset(t, { checks: {} })
    t.candidate = ''
    t.evidence = ''
    t.owner = '研发总负责人'
    t.next = (phase.label ? phase.label + ' · ' : '') + '上一阶段已通过，继续本事项'
    t.currentPhase = phase.label ?? phase.criteria.join('、')
    return null
  }
  t.stage = 'done'
  t.owner = '研发总负责人'
  t.next = t.phaseIssues?.length ? '本阶段通过，汇总时保留此前失败与阻塞' : '已验收'
  return null
}

function block(t: TransitionTask, event: Verdict): null {
  if (
    t.mode === 'report' &&
    casebook.required(t) &&
    t.testRef &&
    equal(new Set(Object.keys(t.caseReport?.results ?? {})), new Set(Object.keys(at(t, 'cases')))) &&
    Object.values(receipt.gaps(t)).includes('BLOCKED')
  ) {
    casebook.blocked_report(t)
    recordIssue(t, 'BLOCKED')
    return null
  }
  if (nonempty(t.verification)) {
    reset_check(t)
    t.owner = QA
    t.tester = QA
  }
  delete t.testRef
  t.next = val(event, 'note')
  t.stage = 'blocked'
  t.previous = 'test'
  return null
}

function fail(t: TransitionTask, event: Verdict): null {
  const failed: string[] = names(event, 'failed')
  ensure(
    failed.every((ac) => t.criteria.includes(ac)),
    '未定义的失败项',
  )
  if (t.verification?.kind === 'design') {
    event = { owner: '架构师', ...event }
  } else if (t.mode === 'report') {
    recordIssue(t, 'FAIL')
    t.stage = 'done'
    t.owner = '研发总负责人'
    t.next = '仅报告完成，产品未通过'
    t.reportedFailures = failed
    return null
  }
  t.repair = {
    tester: assignment(t) ?? QA,
    failed,
    baseline: t.candidate,
    defects: approval.track(t, event, failed),
  }
  if (t.verification?.kind === 'runtime-edit' && event.cause) event = { owner: QA, ...event }
  if (t.rounds >= 3) {
    t.stage = 'decision'
    t.previous = 'escalate'
    t.owner = '研发总负责人'
    t.next = delegatedStep(t, 'repair')
      ? '三轮返工已用完，负责人核实一次新方案'
      : '三轮返工已用完，待用户决策'
  } else if (!event.owner || !event.cause) {
    t.stage = 'diagnose'
    t.owner = '架构师'
    t.next = '只读定位，确定根因和主修角色'
  } else {
    route_failure(t, event)
  }
  return null
}

export function verdict(t: TransitionTask, event: Verdict): null {
  ensure(t.stage === 'test' && val(event, 'candidate') === t.candidate, '非当前待验收版本')
  const result = event.result
  validateFailure(t, event)
  ensure(['PASS', 'FAIL', 'BLOCKED'].includes(result), '无效结论')
  t.evidence = val(event, 'evidence', 500)
  if (result !== 'BLOCKED') ensure(t.testRef, '需要当前候选版本的交付或实测回执')
  if (Object.hasOwn(event, 'tester')) {
    ensure(val(event, 'tester') === assignment(t), '验收人与本轮派工不符')
  }
  if (result === 'PASS') {
    requireReview(t)
    requireWorkflow(t, event)
    requirePassEvidence(t)
  }
  policy.assess(t, event)
  if (result === 'PASS') return pass(t, event)
  if (result === 'BLOCKED') return block(t, event)
  return fail(t, event)
}
