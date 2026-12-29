import { isDeepStrictEqual } from 'node:util'
import { ENGINEERS, OPS } from './roles'
import { assignment } from './assignment'
import { now } from './task-helpers'
import { ensure, Exit, isKind, nonempty, safeText, ValueError } from './collections'
import { processStamp } from './runtime'
import { inherits, signature, validateResults } from './followup'
import { record as recordDevelopment } from './devcheck'
import type { DispatchJob, TransitionTask } from './transition-types'
import type { Case } from './case_changes'
import type { Outcome, Receipt, Results } from './casebook-model'

export { OPS }
export const CHANNELS = new Set(['ui', 'api', 'data', 'manual', 'source', 'mock', 'ops'])
type Cases = Record<string, Case>
interface Plan {
  criteria: string[]
  cases?: Cases
  checks?: Record<string, string[]>
  review?: { hasUI?: boolean; steps?: string[] }
}
interface Proposal {
  cases?: unknown
}
const dictionary = (value: unknown): value is Record<string, unknown> => isKind(value, 'dict')
function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    isKind(value, 'dict') &&
    !!value &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  )
}
function validateCases(t: Plan, cases: unknown): asserts cases is Cases {
  if (!dictionary(cases) || !cases || !nonempty(cases)) throw new ValueError('用例按稳定编号提供')
  for (const [key, c] of Object.entries<unknown>(cases)) {
    safeText(key, 64)
    if (
      !exact(c, ['ac', 'via', 'action', 'expect']) ||
      typeof c.ac !== 'string' ||
      !t.criteria.includes(c.ac)
    )
      throw new ValueError('用例需要 ac、via、action、expect 并关联本批验收项')
    ensure(
      typeof c.via === 'string' && CHANNELS.has(c.via),
      key + ' 的 via 可选 ' + [...CHANNELS].sort().join(', '),
    )
    safeText(c.action)
    safeText(c.expect)
    if (t.cases && Object.hasOwn(t.cases, key))
      ensure(isDeepStrictEqual(t.cases[key], c), '已冻结的用例变更走需求变更')
  }
}
export function define(t: Plan, x: Proposal) {
  if (!Object.hasOwn(x, 'cases')) return null
  const cases = x.cases
  validateCases(t, cases)
  t.cases = { ...t.cases, ...cases }
  if (t.review?.hasUI)
    for (const [ac, checks] of Object.entries(t.checks ?? {})) {
      if (!checks.includes('flow')) continue
      const matching = Object.values(t.cases).filter((c) => c.ac === ac)
      ensure(!matching.length || matching.some((c) => c.via === 'ui'), ac + ' 缺少页面操作用例')
    }
  return null
}

export function prepare(
  t: TransitionTask,
  x: Proposal & { channels?: Record<string, string>; channelReason?: string },
) {
  define(t, x)
  if (!Object.hasOwn(x, 'channels')) return null
  ensure(
    ![t.history, t.caseReport, t.verification].some(nonempty) &&
      t.stage === 'build' &&
      t.strategy?.workType === 'verify',
    '仅首次只读核查候选前可更正结果项渠道',
  )
  safeText(x.channelReason)
  if (!x.channels) throw new ValueError('请核实更正渠道')
  for (const [key, via] of Object.entries(x.channels)) {
    const c = t.cases?.[key]
    if (!c || !isDeepStrictEqual(t.checks?.[c.ac], ['result']) || !['ops', 'manual'].includes(via))
      throw new ValueError('仅更正运维或人工核查的结果项，不能替代页面、逻辑或布局实测')
    c.via = via
  }
  return null
}

export function usage_text(value: unknown) {
  if (typeof value !== 'string') throw new ValueError('usage 需要脱敏操作说明文本')
  return safeText(value, [...value].length)
}

type Service = {
  action: string
  state?: string
  pid?: number | null
  head?: string
  version?: string
  health: string
}
type ServiceRecord = Service & { stamp: bigint | null; ref: string; environment: string; at: string }
type Input = Omit<Receipt, 'results' | 'services' | 'fixture'> & {
  completed?: boolean
  note?: string
  results?: unknown
  fixture?: unknown
  services?: Record<string, Service>
}
type Task = TransitionTask & {
  usage?: Record<string, { text: string; ac: string[] }>
  caseReport?: { retested?: Record<string, Outcome>; fixture?: Receipt['fixture'] }
}
function validateRows(t: Task, results: unknown): asserts results is Results {
  if (
    !results ||
    !dictionary(results) ||
    !nonempty(results) ||
    !Object.keys(results).every((k) => Object.hasOwn(t.cases ?? {}, k))
  )
    throw new ValueError('用例编号不属于本轮')
  for (const [key, row] of Object.entries<unknown>(results)) {
    if (
      !exact(row, ['via', 'status', 'actual', 'evidence']) ||
      typeof row.via !== 'string' ||
      !CHANNELS.has(row.via) ||
      typeof row.status !== 'string' ||
      !['PASS', 'FAIL', 'BLOCKED', 'UNTESTED'].includes(row.status)
    )
      throw new ValueError(key + ' 需带 via、status、actual、evidence')
    safeText(row.actual, 500)
    safeText(row.evidence, 500)
  }
}

function recordCases(t: Task, j: DispatchJob, x: Input) {
  const { results } = x
  ensure(
    j.role === assignment(t) && (t.stage === 'test' || nonempty(t.verification)) && x.completed && j.ref,
    '仅本轮实际验收回执可登记用例',
  )
  validateRows(t, results)
  if (t.stage === 'test' && t.build?.caseDesign && !t.verification) validateResults(t, j, results)
  const old = t.caseReport
  // Only same-baseline passes with a matching channel and original evidence
  // can survive a partial retest. New results always use the current reference.
  const previous =
    old && inherits(t, j)
      ? Object.fromEntries(
          Object.entries(old.results).filter(
            ([key, row]) => row.status === 'PASS' && old.refs?.[key] && t.cases?.[key]?.via === row.via,
          ),
        )
      : {}
  const retested: Record<string, Outcome> = {}
  if (old && old.candidate === t.candidate && old.version === t.version) {
    Object.assign(retested, old.retested)
    for (const key of Object.keys(results))
      if (Object.hasOwn(old.results ?? {}, key)) retested[key] = old.results[key].status
  }
  const merged = { ...previous, ...results }
  const refs = Object.fromEntries(
    Object.keys(merged).map((k) => [k, Object.hasOwn(results, k) ? j.ref : old?.refs[k]]),
  )
  const report = {
    retested,
    scopeHash: signature(t),
    ...(j.restartObserved && { restart: { case: j.restartCase, from: j.before, to: j.after } }),
    ref: j.ref,
    version: t.version,
    candidate: t.candidate ?? null,
    role: j.role,
    observed: j.after ?? null,
    results: merged,
    refs,
  }
  // The report file is added by the publisher later, if this task requires it.
  Object.assign(t, { caseReport: report })
}

function fixture(t: Task, j: DispatchJob, x: Input) {
  const data = x.fixture
  const prefix = j.testData?.prefix
  if (
    !t.caseReport ||
    !nonempty(x.results) ||
    !prefix ||
    !exact(data, ['name', 'method', 'retained', 'note']) ||
    (data.method !== 'copy' && data.method !== 'new') ||
    typeof data.retained !== 'boolean' ||
    !safeText(data.name, 180).startsWith(prefix + '-')
  )
    throw new ValueError('只登记本轮前缀的副本或独立新建对象，填写 name、method、retained 和 note')
  safeText(data.note, 400)
  ensure(data.method !== 'copy' || j.testData?.copyFrom, '未指定复制来源')
  Object.assign(t.caseReport, { fixture: data })
}

function serviceRecord(t: Task, j: DispatchJob, component: string, r: Service): ServiceRecord {
  safeText(component, 70)
  ensure(
    isKind(r, 'dict') &&
      Object.keys(r).every((k) => ['action', 'head', 'version', 'pid', 'health', 'state'].includes(k)) &&
      ['started', 'restarted', 'hot', 'reused', 'stopped', 'failed', 'observed'].includes(r.action),
    component + ' 需 action、pid、health、state 和实际 head 或独立 version',
  )
  if (j.environmentMode === 'read' || j.jointCheck)
    ensure(['observed', 'reused', 'failed'].includes(r.action), '只读诊断不能登记服务更新')
  const { state = 'unknown', pid = null } = r
  ensure(
    ['ready', 'degraded', 'down', 'unknown'].includes(state),
    component + ' state 需 ready/degraded/down/unknown',
  )
  const ended = r.action === 'stopped' || r.action === 'failed'
  ensure(!ended || state !== 'ready', '停止或失败不能标就绪')
  if (Object.hasOwn(r, 'head'))
    ensure(t.workspace && r.head === t.workspace.head, component + ' 版本不符，记录实际 version 并报告差异')
  if (Object.hasOwn(r, 'version')) safeText(r.version, 180)
  ensure(ended || r.head || r.version, component + ' 需要实际版本依据')
  safeText(r.health, 500)
  if (!(ended && pid === null) && !(pid != null && Number.isSafeInteger(pid) && pid > 0 && pid < 2 ** 32))
    throw new ValueError(component + ' 需要实际 pid')
  const stamp = ended || pid === null ? null : processStamp(pid)
  ensure(stamp || ended, '进程已退出，先核实运行结果')
  if (!t.environment) throw new ValueError('缺少字段 environment')
  return { ...r, state, stamp, ref: j.ref, environment: t.environment, at: now() }
}

type Job = Omit<DispatchJob, 'resources'> & { resources?: string[] }
export function record(t: Task, job: Job, x: Input) {
  const j: DispatchJob = { ...job, resources: job.resources ?? [] }
  if (Object.hasOwn(x, 'usage')) {
    ensure(
      ENGINEERS.has(j.role) && ['build', 'fix'].includes(t.stage) && j.ref && x.completed,
      '操作提示仅随已完成的开发回执传递',
    )
    const usage = (t.usage ??= {})
    usage[j.role] = { text: usage_text(x.usage), ac: j.scope?.length ? j.scope : t.criteria }
  }
  if (x.results != null) recordCases(t, j, x)
  if (Object.hasOwn(x, 'fixture')) fixture(t, j, x)
  const updates = x.services
  if (updates != null) ensure(isKind(updates, 'dict') && nonempty(updates), 'services 按组件填写')
  recordDevelopment(t, j, x)
  if (updates == null) {
    ensure(
      !(j.role === OPS && j.environmentMode === 'exclusive' && x.completed),
      '实施岗更新或复用后请附 services 回执。若阻塞请按实际停止状态登记',
    )
    return null
  }
  ensure(
    (ENGINEERS.has(j.role) || j.role === OPS) &&
      (['build', 'fix'].includes(t.stage) || (t.stage === 'test' && j.restartFor)) &&
      (j.environmentMode === 'read' || j.environmentMode === 'exclusive') &&
      j.ref &&
      x.completed &&
      t.projectId,
    '仅本项目已绑定环境的开发或实施岗可登记已核实的本机运行版本',
  )
  const records = Object.fromEntries(Object.entries(updates).map(([k, r]) => [k, serviceRecord(t, j, k, r)]))
  Object.assign(t, { services: { ...t.services, ...records } })
  return null
}

export interface Runtime {
  services?: Record<string, Partial<ServiceRecord>>
  environment?: string
  workspace?: { head?: string }
}
export function services(t: Runtime) {
  const out: Record<string, Partial<ServiceRecord> & { state: string; advice: string }> = {}
  for (const [key, r] of Object.entries(t.services ?? {})) {
    let live = false
    if (r.stamp && r.environment === t.environment && (!r.head || r.head === t.workspace?.head)) {
      try {
        live = !!r.pid && processStamp(r.pid) === r.stamp
      } catch (error) {
        if (error instanceof Exit) throw error
      }
    }
    const state = /\b(?:DOWN|503|OUT_OF_SERVICE)\b/i.test(r.health ?? '') ? 'down' : (r.state ?? 'unknown')
    const advice =
      live && state === 'ready'
        ? '核对当前就绪及实际产物一致后复用'
        : '先核对版本、健康和影响范围，禁止直接重启'
    out[key] = { ...r, state, advice }
  }
  return out
}

export function gaps(
  t: Pick<TransitionTask, 'stage' | 'testRef' | 'inlineProof' | 'caseReport' | 'version' | 'cases'>,
) {
  const report = t.caseReport
  const ref = t.stage === 'test' ? t.testRef : t.inlineProof?.ref
  const results = ref && report?.ref === ref && report.version === t.version ? report.results : {}
  const missing: Record<string, string> = {}
  for (const [key, c] of Object.entries(t.cases ?? {})) {
    const row = results[key]
    if (row?.status !== 'PASS') missing[key] = row?.status ?? '缺结果'
    else if (row.via !== c.via) missing[key] = '需 ' + c.via + '，实测 ' + row.via
  }
  return missing
}
