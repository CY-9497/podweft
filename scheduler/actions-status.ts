import { inboxLimits, inboxArgs, inboxRows } from '../host/run-inbox'
import { isDeepStrictEqual } from 'node:util'
import { dispatchDeadline, health, pendingNotice, type decision } from '../engine/health'
import { CLOSED, HOLD } from '../engine/queue-policy'
import type { Ticket } from '../engine/store'
import { revisionRoles } from './workflow-guard'
import { LEAD } from '../engine/labels'
import { workflowNext, isCheck } from '../engine/workflow'
import * as action_errors from './action_errors'
import { load, readLedger } from './actions-ledger'
import type { ActionTask } from './actions-types'
import { waits } from './assignment'
import { inspectCoverage } from './case_changes'
import { ensure, nonempty, ValueError } from './collections'
import * as coord from './coord'
import type { Executable } from './coord-host'
import * as devcheck from './devcheck'
import * as efficiency from './efficiency'
import { followup } from './followup'
import * as maintenance from './git_maintenance'
import * as handoff from './handoff'
import { authorityHint } from './delegation'
import { blockHint } from './phases'
import { next_step } from './next-step'
import { contextAdvice, contextLoad, thresholds } from './session-policy'
import { inspectNotification } from './notices'
import * as projects from './projects'
import { readyTarget } from './restart'
import { firstCheck } from './code-review'
import { QA, REVIEWER } from './roles'
import { joint } from './routing_policy'
import { joinPath, type FilePath } from './runtime'
import * as schedule from './schedule'
import * as taskGraph from './task_graph'

type ServiceStates = Record<string, { state: string }>
export function service_notice(records: ServiceStates) {
  const bad = Object.entries(records)
    .filter(([, r]) => r.state === 'down' || r.state === 'degraded')
    .map(([name, r]) => name + '=' + r.state)
  return bad.length
    ? '交接时健康异常（' + bad.join(', ') + '），不可据此认定可用。单列实际影响，不推断需重启。'
    : ''
}
export function summary<T extends string | null>(t: ActionTask, value: T): T | string {
  const notice = service_notice(handoff.services(t))
  if (!notice || typeof value !== 'string' || value.startsWith(notice)) return value
  const remaining = 500 - [...notice].length
  ensure([...value].length <= remaining, '有异常组件，请单列事实并精简摘要至 ' + remaining + ' 字')
  return notice + value
}

interface Hints {
  awaiting?: string
  nextAction?: string
  reviewStep?: string
  devCheck?: { action: string }
  dispatch?: { step: string; role: string }
  decision?: ReturnType<typeof decision>
  workflow?: ReturnType<typeof workflowNext>
  suggestedRoles?: string[]
  lastSmoke?: { current: boolean }
  delivered?: string[]
  regressionGaps?: string[]
  usageRoles?: string[]
  followup?: ReturnType<typeof followup>
  repairRounds?: number
  results?: Record<string, { status: string }>
  maintenance?: object
  reportGaps?: Record<string, string>
  reportMode?: boolean
  selection?: { fromItem: number; cases: string[]; copyFrom: string | null }
  caseFile?: string
  reportFile?: string
  checks?: Record<string, string[]>
  workspace?: { mode: string | null; path: string | null; branch: string | null }
  replyTo?: string
  repair?: { failed: string[]; owner: string | null; cause: string | null }
  approval?: string
  joint?: Record<string, string[]>
  queuedJobs?: string[]
  verification?: string
  dataHint?: string
  caseIssue?: ReturnType<typeof inspectCoverage>
  pendingNotice?: ReturnType<typeof pendingNotice>
  health?: ReturnType<typeof health>
  localRestart?: ReturnType<typeof readyTarget>
  healthNotice?: string
}
function jobStatus(t: ActionTask) {
  return Object.fromEntries(
    Object.entries(t.jobs).map(([key, j]) => {
      const fields = [
        'role',
        'ref',
        'checkpoint',
        'commits',
        'attention',
        'testData',
        'reviewReport',
      ] as const
      const state: Partial<Pick<typeof j, (typeof fields)[number] | 'receipt'>> & {
        progressHint?: { minutes: number; advice: string }
      } = {}
      for (const field of fields) if (Object.hasOwn(j, field)) Object.assign(state, { [field]: j[field] })
      if (nonempty(j.receipt)) state.receipt = j.receipt
      if (j.transfer) Object.assign(state, { transferReady: Object.keys(j.transfer) })
      const progress = efficiency.progress_hint(j)
      if (progress) state.progressHint = progress
      return [key, state] as const
    }),
  )
}

function initialHint(t: ActionTask, n: Hints, current: boolean) {
  const step = t.stage,
    jobs = Object.values(t.jobs)
  if (step === 'done' && t.phaseQueue?.length)
    return '本阶段已记录，保留失败或阻塞结论。已获放行才用 act reopen，criteria 取 phase.next，附 note，不重复追加队列。下阶段明确要求人工审批时同时传 requiredSteps。'
  if (step === 'done' && t.synced !== t.rev) return 'finish'
  if (n.nextAction === 'phase-blocked') return blockHint
  if (t.workflow?.business && n.awaiting === 'check-stop')
    return '派工中断，按原 job、ref 用 checked 核实停操。打回请在核实正式审核单时用 review 和 result=FAIL。'
  if (n.awaiting || n.nextAction) return n.awaiting || n.nextAction!
  if (jobs.length) {
    const pending = jobs.filter((j) => !j.ref)
    if (pending.length) {
      if (pending.some((j) => j.sendFailed)) return '派工发送失败，核对原消息，勿重发'
      if (pending.every((j) => dispatchDeadline(j, Date.now()) !== undefined))
        return '正在派工，等待消息关联，勿重发'
      return '核实未绑定消息，勿重发'
    }
    if (
      jobs.length === 1 &&
      t.stage === 'build' &&
      !t.projectId &&
      !t.verification &&
      t.mode === 'report' &&
      jobs[0].role !== QA
    )
      return '收到原岗终态后核对候选和证据，齐全时 steps 合并 review → verify → dispatch，勿重复运行开发验证'
    if (t.workflow?.business)
      return '核对原派工及 receipt 后 review。岗位已交付传 completed=true、confirmed=true、reviewed=true。当前执行节点打回须加 result=FAIL，写明原因；修订岗正常交付不改变原结论。'
    return '收到终态回执后 review'
  }
  if (nonempty(waits(t))) return '已有排队，待资源通知'
  if (step === 'done') return '已结单'
  if (HOLD.has(step) || CLOSED.has(step)) return t.next ?? null
  if (step === 'build' && t.strategy?.workType === 'verify' && !t.verification)
    return '核实运行对象后 verify，再 dispatch 验收'
  if (n.devCheck) return n.devCheck.action
  if (n.dispatch) return 'dispatch'
  if (devcheck.eligible(t) && current) return 'verify'
  if (step === 'queued') return 'plan'
  if (step === 'plan' && t.firstHandoff)
    return t.attemptCount ? '核对原消息，勿重发' : 'dispatch ' + t.firstHandoff.role + '，仅限首次只读任务'
  if (step === 'plan' && maintenance.active(t)) return nonempty(t.workspace) ? 'dispatch' : 'workspace'
  if (step === 'plan') return t.projectId && !nonempty(t.workspace) ? 'workspace' : 'build 或准备审批'
  return 'dispatch 或核实交付后 verify'
}

function addContext(t: ActionTask, n: Hints, build: boolean) {
  const current = !!(
    build &&
    nonempty(t.smoke) &&
    !nonempty(t.jobs) &&
    !n.devCheck &&
    devcheck.fresh(t, false)
  )
  if (build) {
    if (nonempty(t.lastSmoke)) n.lastSmoke = { ...t.lastSmoke, current }
    if (t.developers && nonempty(t.developers)) n.delivered = Object.keys(t.developers)
    const unfinished: string[] = devcheck.unfinished(t)
    if (unfinished.length) n.regressionGaps = unfinished
  }
  if (t.usage && nonempty(t.usage)) n.usageRoles = Object.keys(t.usage)
  const pending = followup(t)
  if (pending) n.followup = pending
  if (t.repairAccounting?.version === t.version) n.repairRounds = t.rounds
  if (t.caseReport?.ref && t.caseReport.ref === t.testRef) n.results = t.caseReport.results
  if (maintenance.active(t) || nonempty(t.maintenance)) {
    n.maintenance = Object.fromEntries(
      Object.entries(t.maintenance ?? t.strategy ?? {}).filter(([key]) => key !== 'index'),
    )
  }
  if (nonempty(t.reportGaps)) n.reportGaps = t.reportGaps
  if (t.stage === 'test' && t.mode === 'report') n.reportMode = true
  if (t.caseSource && nonempty(t.caseSource)) {
    const { fromItem, steps, copyFrom } = t.caseSource
    n.selection = { fromItem, cases: Object.keys(steps), copyFrom: copyFrom ?? null }
  }
  if (t.casePlan && nonempty(t.casePlan)) n.caseFile = t.casePlan.file
  if (t.caseReport?.file) n.reportFile = t.caseReport.file
  if (nonempty(t.checks)) n.checks = t.checks
  if (t.workspace && nonempty(t.workspace)) {
    const { mode, path, branch } = t.workspace
    n.workspace = { mode: mode ?? null, path: path ?? null, branch: branch ?? null }
  }
  if (t.requestRef) n.replyTo = t.requestRef
  if (t.repair && nonempty(t.repair)) {
    const { failed, owner, cause } = t.repair
    n.repair = { failed, owner: owner ?? null, cause: cause ?? null }
  }
  if (t.approval) n.approval = t.approval.step
  const combined = joint(t)
  if (nonempty(combined)) n.joint = combined
  const queued = Object.keys(waits(t))
  if (queued.length) n.queuedJobs = queued
  if (t.verification) n.verification = t.verification.kind
  if (t.stage === 'test' && !nonempty(t.jobs) && t.tester === QA && t.build?.validation === 'runtime')
    n.dataHint =
      '只读不传 dataMode。独立新建传 dataMode=create，自动分配前缀。改已有对象用 write 和真实 data:服务/对象ID。登录另传 accountPool。'
  return current
}

function coverageHint(t: ActionTask, n: Hints, hint: string, gaps: Record<string, string>) {
  const jobs = Object.values(t.jobs)
  if (jobs.length === 1 && nonempty(jobs[0].receipt) && t.mode === 'report' && !handoff.isolatedReport(t))
    hint = '核对证据后 act report，传 ref、candidate、result、confirmed=true、reviewed=true、note'
  if (nonempty(gaps))
    hint = Object.values(gaps).includes('FAIL')
      ? '核对实际失败和缺证，仅确认的缺陷进入返工'
      : '缺少验证条件，补验或 decide BLOCKED，不计返工。条件具备后原单 resume。'
  else if (t.stage === 'test' && t.testRef) hint = 'decide'
  if (
    t.integration !== 'source' &&
    t.build?.validation !== 'source' &&
    t.projectId &&
    ['build', 'fix', 'test'].includes(t.stage) &&
    !t.verification &&
    (nonempty(t.cases) || t.intakeId)
  ) {
    const issue = inspectCoverage(t)
    if (issue) {
      n.caseIssue = issue
      if (!jobs.length && !t.approval && !nonempty(t.changeDraft) && !n.queuedJobs)
        hint = '先修正用例定义，再联调或验收'
    }
  }
  return hint
}

// Stored legacy tickets lack optional details. Require the fields used by all status projections.
function assertStatusTicket(t: Ticket | ActionTask): asserts t is ActionTask {
  for (const field of ['item', 'stage', 'version', 'rev', 'criteria', 'jobs'])
    if (!Object.hasOwn(t, field)) throw new ValueError('缺少字段 ' + field)
}
export function status(t: Ticket | ActionTask) {
  assertStatusTicket(t)
  const n: Hints = next_step(t)
  const records: ServiceStates = handoff.services(t)
  const notice = service_notice(records)
  if (notice) n.healthNotice = notice
  const jobs = jobStatus(t)
  const current = addContext(t, n, t.stage === 'build' || t.stage === 'fix')
  const gaps: Record<string, string> = t.stage === 'test' && t.testRef ? handoff.gaps(t) : {}
  let hint = coverageHint(t, n, initialHint(t, n, current), gaps)
  if (t.stage === 'test' && t.codeReview?.required) {
    if (n.awaiting === 'review-decision')
      hint =
        t.codeReview.status === 'blocked'
          ? '阻断项须修复，用 act review-decision，传 decision=fix、owner、candidate、reviewed=true 和 note'
          : 'P2 待负责人用 act review-decision，传 decision=accept 或 fix、candidate、reviewed=true 和理由 note'
    else if (n.dispatch && firstCheck(t)) hint = '按当前流程先 dispatch ' + n.dispatch.role
    else if (n.dispatch?.role === REVIEWER) hint = 'dispatch 代码审查工程师，仅审查冻结差异，可与验收并行'
    else if (n.dispatch && Object.values(t.jobs).some((j) => j.role === REVIEWER))
      hint = 'dispatch 独立业务验收，与代码审查并行'
    else if (Object.values(t.jobs).some((j) => j.role === REVIEWER))
      hint = '核实审查岗已登记证据且停止后用 act review 释放'
  }
  const workflow = workflowNext(t.workflow)
  if (workflow) {
    n.workflow = workflow
    if (
      !n.nextAction &&
      !n.awaiting &&
      !n.dispatch &&
      !n.devCheck &&
      !n.queuedJobs &&
      !nonempty(t.jobs) &&
      t.stage === 'build' &&
      workflow.tasks.length
    ) {
      const ready =
        workflow.tasks.some(isCheck) || (workflow.tasks.length === 1 && workflow.tasks[0].role === LEAD)
      hint = ready ? '核实交付后用 verify 冻结候选版本' : '按当前流程派工 · ' + workflow.step
    }
    if (n.reviewStep === 'workflow' && n.nextAction === 'prepare-review')
      hint =
        (revisionRoles(t.workflow).length
          ? '按退回意见核实原岗修订 · ' + revisionRoles(t.workflow).join('、') + '。'
          : '') +
        '准备流程确认 · ' +
        workflow.step +
        '。用 approve 提交本步实际材料，等待用户答复。'
    if (
      !n.awaiting &&
      !n.nextAction &&
      !t.approval &&
      !nonempty(t.jobs) &&
      !n.queuedJobs &&
      ['plan', 'build', 'test', 'fix'].includes(t.stage) &&
      !workflow.reviewStep &&
      workflow.tasks.length &&
      !n.dispatch &&
      !n.devCheck
    )
      n.suggestedRoles = [
        ...new Set(
          workflow.tasks
            .filter((r) => r.kind !== 1 && r.role !== LEAD && (!isCheck(r) || t.stage === 'test'))
            .map((r) => r.role),
        ),
      ]
  }
  if (!n.awaiting && !n.nextAction && !t.approval && n.decision?.action === 'review') hint = n.decision.reason
  const recovery = pendingNotice(t)
  if (recovery) n.pendingNotice = recovery
  const healthRows = health(t).filter((row) => row.code !== 'pending' || recovery)
  if (healthRows.length) n.health = healthRows
  const assist = readyTarget(t)
  if (assist) {
    n.localRestart = assist
    hint = assist.action
  }
  const preview: {
    graph?: {
      advisory: boolean
      ready: string[]
      done: string[]
      waiting: Record<string, string[]>
      needsProof: string[]
      active: string[]
    }
  } = taskGraph.preview(t)
  const authority = authorityHint(t)
  if (
    authority.delegatedStep &&
    (n.nextAction === 'prepare-review' || authority.delegatedStep === 'repair') &&
    !n.awaiting &&
    n.reviewStep !== 'workflow'
  ) {
    hint =
      authority.delegatedStep === 'repair'
        ? '核实新方案后 act repair-review，仅自主追加一次，不重置返工计数'
        : '授权内自主裁决。核对材料后 act approve，传 step、artifact、note；明确要求人工确认时加 human=true'
  }
  if (
    workflow?.failure &&
    !t.workflow?.business &&
    !nonempty(jobs) &&
    !t.approval &&
    !assist &&
    !n.awaiting &&
    !n.nextAction &&
    !n.dispatch &&
    !HOLD.has(t.stage) &&
    !CLOSED.has(t.stage)
  ) {
    const f = workflow.failure
    hint =
      f.label +
      ' · ' +
      {
        return: '按失败证据退回原责任岗修正，保留已通过项',
        decide: '本单负责人评估失败影响并裁决，保留原证据',
        hold: '暂缓并保留已完成工作，核实恢复条件后再继续',
      }[f.action]
    if (f.action !== 'return') delete n.suggestedRoles
  }
  if (
    t.workflow?.business &&
    t.stage === 'plan' &&
    !workflow?.failure &&
    !n.awaiting &&
    workflow?.tasks.length &&
    !workflow.reviewStep &&
    !nonempty(t.jobs)
  )
    hint = '按 workflow.tasks 指定的 role 派工，核对原消息对应的 receipt 后 review，完成全部节点再 finish。'
  if (workflow?.failure && workflow.revisableRoles) {
    const roles = workflow.revisableRoles
    const f = workflow.failure
    const ready =
      t.stage === 'plan' &&
      !nonempty(t.jobs) &&
      !n.awaiting &&
      !t.approval &&
      !n.queuedJobs &&
      (!n.nextAction || n.nextAction === 'prepare-review')
    if (ready) {
      n.suggestedRoles = roles.length ? roles : workflow.tasks.filter((n) => n.kind === 0).map((n) => n.role)
      hint =
        (f.action === 'decide' ? '负责人先核定修订范围。' : '') +
        (roles.length ? '可派原岗修订 · ' + roles.join('、') + '。' : '无可派上游岗位，核实原材料。') +
        (workflow.reviewStep ? '修订后用 approve 再请用户确认。' : '修订后用新 job 重新派失败节点复审。')
    }
    hint = f.label + ' 未通过 · ' + hint
  }
  return {
    ...(t.teamScope ? { team: t.teamScope.team, roles: Object.keys(t.teamScope.bots) } : {}),
    authority,
    item: t.item,
    ...(t.nativeNumber && t.nativeNumber !== t.item ? { nativeNumber: t.nativeNumber } : {}),
    version: t.version,
    rev: t.rev,
    stage: t.stage,
    criteria: t.criteria,
    ...(t.currentPhase || t.phaseQueue?.length
      ? {
          phase: {
            current: t.currentPhase ?? t.criteria.join('、'),
            remaining: t.phaseQueue?.length ?? 0,
            next: t.phaseQueue?.[0]?.criteria,
          },
        }
      : {}),
    ...(t.phaseIssues?.length ? { phaseIssues: t.phaseIssues } : {}),
    ...(t.qaCleanup?.[t.version] ? { qaCleanup: t.qaCleanup[t.version] } : {}),
    ...(t.transfer ? { handoffRoles: Object.keys(t.transfer) } : {}),
    ...(t.testMode ? { testMode: t.testMode } : {}),
    ...(t.blind ? { blind: true } : {}),
    ...(t.stage === 'done' && !t.phaseQueue?.length
      ? {
          continueWith:
            '用户已放行续办时先确认原生卡为进行中，再 act reopen，传 note、criteria，有后续才加 phaseQueue。',
        }
      : {}),
    ...(!t.workflow?.business && t.stage === 'plan' && (!t.projectId || t.workspace?.mode === 'write')
      ? {
          buildHint:
            t.workspace?.mode === 'write'
              ? '按验收风险选择自测或独立验收。可用 steps 合并 build/dispatch。'
              : '无写工作区不传 integration 或 verification=self。按验收条件冻结用例。单渠道填 via，须分别验页面、接口、数据时按需填 required=["ui","api","data"]，各自留证。可合并 build → dispatch。',
        }
      : {}),
    jobs,
    candidate: t.candidate ?? null,
    ...(t.codeReview ? { codeReview: t.codeReview } : {}),
    head: t.workspace?.head ?? null,
    services: records,
    cases: t.cases ?? {},
    missing: gaps,
    next: hint,
    ...n,
    ...preview,
  }
}

// Reading status can reconcile delivery evidence. It must never send a message.
export function next(home: FilePath, exe: Executable, t: ActionTask) {
  const pending = Object.keys(t.jobs ?? {}).filter((k) =>
    ['unknown', 'notified'].includes(t.jobs[k].notice?.state ?? ''),
  )
  if (pending.length && t.run && t.stage === 'test') {
    try {
      let unresolved = pending
      const run = t.run
      for (const limit of inboxLimits) {
        const messages = inboxRows(coord.cli(exe, ...inboxArgs(run, limit)))
        unresolved = unresolved.filter(
          (job) => !inspectNotification(String(joinPath(home, 'state.sqlite')), t.item, job, messages),
        )
        t = load(home, t.item)
        if (!unresolved.length || messages.length < limit || t.run !== run) break
      }
    } catch {
      // Older hosts can still review the recorded result without inbox access.
    }
  }
  const context = t.coordinatorChat
    ? contextAdvice('coordinator', contextLoad(t.coordinatorChat), readLedger(home, thresholds))
    : undefined
  const result = { ...status(t), ...(context ? { context } : {}) }
  const { projectId } = t
  if (!projectId || CLOSED.has(t.stage)) return result
  return readLedger(home, (db) => {
    const stopped = action_errors.stopped(db, t)
    const registered = projects.registry(db, projectId)
    return {
      ...result,
      ...(nonempty(stopped)
        ? { stopNotice: { operations: stopped, next: '先反馈，条件改变后传 correction 简述变化' } }
        : {}),
      ...(!schedule.allowed(db, t)
        ? { cardNotice: '核实原卡状态与归属。已获恢复指令时先更新原卡进度，勿新开单。' }
        : {}),
      ...(!isDeepStrictEqual(projects.guides(registered.root), t.skillVersion ?? null)
        ? { guideNotice: '无在途且核实变化后 act guides，传 reviewed=true 与 note' }
        : {}),
    }
  })
}
