import { waits } from './assignment'
import { key as resourceKey } from './fields'
import { current, kind, owner, matchesSmoke, ROLES, type SmokeSource } from './check-baseline'
import { at, ensure, equal, isKind, nonempty, safeText, ValueError, Exit } from './collections'
import { fileDigest, Path, processStamps } from './runtime'
import { file_states, taskChanges } from './delivery-workspace'
import { preview } from './task_graph'
import type { Job, Observation, Task } from './delivery-types'
import type { TransitionEvent, DispatchJob } from './transition-types'

export { FRONT, BACK, ROLES, current, kind, owner } from './check-baseline'

type Regression = NonNullable<NonNullable<DispatchJob['receipt']>['regression']>[number]
interface Development {
  ref: string
  summary: string
  commits?: string[]
  scope: string[]
}
interface DevState {
  integration?: string
  sourceReason?: string
  developers?: Record<string, Development>
  batchBase?: string
  regressions?: Record<string, Regression[]>
  lastSmoke?: { status: string; role: string; evidence: string; ref: string }
  navigation?: string
  graph?: import('./task_graph').Graph
}
type DevTask = Task & DevState & SmokeSource
type Delivery = Pick<Task, 'mode' | 'stage' | 'workspace' | 'verification' | 'strategy'>
interface Plan {
  integration?: string
  verification?: string
  sourceReason?: string
}

export function eligible(t: Delivery) {
  return (
    t.mode === 'delivery' &&
    t.workspace?.mode === 'write' &&
    (t.stage === 'build' || t.stage === 'fix') &&
    !nonempty(t.verification) &&
    !['verify', 'research', 'maintenance'].includes(t.strategy?.workType ?? '')
  )
}

function hasRuntimeCases(t: Pick<Task, 'cases'>) {
  return Object.values(t.cases ?? {}).some((c) => ['ui', 'api'].includes(at(c, 'via')))
}

export function configure(t: DevTask, x: Plan): null {
  if (!Object.hasOwn(x, 'integration')) return null
  const { integration, verification = 'independent' } = x
  ensure(
    ['ui', 'api', 'source'].includes(integration ?? '') &&
      t.workspace?.mode === 'write' &&
      (verification === 'independent' || (verification === 'self' && integration === 'source')),
    'integration 仅用于独立验收前的代码任务，填 ui、api 或 source',
  )
  ensure(
    integration !== 'api' || !Object.values(t.cases ?? {}).some((c) => at(c, 'via') === 'ui'),
    '有页面用例时由前端牵头',
  )
  if (integration === 'source') {
    t.sourceReason = safeText(x.sourceReason ?? '低风险源码变更由实施岗位同版自测')
    ensure(!hasRuntimeCases(t), '真实页面或接口用例不能降为纯源码验证')
  }
  t.integration = integration
  return null
}

export function fresh(t: SmokeSource, check_artifacts = true): boolean {
  const proof = t.smoke
  if (!proof || !nonempty(proof) || !matchesSmoke(t) || at(proof, 'via') !== kind(t)) return false
  const observed: Observation = at(proof, 'observed')
  const parts = observed.components ?? [observed]
  try {
    const stamps = processStamps(
      parts.filter((c) => Object.hasOwn(c, 'pid')).map((c): number => at(c, 'pid')),
    )
    return parts.every((c) => {
      if (Object.hasOwn(c, 'pid') && stamps.get(at(c, 'pid')) !== (c.stamp ?? null)) return false
      if (check_artifacts && Object.hasOwn(c, 'artifact'))
        return fileDigest([Path(c.artifact)]) === at(c, 'digest')
      return true
    })
  } catch (error) {
    if (error instanceof Exit) throw error
    return false
  }
}

export function changed(t: DevTask) {
  const w = t.workspace
  return nonempty(t.developers) || (!!w?.base && w.head !== (t.batchBase ?? w.base))
}

// If the task becomes independent, keep only a proven runtime check, never a QA verdict.
export function transfer_self(t: DevTask): null {
  const v = t.verification,
    proof = t.inlineProof
  if (v?.kind !== 'self' || !proof || !nonempty(proof)) return null
  const role: string = at(v, 'role')
  const developers = (t.developers ??= {})
  developers[role] = { ref: at(proof, 'ref'), scope: at(t, 'criteria'), summary: at(proof, 'evidence') }
  const observed: Observation = at(proof, 'observed')
  if (
    at(v, 'validation') !== 'runtime' ||
    role !== owner(t) ||
    at(proof, 'rounds') !== at(t, 'rounds') ||
    at(proof, 'version') !== at(t, 'version') ||
    unfinished(t).length
  )
    return null
  const results = t.caseReport?.results ?? {}
  if (
    Object.values(results).some((r) => at(r, 'status') !== 'PASS') ||
    Object.entries(t.cases ?? {}).some(
      ([id, c]) =>
        !Object.hasOwn(results, id) ||
        results[id].status !== 'PASS' ||
        at(results[id], 'via') !== at(c, 'via'),
    )
  )
    return null
  const workspace = at(t, 'workspace')
  const path = Path(at(workspace, 'path'))
  const code: NonNullable<Observation['code']> = at(observed, 'code')
  if (
    !equal(taskChanges(path, at(code, 'base'), workspace), new Set(Object.keys(code.files))) ||
    !equal(file_states(path, code.files), code.files)
  )
    return null
  const { code: _code, ...runtime } = observed
  const { ref, evidence } = proof
  t.smoke = { baseline: current(t), ref, role, via: kind(t), observed: runtime, evidence }
  t.lastSmoke = { status: '同版自测', role, evidence, ref }
  return null
}

export function pending(t: DevTask) {
  return eligible(t) && changed(t) && kind(t) !== 'source' && !fresh(t)
}
function failed(t: DevTask) {
  return t.lastSmoke?.status === 'FAIL' || t.lastSmoke?.status === 'BLOCKED'
}
function awaitingRepair(t: DevTask) {
  return t.stage === 'fix' && nonempty(t.repair) && !t.repair?.fixRef
}
export function suggest(t: DevTask) {
  if (
    nonempty(at(t, 'jobs')) ||
    !pending(t) ||
    nonempty(t.checkStop) ||
    nonempty(t.handoffs) ||
    nonempty(waits(t)) ||
    nonempty(t.workspaceWait) ||
    awaitingRepair(t)
  )
    return null
  const role = owner(t)
  const gaps = unfinished(t)
  if (gaps.length) return { action: 'dispatch', gaps, note: '交原岗修复或补证，同名场景回传更正结果' }
  if (failed(t))
    return { action: '先修复或恢复环境', role, note: '按失败层退原岗。条件变化后再 joint，附 correction。' }
  if (nonempty(t.graph)) {
    const ready: string[] = preview(t).graph?.ready ?? []
    if (ready.length) return { action: '核对就绪产物，开发齐备后 joint', ready, role }
  }
  return {
    role,
    chat: t.chats?.[role] ?? 'new',
    via: kind(t),
    head: at(at(t, 'workspace'), 'head') as string,
    action: 'joint',
    note: '确认本轮开发交付齐备、服务就绪，再由原岗联调。缺陷先退原岗，不能冒充独立验收。',
  }
}

type Request = Omit<TransitionEvent<'reserve'>, 'op' | 'note'>
export function prepare(t: DevTask, x: Request, prior: object | null): null {
  if (Object.hasOwn(x, 'sharedLogic')) {
    ensure(
      ROLES.has(at(x, 'role')) &&
        typeof x.sharedLogic === 'boolean' &&
        ['build', 'fix'].includes(at(t, 'stage')),
      'sharedLogic 仅用于前后端开发',
    )
  }
  if (!x.jointCheck) return null
  ensure(changed(t), '先核对本次开发交付，纯测试请按 verify 办理')
  ensure(
    x.jointCheck === true &&
      pending(t) &&
      at(x, 'role') === owner(t) &&
      t.coordinatorChat &&
      !nonempty(at(t, 'jobs')) &&
      !nonempty(t.checkStop) &&
      Object.keys(waits(t)).every((id) => id === x.job) &&
      !x.parentRef &&
      !x.system &&
      !x.buildTool &&
      !x.sharedLogic,
    '联调须待开发交付后由对应原岗单独实测，不改代码或构建',
  )
  ensure(!awaitingRepair(t), '先取得本轮修复回执')
  ensure(!unfinished(t).length, '公共逻辑回归未通过，请先交原岗处理')
  if (failed(t) && !nonempty(prior)) {
    ensure(x.correction, '上轮未通过，先说明修复或环境变化 correction')
    safeText(x.correction)
  }
  ensure(x.environmentMode === undefined || x.environmentMode === 'exclusive', '联调需独占已就绪的本地环境')
  ensure(x.dataMode == null || ['read', 'write', 'create'].includes(x.dataMode), '核实联调数据范围')
  if (!nonempty(prior)) {
    ensure(
      x.chat === undefined || x.chat === (t.chats?.[x.role] ?? 'new'),
      '联调复用原岗聊天，技术中断走接管',
    )
    ensure(
      (x.resources ?? []).every((resource) => /^(data|slot|account):/.test(resourceKey(resource))),
      '联调不分配文件、构建或契约写入',
    )
  }
  x.environmentMode = 'exclusive'
  return null
}

interface Service {
  action?: string
  state?: string
}
interface Receipt {
  completed?: boolean
  navigation?: string
  services?: Record<string, Service>
  smokeStatus?: string
  evidence?: string
  note?: string
  sharedLogic?: boolean
  regression?: Regression[]
  results?: unknown
  usage?: string
}
function unavailable(service: Service) {
  return service.state === 'down' || service.state === 'degraded' || service.action === 'failed'
}
function jointResult(t: DevTask, j: Job, x: Receipt, services: Service[]) {
  ensure(
    !['usage', 'regression', 'results', 'sharedLogic'].some((k) => Object.hasOwn(x, k)),
    '联调回执仅传 smokeStatus 和 evidence，不计独立结果',
  )
  const status = x.smokeStatus
  if (!status || !['PASS', 'FAIL', 'BLOCKED'].includes(status))
    throw new ValueError('联调填 smokeStatus 和 evidence，未证实用 BLOCKED')
  const evidence = safeText(x.evidence, 500)
  const { role, ref } = j
  if (status === 'PASS') {
    ensure(
      !services.some((r) => !isKind(r, 'dict') || unavailable(r)),
      '本轮所需服务不可用时请按实际情况填 BLOCKED 或 FAIL',
    )
    const baseline = current(t)
    ensure(
      nonempty(j.after) && equal(j.after, j.before) && equal(j.smokeBaseline, baseline) && role === owner(t),
      '缺少同一提交、环境及进程的联调前后观测',
    )
    t.smoke = { baseline, ref, role, via: kind(t), observed: j.after, evidence }
  } else {
    delete t.smoke
  }
  t.lastSmoke = { status, role, evidence, ref }
}

function recordRegression(t: DevTask, role: string, rows: Regression[] | undefined) {
  if (!Array.isArray(rows) || rows.length < 2)
    throw new ValueError('公共逻辑需列本次行为和至少一种相邻调用或原有行为')
  const fields = new Set(['scenario', 'expect', 'actual', 'status'])
  for (const row of rows) {
    ensure(
      isKind(row, 'dict') &&
        equal(new Set(Object.keys(row)), fields) &&
        ['PASS', 'FAIL', 'BLOCKED'].includes(row.status),
      '逐项填 scenario、expect、actual、status',
    )
    for (const text of [row.scenario, row.expect, row.actual]) safeText(text, 400)
  }
  ensure(new Set(rows.map((row) => row.scenario.trim())).size === rows.length, '各行要代表不同业务意图')
  const regressions = (t.regressions ??= {})
  const merged = [...(regressions[role] ?? []), ...rows]
  regressions[role] = Object.values(Object.fromEntries(merged.map((row) => [row.scenario.trim(), row])))
}

export function record(t: DevTask, j: Job, x: Receipt): null {
  const role: string = at(j, 'role')
  if (x.navigation != null) {
    ensure(role === '架构师' && j.ref && x.completed, '改动导航只接收架构师的交付')
    t.navigation = safeText(x.navigation, 3000)
  }
  const services = Object.values(x.services ?? {})
  if (
    services.some(
      (v) =>
        isKind(v, 'dict') &&
        (unavailable(v) || ['started', 'restarted', 'hot', 'stopped'].includes(v.action ?? '')),
    )
  )
    delete t.smoke
  if (!x.completed || !j.ref) return null
  if (x.smokeStatus != null) ensure(j.jointCheck, '只接收本次联调派工的状态')
  if (j.jointCheck) {
    jointResult(t, j, x, services)
    return null
  }
  if (!ROLES.has(role) || !['build', 'fix'].includes(t.stage) || t.workspace?.mode !== 'write') return null
  if (j.sharedLogic || x.sharedLogic || Object.hasOwn(x, 'regression'))
    recordRegression(t, role, x.regression)
  if (unfinished(t).length) delete t.inlineProof
  if (eligible(t)) {
    delete t.smoke
    delete t.lastSmoke
    const developers = (t.developers ??= {})
    developers[role] = {
      ref: j.ref,
      summary: safeText(x.evidence || at(x, 'note'), 1000),
      commits: j.commits ?? [],
      scope: nonempty(j.scope) ? j.scope! : at(t, 'criteria'),
    }
  }
  return null
}

function failedScenarios(rows: Regression[]) {
  return rows.filter((r) => at(r, 'status') !== 'PASS').map((r): string => at(r, 'scenario'))
}
export function unfinished(t: Pick<Task, 'stage'> & Pick<DevState, 'regressions'>): string[] {
  return Object.values(t.regressions ?? {}).flatMap(failedScenarios)
}

export function candidate(t: DevTask, x: { validation?: string }): null {
  const failures = unfinished(t)
  ensure(!failures.length, '公共逻辑回归尚未通过：' + failures.join('、'))
  if (!eligible(t)) return null
  const runtime = hasRuntimeCases(t)
  if (t.integration === 'ui' || t.integration === 'api' || (t.intakeId && runtime)) {
    ensure(changed(t), '先完成本次开发交付。纯验收请走 verify 任务')
  }
  if (!changed(t)) return null
  const { validation = 'runtime' } = x
  if (kind(t) === 'source') {
    ensure(validation === 'source', '纯源码任务需明确 source')
  } else if (validation === 'runtime' || t.integration || runtime) {
    ensure(
      validation === 'runtime' && fresh(t),
      '先用 act joint 派' + owner(t) + '完成当前版本真实联调，再独立验收',
    )
  }
  return null
}

interface BriefTask extends Pick<DevState, 'navigation' | 'regressions' | 'integration'> {
  stage: string
  developers?: Record<string, unknown>
  cases?: Record<string, { ac?: string; via?: string }>
  usage?: Record<string, { text: string }>
}
interface BriefResult {
  navigationHint?: string
  navigation?: string
  local?: string
  commit?: string
  jointCheck?: {
    via: string
    baseline: Job['smokeBaseline']
    handoff: Record<string, unknown>
    usage: Record<string, string>
  }
  goal?: string
  validationHint?: string
  regressionGaps?: string[]
  regressionRequired?: boolean
}
export function brief(
  t: BriefTask,
  j: Pick<Job, 'role' | 'jointCheck' | 'sharedLogic' | 'smokeBaseline'>,
  result: BriefResult,
): null {
  const role: string = at(j, 'role')
  if (role === '架构师') {
    result.navigationHint =
      '跨端设计按需在原稿列入口、调用链、既有能力、责任边界、相邻回归、未决点，回执附 navigation。'
  }
  if (!ROLES.has(role)) return null
  if (t.navigation) result.navigation = t.navigation
  if (j.jointCheck) {
    delete result.commit
    delete result.local
    result.jointCheck = {
      via: kind(t),
      baseline: at(j, 'smokeBaseline'),
      handoff: t.developers ?? {},
      usage: Object.fromEntries(Object.entries(t.usage ?? {}).map(([k, v]) => [k, at(v, 'text')])),
    }
    result.goal =
      '先核服务与提交一致，再实测最短主路径。使用本次 ref 登记 observe before/after，回传 smokeStatus 与 evidence。不得改代码、重启或替代 QA。'
  } else if (['build', 'fix'].includes(at(t, 'stage'))) {
    result.validationHint =
      '先定向验证，交付按项目门禁补齐。公共逻辑变更按业务意图列 regression，单个缺陷不能代替相邻回归。'
    const failed = failedScenarios(t.regressions?.[role] ?? [])
    if (failed.length) result.regressionGaps = failed
    if (j.sharedLogic || failed.length) result.regressionRequired = true
  }
  return null
}
