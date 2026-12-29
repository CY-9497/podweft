import { isDeepStrictEqual } from 'node:util'
import { overlap } from '../engine/resource-policy'
import { fences, unmet } from '../engine/queue-policy'
import { waits } from './assignment'
import { ensure, nonempty, safeText, ValueError } from './collections'
import { lookup, select } from './environments'
import { val, key as resourceKey } from './fields'
import { rows } from './queries'
import { pending, start, type Request, type Operation, type Reviewing } from './review-state'
import { type Connection } from './runtime'
import { casefold } from './strings'
import { now } from './task-helpers'
import type { TransitionEvent, TransitionTask } from './transition-types'
export { POLICY } from './environments'

export const OPS = ['ops-review', 'ops-take', 'ops-result', 'ops-drop']
export const ACTS: Record<string, Record<string, string>> = {
  jenkins: { deploy: '构建并部署', rebuild: '重新构建并部署', configure: '修改流水线' },
  k8s: { restart: '重启', deploy: '更新镜像', rollback: '回滚', scale: '调整副本', configure: '修改配置' },
}
export const FIELDS = ['targetEnv', 'system', 'component', 'operation', 'revision', 'change', 'impact']
export const BASE = new Set(['event', 'op', 'rev', 'item', 'version'])
const reserved = new Set([
  'jenkins',
  'kubectl',
  'k8s',
  'kubernetes',
  'kubesphere',
  'deployment',
  'deploy',
  'ops',
  'rollout',
])
type Action = TransitionEvent<'ops-review' | 'ops-take' | 'ops-result' | 'ops-drop'>
type Change = TransitionEvent<'ops-review' | 'ops-take'>
interface Grant {
  request: string
  target: Operation
  version: number
  candidate: string
  coordinator: string
  run: string
  stage: string
  approvedAt: number
}
type Running = Grant & { resources: string[]; takenAt: string }
export interface Operations {
  opsGrant?: Grant
  opsRunning?: Running
  lastOperation?: Running & { outcome: string; evidence: string }
}
type Task = Reviewing & Operations & { integrationOwner?: unknown }
interface Dispatch {
  op: string
  system?: string
  environmentMode?: string
  dataMode?: string
  buildTool?: string
  resources?: string[]
  operation?: string
}

export function dispatch_guard(x: Dispatch) {
  if (x.op !== 'reserve') return null
  if (
    ['jenkins', 'k8s', 'kubesphere', 'kubernetes'].includes(
      String(x.system ?? '')
        .trim()
        .toLowerCase(),
    )
  )
    ensure(x.environmentMode === 'read' && x.dataMode !== 'write', '岗位管理站点仅可只读核查')
  const labels = [String(x.buildTool ?? ''), String(x.environmentMode ?? '')]
  for (const resource of x.resources ?? []) {
    const raw = String(resource)
    const split = raw.indexOf(':')
    const kind = split === -1 ? raw : raw.slice(0, split)
    labels.push(kind)
    if (['service', 'builder'].includes(casefold(kind.trim())))
      labels.push(raw.slice(split + 1).split('/')[0])
  }
  ensure(
    !labels.some((s) => reserved.has(casefold(s.trim()))) &&
      !['operation', 'ops', 'permit', 'deploy', 'opsApproval'].some((k) => Object.hasOwn(x, k)),
    '岗位只读核查 Jenkins/K8s。实际变更由本单负责人在原卡逐次询问用户，使用 ops-review，不通过 reserve 授权',
  )
  return null
}

interface Site {
  access?: string
  mutation?: string
  entry: string
  jobs?: Record<string, string>
  branchParameter?: string
  release?: Record<string, unknown>
  workloads?: Record<string, string>
  cluster?: string
  namespace?: string
  workspace?: string
}
const onlyFields = (x: object, fields: string[]) =>
  Object.keys(x).every((k) => BASE.has(k) || fields.includes(k))

export function target(db: Connection, t: Pick<Task, 'projectId'>, x: Change): Operation {
  ensure(onlyFields(x, x.op === 'ops-take' ? [...FIELDS, 'request'] : FIELDS), '变更申请仅允许登记指定字段')
  const system = safeText(x.system, 128)
  const operation = safeText(x.operation, 128)
  const component = safeText(x.component, 128)
  const targetEnv = safeText(x.targetEnv, 128)
  const revision = safeText(x.revision, 128)
  const change = safeText(x.change, 240)
  const impact = safeText(x.impact, 240)
  ensure(
    Object.hasOwn(ACTS, system) && Object.hasOwn(ACTS[system], operation),
    '未知系统或动作，请核对变更范围',
  )
  ensure(['backend', 'frontend'].includes(component), '逐项确认目标组件')
  if (!t.projectId) throw new ValueError('实际环境变更需绑定项目')
  const projectId = t.projectId
  const env: { entry: string; systems: Record<string, Site> } = lookup(db, {
    projectId,
    environment: targetEnv,
    system,
  })
  const site = env.systems[system]
  ensure(
    site?.access === 'read-only' && site.mutation === 'ask-each-time',
    '站点配置不允许按次确认，保持只读',
  )
  const base = {
    projectId,
    system,
    operation,
    component,
    targetEnv,
    revision,
    change,
    impact,
    site: site.entry,
    entry: env.entry,
  }
  if (system === 'jenkins') {
    const job = site.jobs?.[component]
    ensure(
      job &&
        !job.split('/').some((k) => k === '.' || k === '..') &&
        /^(?:\/job\/[A-Za-z0-9_.-]+)+\/$/.test(job),
      '缺少已登记的 Jenkins 作业',
    )
    ensure(
      /^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(revision),
      '使用完整目标 Git 提交或配置摘要，不用浮动分支代替版本',
    )
    return {
      ...base,
      job,
      branchParameter: site.branchParameter ?? null,
      release: site.release?.[component] ?? null,
    }
  }
  const deployment = site.workloads?.[component]
  const { cluster, namespace, workspace } = site
  ensure(deployment && cluster && namespace && workspace, '此环境没有对应工作负载，禁止推测')
  ensure(
    /^(?:sha256:)?[0-9a-fA-F]{64}$/.test(revision),
    '使用完整目标镜像或配置摘要，重启、扩缩容用现有版本摘要',
  )
  return { ...base, cluster, namespace, workspace, deployment }
}

function ready(t: Task, data: readonly TransitionTask[]) {
  return !unmet(t, new Map(data.map((row) => [row.item, row]))).length
}

export function ask(db: Connection, t: Task, x: TransitionEvent<'ops-review'>) {
  ensure(
    t.projectId &&
      t.coordinatorChat &&
      t.run &&
      t.mode === 'delivery' &&
      ['plan', 'build', 'fix', 'test'].includes(t.stage) &&
      ![t.changeDraft, t.recoveryLimit, t.verification, pending(t)].some(nonempty) &&
      ready(t, rows(db)),
    '实际环境变更需绑定交付事项、项目和协调人，先处理依赖、待审事项及单岗验证',
  )
  ensure(!busy(t), '已有本次授权或未核实的操作，先对账')
  const p = target(db, t, x)
  const dest = p.job || [p.workspace, p.cluster, p.namespace, p.deployment].join('/')
  const artifact = [p.projectId, p.targetEnv, p.entry, p.site, dest, p.revision].join(' · ')
  const note =
    [ACTS[p.system][p.operation], p.component, p.change].join(' · ') +
    '。影响为 ' +
    p.impact +
    '。仅本次，重试需重问。'
  return start(t, { artifact, note }, 'operations', {
    target: p,
    coordinator: t.coordinatorChat,
    run: t.run,
    candidate: t.candidate ?? '',
  })
}

export function decided(t: Task, a: Request, choice: string) {
  if (!a.coordinator || a.coordinator !== t.coordinatorChat || !a.run || a.run !== t.run)
    throw new ValueError('负责人或 Run 变化，重新确认')
  if (choice === 'approve') {
    if (!a.target || a.candidate == null) throw new ValueError('目标、版本或执行现场变化，禁止沿用批准')
    t.opsGrant = {
      request: a.id,
      target: a.target,
      version: a.version,
      candidate: a.candidate,
      coordinator: a.coordinator,
      run: a.run,
      stage: a.prior,
      approvedAt: Date.now() / 1000,
    }
    t.next = '本次变更获准。核对现场后用 ops-take 一次，未执行不能报成功'
  } else t.next = '本次不更新环境，保留原需求。若需调整范围须重问'
  return null
}

export function busy(t: { stage?: string; opsRunning?: unknown; opsGrant?: unknown }) {
  return nonempty(t.opsRunning) ? t.opsRunning : t.opsGrant
}

export function locks(db: Connection, p: Operation) {
  const cfg: { services: string[] } = select(db, p.projectId, p.targetEnv)
  return ['env/' + p.targetEnv, ...cfg.services].map((v) => resourceKey('service:' + v))
}

// Reading the target again also checks for changed site or workload bindings.
// Consume the grant exactly once and keep locks until a matching result.
export function apply(db: Connection | null, t: Task, x: Action, data: readonly Task[]): null {
  if (x.op === 'ops-review') {
    if (!db) throw new ValueError('请先核实环境登记')
    return ask(db, t, x)
  }
  const request = val(x, 'request')
  if (x.op === 'ops-result') {
    const running = t.opsRunning
    if (!onlyFields(x, ['request', 'outcome', 'note']) || running?.request !== request)
      throw new ValueError('仅本次已取用操作可核对结果')
    ensure(['succeeded', 'failed', 'not-started'].includes(x.outcome), '结果未知请先只读核对，禁止重发')
    t.next = safeText(x.note)
    t.lastOperation = { ...running, outcome: x.outcome, evidence: t.next }
    delete t.opsRunning
    return null
  }
  const grant = t.opsGrant
  if (!grant || grant.request !== request)
    throw new ValueError('未获本次明确确认、请求失效或已取用，请先核对原卡')
  if (x.op === 'ops-drop') {
    ensure(onlyFields(x, ['request', 'note']), '仅记录放弃原因')
    t.next = safeText(x.note)
    delete t.opsGrant
    return null
  }
  if (!db) throw new ValueError('请先核实环境登记')
  const p = target(db, t, x)
  ensure(
    isDeepStrictEqual(grant.target, p) &&
      grant.version === t.version &&
      grant.run === t.run &&
      grant.stage === t.stage &&
      grant.candidate === t.candidate &&
      grant.coordinator === t.coordinatorChat &&
      ![t.jobs, waits(t), t.checkStop].some(nonempty) &&
      ready(t, data),
    '目标、版本或执行现场变化，禁止沿用批准',
  )
  const age = Date.now() / 1000 - grant.approvedAt
  ensure(age >= 0 && age <= 900, '本次确认超过 15 分钟，放弃后重新询问')
  const services = locks(db, p)
  for (const other of data) {
    const active = [...Object.values(other.jobs ?? {}).map((j) => j.resources), ...fences([other])]
    if (other.opsRunning && nonempty(other.opsRunning)) active.push(other.opsRunning.resources)
    ensure(
      active.every((group) => group && !group.some((r) => services.some((s) => overlap(s, r)))),
      '目标环境正在使用，先等待释放',
    )
  }
  t.opsRunning = { ...grant, resources: services, takenAt: now() }
  delete t.opsGrant
  t.next = '仅本单负责人可按已确认范围执行一次，结果未知先对账，不重发'
  return null
}

export function guard(t: Task, x: Dispatch) {
  dispatch_guard(x)
  if (busy(t)) {
    const allowed = nonempty(t.opsRunning)
      ? ['sync', 'note', 'ops-result']
      : ['sync', 'note', 'ops-drop', 'ops-take', 'cancel']
    ensure(
      allowed.includes(x.op),
      '当前有待取用授权或执行结果待核对。未执行用 ops-drop 放弃，已取用用 ops-result 登记事实',
    )
    if (x.op === 'cancel') delete t.opsGrant
  }
  return null
}
