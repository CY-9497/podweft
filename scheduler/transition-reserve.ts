import { customBinding } from '../engine/role-binding'
import { assignment, waits } from './assignment'
import { inferScope } from './session-policy'
import { check_chat, key, names, val } from './fields'
import { clear_wait } from './clear-wait'
import { firstCheck, reserveReview } from './code-review'
import { ENGINEERS, QA, REVIEWER, SPECIALISTS } from './roles'
import { now } from './task-helpers'
import { overlap, slotCost } from '../engine/resource-policy'
import { at, ensure, equal, nonempty, type Connection } from './runtime'
import * as accounts from './account_pool'
import { requireCoverage } from './case_changes'
import * as casebook from './casebook'
import * as delivery from './delivery-resources'
import { verify } from './delivery-workspace'
import * as devcheck from './devcheck'
import * as maintenance from './git_maintenance'
import { OPS } from './handoff'
import * as projects from './projects'
import * as recovery from './recovery'
import * as restart from './restart'
import * as policy from './routing_policy'
import * as schedule from './schedule'
import { preview } from './task_graph'
import type { DispatchJob, Placement, TransitionEvent, TransitionTask, WaitingJob } from './transition-types'

// Only the scheduler may add testData, after it has checked the requested scope.
type Request = TransitionEvent<'reserve'> & Placement
type Active = { item: number; job: DispatchJob }
type Allocation = Pick<DispatchJob, 'accountPool' | 'account' | 'accounts'>
interface Reservation {
  t: TransitionTask
  rows: readonly TransitionTask[]
  db: Connection | null
  job: string
  role: string
  queued?: WaitingJob
  handoff?: WaitingJob
}

// A previously queued option can only be filled in when absent. Explicit
// values (including false) must still be checked against the original scope.
function inherit<K extends keyof Request>(request: Request, key: K, fallback: Request[K]) {
  if (!Object.hasOwn(request, key)) request[key] = fallback
  return request[key]
}

function inheritRequest(request: Request, prior: WaitingJob | undefined) {
  if (!prior) return
  const options: (keyof Placement)[] = ['accountCount', 'restartCase', 'restartFor', 'fullRetest']
  for (const field of options) {
    if (Object.hasOwn(prior, field)) {
      ensure(equal(inherit(request, field, prior[field]), prior[field]), '不能改动原排队任务的验收范围')
    }
  }
}

function requireTestOptions(t: TransitionTask, request: Request, role: string, db: Connection | null) {
  if (request.accountCount !== undefined) {
    ensure(
      request.accountPool &&
        t.coordinatorChat &&
        role === QA &&
        t.stage === 'test' &&
        [1, 2].includes(request.accountCount),
      '跨身份实测需按同一已登记账号池申请两份测试身份',
    )
  }
  if (request.restartCase !== undefined) {
    ensure(
      role === QA &&
        t.stage === 'test' &&
        t.build?.validation === 'runtime' &&
        t.workspace?.mode === 'write' &&
        t.mode === 'delivery' &&
        t.coordinatorChat &&
        typeof request.restartCase === 'string' &&
        Object.hasOwn(t.cases ?? {}, request.restartCase) &&
        request.environmentMode === 'exclusive' &&
        nonempty(projects.bound(db, t).runtime?.localAI),
      '仅已登记本机独占环境的测试岗可指定原用例验证同产物重启',
    )
  }
  if (request.fullRetest !== undefined) {
    ensure(request.fullRetest === true && role === QA && t.stage === 'test', '仅测试岗可明确全量重测')
  }
}

function prepareRequest({ t, job, role, db, queued, handoff }: Reservation, request: Request) {
  const prior = queued ?? handoff
  inheritRequest(request, prior)
  requireTestOptions(t, request, role, db)
  if (prior && nonempty(prior)) {
    for (const field of ['jointCheck', 'sharedLogic'] as const) {
      if (Object.hasOwn(prior, field) || Object.hasOwn(request, field)) {
        const required = Object.hasOwn(prior, field) ? prior[field] : false
        ensure(inherit(request, field, required) === required, '排队或接管不可改变派工类型')
      }
    }
  }
  devcheck.prepare(t, request, prior ?? {})
  const creating = request.dataMode === 'create'
  if (creating) {
    ensure(
      t.projectId &&
        (request.jointCheck === true ||
          (role === QA && t.stage === 'test' && t.tester === role && t.build?.validation === 'runtime')) &&
        !request.parentRef &&
        !request.system &&
        (!Object.hasOwn(request, 'environmentMode') || request.environmentMode === 'exclusive'),
      'dataMode=create 仅用于原岗联调或测试工程师独立运行验收，须独占环境。已有对象用 write 加实际 data 资源',
    )
    request = { ...request, dataMode: 'write', environmentMode: 'exclusive' }
  }
  // From here on routing and allocation enrich a copy, not the recorded event.
  const resolved: Request = { ...recovery.resume_fields(t, request, role, job) }
  if (queued) {
    for (const field of ['scope', 'include'] as const) {
      if (Object.hasOwn(queued, field)) {
        ensure(equal(inherit(resolved, field, queued[field]), queued[field]), '请沿用排队时的派工范围')
      }
    }
  }
  policy.scope(t, resolved, role)
  if (Object.hasOwn(resolved, 'include')) {
    const allowed = new Set<string>(policy.DOCUMENTS)
    ensure(Array.isArray(resolved.include) && resolved.include.every((id) => allowed.has(id)), '材料类型无效')
  }
  if (queued) {
    for (const field of [
      'environmentMode',
      'dataMode',
      'buildTool',
      'chat',
      'replacementReason',
      'parentRef',
    ] as const) {
      if (Object.hasOwn(queued, field)) inherit(resolved, field, queued[field])
    }
  }
  return { resolved, creating }
}

function routeRequest({ t, role, queued }: Reservation, request: Request) {
  if (t.coordinatorChat) {
    if (role === 'Worker') {
      const parent: string = val(request, 'parentRef')
      const owner = Object.values(t.jobs).find((j) => j.chat && j.ref === parent)
      ensure(
        !Object.hasOwn(request, 'chat') && role !== assignment(t) && owner,
        '辅助 Worker 需关联本单在途岗位聊天，不能代替主责岗位',
      )
      ensure(!nonempty(queued) || queued?.parentRef === parent, '排队期间不能更换主派工')
      ensure(owner?.role !== REVIEWER, '代码审查由原岗只读执行，不派辅助任务')
      policy.limit_worker(request, owner)
    } else {
      ensure(!Object.hasOwn(request, 'parentRef'), '主责岗位须使用独立 Bot 聊天')
      inherit(request, 'chat', t.chats?.[role] ?? 'new')
    }
  }
  if (request.restartFor !== undefined) {
    const restartFor = request.restartFor
    ensure(
      typeof restartFor === 'string' && restartFor.trim() === restartFor && !!restartFor,
      '须传原测试 job',
    )
    restart.assign(t, { ...request, restartFor })
  }
  if (role === OPS) {
    ensure(
      t.projectId &&
        (['build', 'fix', 'diagnose'].includes(t.stage) || request.restartFor) &&
        !nonempty(t.verification) &&
        (request.environmentMode === 'read' || request.environmentMode === 'exclusive') &&
        !request.accountPool &&
        !request.dataMode &&
        !nonempty(request.resources) &&
        !request.system &&
        (!request.buildTool || request.environmentMode === 'exclusive'),
      '实施岗仅本机环境，使用 environmentMode=exclusive 或 read，不分配代码、账户、远程或数据写入',
    )
  }
}

function resourceKeys(
  { t, job, role, db, queued, handoff }: Reservation,
  request: Request,
  creating: boolean,
): string[] {
  let resources: string[]
  if (Object.hasOwn(request, 'resources')) {
    const requested: string[] = names(request, 'resources')
    resources = requested.map((id) => key(id))
  } else {
    resources = queued ? [...queued.resources] : ['slot:' + t.item + '/' + job]
  }
  const prior = queued ?? handoff
  if (nonempty(prior)) {
    ensure(!creating || nonempty(prior?.testData), '接管或排队不能更换数据目标')
    if (nonempty(prior?.testData)) request.testData = prior?.testData
  }
  if (t.caseSource?.copyFrom && role === QA && t.stage === 'test') {
    ensure(creating || nonempty(request.testData), '复制只在 dataMode=create 的隔离测试中使用')
  }
  if (creating || nonempty(request.testData)) delivery.isolate_test_data(t, request, resources)
  if (request.restartFor) {
    verify(db, t, true)
    ensure(
      resources.every((resource) => resource.startsWith('slot:')),
      '重启协作沿用原测试环境占用，不能添加写入范围',
    )
  } else {
    resources = delivery.resource_keys(db, t, request, resources)
  }
  if (handoff && nonempty(handoff)) {
    ensure(equal(new Set(handoff.resources), new Set(resources)), '接管必须保留原资源边界')
  }
  return resources
}

function requireAvailable(
  { t, job, role }: Reservation,
  pending: Record<string, WaitingJob>,
  active: Active[],
) {
  ensure(
    !Object.entries(t.checkStop ?? {}).some(([id, stop]) => id === job || stop.role === role),
    '先核实上次派工结果，用 checked 记录恢复依据',
  )
  ensure(
    !active.some((lease) => lease.item === t.item && lease.job.role === role),
    '本需求该角色已有派工，请核对或等待释放',
  )
  ensure(
    !Object.entries(pending).some(([id, wait]) => id !== job && wait.role === role),
    '该角色正在排队，先核实原任务',
  )
}

function allocate(
  { t, rows, db, job, role }: Reservation,
  request: Request,
  resources: string[],
  active: Active[],
): Allocation | null {
  accounts.direct(db, resources)
  let selected: string | string[] | null = null
  if (t.coordinatorChat) {
    const [granted, account]: [boolean, string | string[] | null] = schedule.request(
      db,
      rows,
      t,
      request,
      job,
      role,
      resources,
    )
    if (!granted) return null
    selected = account
  } else if (Object.hasOwn(request, 'accountPool')) {
    val(request, 'note')
    ensure(!resources.some((id) => id.startsWith('account:')), '不能同时指定账号和账号池')
    const pool: string = val(request, 'accountPool', 350)
    const account: string | null = accounts.allocate(db, rows, pool)
    if (!account || active.length >= schedule.policy(db).maxExecutors) {
      accounts.wait(t, job, pool, role, resources)
      const wait: WaitingJob = at(t.accountWait, job)
      if (Object.hasOwn(request, 'scope')) wait.scope = request.scope
      if (Object.hasOwn(request, 'include')) wait.include = request.include
      return null
    }
    selected = account
  }
  const identities = Array.isArray(selected) ? selected : selected ? [selected] : []
  resources.push(...identities)
  for (const lease of active) {
    for (const resource of resources) {
      for (const other of lease.job.resources) {
        ensure(
          !overlap(resource, other),
          '资源 ' + resource + ' 与事项 #' + lease.item + ' 的 ' + other + ' 冲突',
        )
      }
    }
  }
  ensure(
    slotCost(request, t.jobs) === 0 || active.length < schedule.policy(db).maxExecutors,
    '执行名额已满，请排队',
  )
  if (!Object.hasOwn(request, 'accountPool')) return {}
  return {
    accountPool: request.accountPool,
    account: identities[0],
    ...(identities.length > 1 ? { accounts: identities } : {}),
  }
}

function register(
  { t, rows, db, job, role }: Reservation,
  request: Request,
  resources: string[],
  allocation: Allocation,
) {
  clear_wait(t, job)
  const plan: { graph?: { ready: string[] } } = preview(t)
  const entry: DispatchJob = {
    role,
    resources,
    ref: '',
    since: new Date().toISOString(),
    instruction: val(request, 'note'),
    engine: policy.engine(t, role, role === 'Worker' ? projects.config(db, 'models') : {}),
  }
  t.jobs[job] = entry
  if (request.restartFor) {
    entry.restartRef = t.jobs[request.restartFor].ref
    entry.restartFor = request.restartFor
  }
  if (role === 'Worker' && t.coordinatorChat) entry.parentRef = val(request, 'parentRef')
  if (request.jointCheck === true) {
    entry.smokeBaseline = devcheck.current(t)
  } else if (
    ENGINEERS.has(role) &&
    (t.stage === 'build' || t.stage === 'fix') &&
    t.workspace?.mode === 'write' &&
    !nonempty(maintenance.active(t))
  ) {
    entry.development = true
  }
  if (plan.graph?.ready.includes(job)) entry.graphReady = true
  const fields: readonly (keyof Placement)[] = recovery.PLACEMENT_FIELDS
  for (const field of fields) {
    if (Object.hasOwn(request, field)) Object.assign(entry, { [field]: request[field] })
  }
  entry.checkpoint = {
    at: now(),
    done: '已登记，未确认执行',
    next: val(request, 'note'),
    sideEffects: '未核实',
  }
  Object.assign(entry, allocation)
  if (Object.hasOwn(request, 'chat')) {
    let route: string = val(request, 'chat')
    if (route !== 'new') {
      route = check_chat(t, role, route, rows, entry)
      ensure(t.chats?.[role] === route, '未找到本需求的原聊天，请先核对路由')
    } else if (Object.hasOwn(t.chats ?? {}, role)) {
      entry.replacementReason = val(request, 'replacementReason')
    }
    entry.target = route
    if (request.event) entry.dispatchEvent = request.event
  }
  t.next = val(request, 'note')
}

export function reserve(
  t: TransitionTask,
  event: TransitionEvent<'reserve'>,
  rows: readonly TransitionTask[],
  db: Connection | null,
): null {
  if (t.stage === 'test' && event.role === QA && casebook.required(t)) requireCoverage(t)
  ensure(
    ['plan', 'build', 'test', 'fix', 'diagnose'].includes(t.stage),
    '当前阶段不可派工，裁决由本单负责人处理',
  )
  if (Object.hasOwn(event, 'accountPool')) {
    event = { ...event, accountPool: accounts.canonical(val(event, 'accountPool', 350)) }
  }
  ensure(t.run, '请先绑定实际 Run')
  const job: string = val(event, 'job')
  ensure(!Object.hasOwn(t.jobs, job), '已占用任务编号')
  const role: string = val(event, 'role')
  if (!t.projectId && !t.sessionScope && ENGINEERS.has(role) && t.stage === 'build') {
    const inferred = inferScope(event)
    if (inferred) t.sessionScope = inferred
  }
  if (t.coordinatorChat) {
    if (customBinding(t, role))
      ensure(
        (t.workflow?.business || t.firstHandoff) &&
          !t.projectId &&
          !event.accountPool &&
          !event.environmentMode &&
          !event.buildTool &&
          !event.dataMode &&
          !event.resources &&
          !event.system &&
          !event.parentRef,
        '通用岗位仅执行本团队业务流程',
      )
    else
      ensure(SPECIALISTS.has(role) || role === 'Worker', '仅向团队在用岗位派工，评审及裁决由本单负责人完成')
  }
  const first = firstCheck(t)
  if (first && (role === QA || role === REVIEWER)) ensure(role === first, '当前流程须先派' + first)
  if (role !== REVIEWER && nonempty(t.verification) && ['build', 'fix', 'test'].includes(t.stage)) {
    ensure(
      role === assignment(t) && !nonempty(t.inlineProof) && t.stage !== 'test',
      '单岗位任务复用原验收证据。范围扩大或需单独复验请先切回独立验收',
    )
  }
  ensure(!Object.hasOwn(event, 'testData'), 'testData 由调度器分配，独立新建测试数据用 dataMode=create')
  const pending: Record<string, WaitingJob> = waits(t)
  const queued = Object.hasOwn(pending, job) ? pending[job] : undefined
  const handoff = t.handoffs && Object.hasOwn(t.handoffs, role) ? t.handoffs[role] : undefined
  const reservation = { t, rows, db, job, role, queued, handoff }
  const { resolved, creating } = prepareRequest(reservation, event)
  routeRequest(reservation, resolved)
  let resources = resourceKeys(reservation, resolved, creating)
  if (role === REVIEWER) reserveReview(t, resolved, resources)
  const active = rows.flatMap((row) => Object.values(row.jobs).map((job) => ({ item: row.item, job })))
  requireAvailable(reservation, pending, active)
  if (queued) {
    if (!Object.hasOwn(resolved, 'resources')) resources = [...queued.resources]
    ensure(
      (queued.pool ?? null) === (resolved.accountPool ?? null) &&
        queued.role === role &&
        equal(new Set(queued.resources), new Set(resources)),
      '原排队条件已变，先核实并撤销旧排队',
    )
  }
  const allocation = allocate(reservation, resolved, resources, active)
  if (allocation) {
    register(reservation, resolved, resources, allocation)
    if (
      ENGINEERS.has(role) &&
      ['build', 'fix'].includes(t.stage) &&
      resources.some((k) => /^(schema|contract|data):/.test(k))
    )
      t.reviewRisk = true
  }
  return null
}
