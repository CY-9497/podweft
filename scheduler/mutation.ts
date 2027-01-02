import { restartWorkflow } from './workflow-guard'
import { applyFailurePolicy, checkBusinessResult } from './workflow-failure'
import { saveTransfer } from './transfer'
import { enqueue } from './phases'
import { Path, joinPath, casefold, parse, type Connection } from './runtime'
import { requireReviewBinding, submitReview } from './code-review'
import { bindFirst, checkFirstAction, completeFirst } from './first-task'
import * as approval from './approval'
import { resolveTeam } from '../engine/team-scope'
import { botName } from '../engine/role-binding'
import { snapshotAuthority } from '../engine/authority-store'
import { grantRequest, recordDecision, requestChoice } from './delegation'
import { checkMutation } from './mutation-checks'
import * as casebook from './casebook'
import * as delivery from './delivery'
import * as efficiency from './efficiency'
import * as environments from './environments'
import * as evolution from './evolution'
import * as maintenance from './git_maintenance'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as recovery from './recovery'
import * as schedule from './schedule'
import * as task_graph from './task_graph'
import * as work_receipt from './handoff'
import { QA, REVIEWER } from './roles'
import { val, register_route } from './fields'
import { now, dump } from './task-helpers'
import { advance_batch } from './batches'
import { next_step } from './next-step'
import { CLOSED } from '../engine/queue-policy'
import { rows } from './queries'
import { apply } from './transition'
import { available } from './schedule'
import { fresh, card } from './task-card'
import { ensure, isKind, equal, nonempty, at, ValueError } from './collections'
import { bindWorkflow, recordStep, pinStep, completePinned, workflowNext } from '../engine/workflow'
import { prepareNotice } from './notices'
import type { LedgerEvent, Mutation, MutationResult } from './commands'
const privateFields = new Set([
  'username',
  'password',
  'passwd',
  'secret',
  'authorization',
  'cookie',
  'token',
  'apikey',
  'credential',
  'credentials',
  'storagestate',
])

export function mutate(
  db: Connection,
  x: LedgerEvent,
  actor: string | null = null,
  observedRef: string | null = null,
): MutationResult {
  ensure(isKind(x, 'dict'), '只接受单个事件对象')
  ensure(!Object.keys(x).some((k) => privateFields.has(casefold(k))), '事件禁止携带登录资料')
  const token = val(x, 'event'),
    { op, item } = x
  ensure(val(x, 'op') === op, '操作名称包含首尾空白')
  ensure(Number.isSafeInteger(item) && item > 0, 'item 必须是本机正整数事项编号')
  const old = db.one('SELECT data FROM events WHERE token=?', token)
  if (old) {
    const previous = parse<LedgerEvent>(old.data)
    if (op === 'escalation' && previous.op === op) previous.rev = x.rev
    if (op === 'request-decision' && previous.op === op) {
      Reflect.deleteProperty(previous, 'artifact')
      Reflect.deleteProperty(previous, 'note')
      delete previous.avoidable
    }
    if (op === 'authority' && previous.op === op) {
      Reflect.deleteProperty(previous, 'source')
      if (x.scopes === undefined) delete previous.scopes
    }
    if ((op === 'resolve-decision' || op === 'decision-result') && previous.op === op) {
      if (!x.role) delete previous.role
      if (previous.op === 'resolve-decision' && !('kind' in x)) delete previous.kind
    }
    ensure(equal(previous, x), '事件号已被另一条操作使用', 'event_conflict')
    return { duplicate: true, item }
  }
  const data = rows(db),
    ts = now()
  let t = data.find((row) => row.item === item)
  const recording = op === 'resolve-decision' || op === 'decision-result' || op === 'authority'
  const changesQueue =
    !recording && !['checkpoint', 'handoff', 'sync', 'attach', 'note', 'observe'].includes(op)
  const before = changesQueue ? available(db, data) : []
  if (op === 'new') {
    ensure(!nonempty(t), '已登记，禁止重复建单', 'duplicate_request')
    t = fresh(x, ts)
    policy.begin(t, x)
    const scope = resolveTeam(db, x.team)
    if (scope) t.teamScope = scope
    if (['coordinatorChat', 'requestRef', 'parentChat', 'intakeId'].some((k) => Object.hasOwn(x, k))) {
      register_route(t, x, data)
    }
    if (scope?.general) {
      bindFirst(db, t)
      if (!t.firstHandoff) {
        ensure(
          !x.projectId &&
            !x.smallBatch &&
            !x.independentRequired &&
            !x.phaseQueue &&
            t.strategy?.exposure !== 'high' &&
            ['delivery', 'research'].includes(t.strategy?.workType ?? 'delivery'),
          '通用流程不接管研发项目',
        )
        bindWorkflow(db, t, x)
      }
    } else bindWorkflow(db, t, x)
    t.authority = snapshotAuthority(db, scope?.team)
    projects.assign(db, t, x, data)
    if (t.projectId)
      requireReviewBinding(t.teamScope, projects.registry(db, t.projectId).codeReview, {
        mode: t.mode,
        workType: t.strategy?.workType,
      })
    if (nonempty(maintenance.active(t))) {
      ensure(nonempty(t.projectId) && nonempty(t.coordinatorChat), '维护需绑定项目和负责人')
    }
    evolution.link(db, t, x)
    // General workflows carry their own human steps, regardless of the size of the assignment.
    if (!t.workflow?.business && (nonempty(t.projectId) || Object.hasOwn(x, 'size'))) {
      t.review = approval.policy(x)
    }
    if (nonempty(x.smallBatch)) {
      ensure(
        x.smallBatch === true &&
          nonempty(t.projectId) &&
          nonempty(t.coordinatorChat) &&
          t.mode === 'delivery',
        '小项需绑定项目、负责人及交付范围',
      )
      t.smallBatch = true
    }
    if (x.phaseQueue !== undefined) {
      delete t.phaseQueue
      enqueue(t, x.phaseQueue)
    }
  } else if (!t || at(t, 'rev') !== x.rev || at(t, 'version') !== x.version) {
    throw new ValueError('事项不存在或已变更，先重读 show，再判断回执归属', 'stale_request')
  }
  if (op === 'new' && !t.teamScope?.general) bindFirst(db, t)
  if (op === 'release') checkBusinessResult(t.workflow, t.jobs[x.job.trim()], x)
  if (t.workflow?.business) {
    ensure(
      ![
        'build',
        'candidate',
        'verdict',
        'workspace',
        'commit',
        'integrate',
        'review-decision',
        'workflow-skip',
        'phase-blocked',
      ].includes(op),
      '按通用流程的当前节点交付和确认',
    )
    if (op === 'release' && x.completed)
      ensure(x.reviewed === true && !!observedRef && x.receipt === observedRef, '须核实本次业务岗位回执')
  }
  checkFirstAction(t, x)
  checkMutation(db, t, x, data, actor, observedRef)
  let signal: ReturnType<typeof efficiency.observe> | ReturnType<typeof efficiency.progress_hint> = null
  const tracked =
    op === 'checked' ? t.checkStop?.[val(x, 'job')] : op === 'release' ? t.jobs[val(x, 'job')] : undefined
  let observed: Parameters<typeof efficiency.observe>[0] | undefined
  if (
    (op === 'release' || op === 'checkpoint') &&
    x.job &&
    Object.hasOwn(t.jobs, x.job) &&
    equal(projects.home(db).resolve(), joinPath(Path.home(), '.orca-rd').resolve())
  ) {
    observed = t.jobs[x.job]
    if (observed.ref && observed.ref === x.ref) {
      signal = efficiency.observe(observed)
      if (op === 'checkpoint' && !signal) signal = efficiency.progress_hint(observed)
    }
  }
  let entry: LedgerEvent = x
  if (op === 'request-decision') entry = requestChoice(t, x, actor)
  else if (op === 'authority') entry = grantRequest(db, t, x, actor)
  else if (recording) entry = recordDecision(db, t, x, actor)
  else if (op === 'handoff') {
    saveTransfer(t, val(x, 'job'), val(x, 'ref'), actor, x.transfer)
  } else if (op === 'code-review') {
    delivery.verify(db, t, true)
    submitReview(t, x, actor)
  } else if (op === 'test-results') {
    ensure(nonempty(schedule.allowed(db, t)), '原卡已暂停，先核实')
    casebook.submit_results(t, x, actor)
    prepareNotice(t, val(x, 'job'), 'results', val(x, 'ref'))
  } else if (op === 'test-plan') {
    casebook.submit(db, t, x, actor)
  } else if (op === 'reconcile-report') {
    casebook.reconcile(db, t, x, ts)
  } else if (op === 'reconcile-history') {
    maintenance.reconcile(db, t, x, data, ts)
  } else if (op === 'checkpoint') {
    recovery.progress(t, x, ts)
  } else if (op === 'guides') {
    ensure(
      !nonempty(at(t, 'jobs')) && nonempty(t.projectId) && x.reviewed === true,
      '先核实本次技能和项目约束变化',
    )
    t.skillVersion = projects.guides(at(projects.bound(db, t), 'root'))
    t.next = val(x, 'note')
  } else if (
    op === 'workspace' ||
    op === 'commit' ||
    op === 'integrate' ||
    op === 'observe' ||
    op === 'cleanup' ||
    op === 'adopt' ||
    op === 'reconcile-branch'
  ) {
    ensure(nonempty(t.projectId) && nonempty(t.run), '缺少项目绑定或 Run')
    delivery.handle(db, t, x, data)
    if (op === 'reconcile-branch') {
      delete t.assessment
      ;(t.jointReasons ??= []).push('分支冲突解决后回归')
    }
  } else {
    if (nonempty(t.projectId) && op === 'verdict' && x.result === 'PASS') {
      ensure(equal(t.build?.head, at(at(t, 'workspace'), 'head')), '候选版本变化')
      delivery.check_design(t, delivery.verify(db, t, true))
      if (at(at(t, 'build'), 'validation') === 'runtime') {
        ensure(equal(t.runtimeProof?.ref, t.testRef) && nonempty(t.testRef), '缺少当前实际版本验收证据')
      }
    }
    if (
      ['resume', 'reopen'].includes(op) &&
      ['canceled', 'done', 'needs-you', 'paused', 'planned'].includes(schedule.native(db, item).status ?? '')
    ) {
      throw new ValueError('请按用户决定先核对并恢复原生卡状态')
    }
    if (op === 'reopen' && nonempty(t.projectId)) {
      const w = nonempty(t.temporary) ? t.temporary : t.workspace
      ensure(w?.kind !== 'temporary' || w.removed, '先核实上轮待回收的工作树')
    }
    if (op === 'revise' && nonempty(t.projectId)) {
      ;(t.changes ??= []).push({
        version: t.version,
        prior: t.criteria,
        impact: val(x, 'impact', 500),
        candidate: t.candidate,
        testRef: t.testRef ?? null,
      })
    }
    apply(t, x, data, db)
    if (op === 'release') completeFirst(t, x, observedRef)
    if ((op === 'release' || op === 'checked') && x.completed && tracked?.restartFor)
      prepareNotice(t, tracked.restartFor, 'restart', x.ref)
    if (op === 'release' && nonempty(x.completed) && nonempty(maintenance.active(t))) {
      maintenance.complete(db, t, x, ts)
    }
    if (op === 'revise') {
      policy.reset(t, x)
    }
    if (t.projectId) {
      if (op === 'candidate') {
        delivery.candidate(db, t, x)
        delete t.casePlan
        if (
          !nonempty(t.verification) &&
          at(at(t, 'build'), 'validation') === 'runtime' &&
          (nonempty(t.cases) || nonempty(t.intakeId))
        ) {
          ensure(
            nonempty(t.cases) &&
              equal(new Set(Object.values(t.cases ?? {}).map((c) => c.ac)), new Set(t.criteria)),
            '独立运行验收须逐项提供 cases',
          )
          at(t, 'build')['caseDesign'] = true
        }
      }
      if (
        op === 'verdict' &&
        x.result === 'PASS' &&
        at(at(t, 'workspace'), 'kind') === 'temporary' &&
        !equal(at(at(t, 'workspace'), 'head'), at(at(t, 'workspace'), 'base'))
      ) {
        Object.assign(t, { stage: 'integrate', next: '进入个人分支集成队列，集成后独立回归' })
      }
      if (['verdict', 'cancel'].includes(op) && CLOSED.has(t.stage)) {
        evolution.record(db, t, x, ts)
      }
      if (op === 'verdict' && x.result === 'PASS') {
        advance_batch(t)
      }
      if (op === 'reopen' && Object.hasOwn(x, 'environment')) {
        const p = projects.registry(db, t.projectId)
        Object.assign(p, {
          environment: at(x, 'environment'),
          runtime: environments.select(db, t.projectId, at(x, 'environment')),
        })
        Object.assign(t, { environment: at(x, 'environment'), policyHash: projects.fingerprint(p) })
      }
      if (op === 'reopen' && nonempty(t.workspace)) {
        delete t.workspace
        delete t.temporary
        delete t.integrationOwner
      }
    }
  }
  if (t.workflow) {
    if (op === 'reserve' && t.jobs[x.job.trim()]) pinStep(t.workflow, t.jobs[x.job.trim()])
    if (tracked && (op === 'release' || op === 'checked')) {
      const result =
        tracked.role === REVIEWER ? { op, reviewStatus: x.completed ? t.codeReview?.status : undefined } : x
      if (!t.workflow.business || op === 'release') completePinned(t.workflow, result, tracked)
    }
    if (op === 'review-decision' && t.codeReview) {
      const { status, flowRevision, flowStage } = t.codeReview
      completePinned(t.workflow, { op, reviewStatus: status }, { role: REVIEWER, flowStage, flowRevision })
    }
    if (op === 'reopen' || (op === 'verdict' && x.result === 'PASS' && t.stage === 'plan'))
      restartWorkflow(t.workflow)
    else if (op === 'plan' || op === 'verdict') recordStep(t.workflow, x)
  }
  if (
    t.workflow?.business &&
    ['release', 'answer'].includes(op) &&
    t.workflow.current === t.workflow.stages.length &&
    t.stage === 'plan' &&
    !t.approval &&
    !nonempty(t.jobs) &&
    !nonempty(t.checkStop) &&
    !nonempty(t.handoffs) &&
    !nonempty(t.slotWait) &&
    !nonempty(t.accountWait)
  ) {
    t.stage = 'done'
    t.evidence = val(x, 'note', 500)
    t.next = '业务流程已完成，请核实原卡并结单'
  }
  if (t.workflow?.failure && ['verdict', 'answer', 'review-decision', 'release'].includes(op))
    applyFailurePolicy(t, x)
  task_graph.record(t, x, tracked)
  ensure(['P0', 'P1', 'P2', 'P3'].includes(t.priority), '优先级要求 P0 至 P3')
  if (op === 'candidate' && !nonempty(t.verification)) {
    delete t.caseReport
  }
  if (
    (!recording || (op === 'resolve-decision' && x.step)) &&
    !['sync', 'checkpoint', 'handoff', 'observe'].includes(op)
  ) {
    t.rev++
    t.updated = ts
  }
  db.run('INSERT OR REPLACE INTO tickets VALUES(?,?)', item, dump(t))
  db.run('INSERT INTO events VALUES(?,?,?,?)', token, item, ts, dump(entry))
  const result: Mutation = {
    item,
    version: t.version,
    rev: t.rev,
    board: card(t),
    pending: !equal(t.rev, t.synced),
    ...(op === 'resolve-decision' ? { decisionId: token } : {}),
  }
  if (
    (op === 'release' || op === 'checked') &&
    tracked?.restartFor &&
    t.jobs[tracked.restartFor]?.notice?.ref === x.ref
  )
    result.resumeJob = tracked.restartFor
  if (op === 'release' && nonempty(x.services)) {
    result.services = work_receipt.services(t)
  }
  if (op === 'reserve') {
    const job = t.jobs[x.job.trim()]
    if (!nonempty(job)) {
      result.queued = true
    } else {
      if (t.projectId) {
        result.dataScope = at(t, 'dataScope')
        if (nonempty(job.testData)) result.testData = job.testData
        result.environment = at(t, 'environment')
      }
      const brief = policy.brief(t, job)
      result.brief = brief
      if (job.role !== QA) {
        const saved = evolution.carry(db, t)
        if (nonempty(saved)) {
          Object.assign(brief, { priorDelivery: saved })
        }
      }
      if (nonempty(job.account)) {
        result.account = job.account
      }
      if (Object.hasOwn(job, 'target')) {
        result.route = {
          kind: 'bot',
          to: 'bot:' + botName(t, job.role),
          chat: at(job, 'target'),
          type: 'question',
        }
      } else if (nonempty(job.parentRef)) {
        result.route = { kind: 'worker', parentRef: at(job, 'parentRef') }
      }
    }
  }
  if (nonempty(signal) && op !== 'release') {
    result.executionSignal = signal
  }
  if (op === 'release' && observed?.shellHealth?.level === 'lead') {
    result.reviewSignal = {
      ...observed.shellHealth,
      role: observed.role,
      advice: efficiency.advice(observed.shellHealth),
    }
  }
  if (op === 'release' && observed?.costHint) result.reviewSignal ??= observed.costHint
  if (op === 'release' && observed?.performanceAdvice?.length)
    result.performanceAdvice = observed.performanceAdvice
  if (op === 'answer' && t.projectId && !CLOSED.has(t.stage) && !nonempty(t.approval)) {
    const current = projects.guides(at(projects.registry(db, t.projectId), 'root'))
    if (!equal(current, t.skillVersion)) {
      result.guideNotice = '指南已变化。先核对本次变更，再按 guides 记录，不重复发起已完成的审批。'
    }
  }
  if (['new', 'plan', 'bind', 'build'].includes(op)) {
    result.strategy = t.strategy ?? {}
  }
  if (['plan', 'build'].includes(op) && Object.hasOwn(t, 'comparison')) {
    result.comparison = at(t, 'comparison')
  }
  if (
    ['plan', 'build', 'candidate', 'append', 'integrate', 'verdict', 'change', 'answer'].includes(op) &&
    nonempty(policy.joint(t))
  ) {
    result.joint = policy.joint(t)
  }
  if (changesQueue) {
    const ready = available(db, rows(db))
    result.ready = [...new Set(ready.map((a) => a.item))]
    result.wake = schedule.notifications(db, before, ready, item)
  }
  if (nonempty(t.workspace)) {
    result.workspace = at(t, 'workspace')
  }
  if (t.stage === 'integrate') {
    result.nextAction = 'integrate'
  }
  if (op === 'workspace' && nonempty(t.workspaceWait)) {
    Object.assign(result, { queued: true, workspaceWait: at(t, 'workspaceWait') })
  }
  if (op === 'append') {
    result.placement = nonempty(t.nextBatch) ? 'next' : 'current'
  }
  if (nonempty(t.smallBatch) && ['new', 'append', 'verdict', 'revise'].includes(op)) {
    result.batch = {
      criteria: t.criteria,
      nextBatch: t.nextBatch ?? [],
      passed: t.batches?.length ?? 0,
    }
    if (op === 'verdict' && t.stage === 'plan') {
      result.nextAction = 'plan'
    }
  }
  if (op === 'verdict' && x.result === 'PASS' && t.stage === 'plan' && t.phaseQueue) {
    result.phase = { criteria: [...t.criteria], next: t.next, passed: x.passed }
  }
  if (op === 'ops-take') {
    result.permit = {
      request: at(at(t, 'opsRunning'), 'request'),
      target: at(at(t, 'opsRunning'), 'target'),
      singleUse: true,
    }
  }
  if (
    nonempty(t.approval) &&
    [
      'request-decision',
      'review',
      'workflow-skip',
      'change',
      'repair-review',
      'ops-review',
      'answer',
    ].includes(op)
  ) {
    result.approval = { ...at(t, 'approval') }
    if (op === 'answer') {
      result.approval.summary = '已暂缓，原请求保留。' + result.approval.summary
    }
  }
  if (op === 'change' && nonempty('changeDraft' in t && t.changeDraft)) {
    result.deferred = true
  }
  if (['change', 'answer'].includes(op) && !equal(t.version, x.version)) {
    const change = t.changes?.at(-1)
    if (!change || !('affected' in change)) throw new ValueError('缺少字段 affected')
    result.scopeUpdate = { criteria: t.criteria, affected: change.affected, impact: change.impact }
  }
  if (nonempty(t.dependsOn)) {
    result.waitingFor = schedule.prerequisites(t, data)
  }
  Object.assign(result, next_step(t))
  if (t.workflow) result.workflow = workflowNext(t.workflow)
  if (op !== 'checkpoint') {
    Object.assign(result, task_graph.preview(t))
  }
  return result
}

export { import_native } from './native-cards'
