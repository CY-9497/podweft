import * as z from 'zod/mini'
import { ensure, nonempty, safeText, ValueError } from './collections'
import { ENGINEERS, QA, REVIEWER } from './roles'
import { git } from './runtime'
import type { Task, Project } from './delivery-types'
import type { DispatchJob, TransitionTask, TransitionEvent } from './transition-types'

const text = z.string().check(z.minLength(1))
const finding = z.strictObject({
  id: text,
  level: z.literal(['P0', 'P1', 'P2', 'P3']),
  file: text,
  line: z.int().check(z.positive()),
  problem: text,
  suggestion: text,
  evidence: text,
})
const report = z.strictObject({
  candidate: text,
  head: text,
  base: text,
  evidence: text,
  findings: z.array(finding),
  resolved: z.optional(z.array(z.strictObject({ id: text, evidence: text }))),
})
export type ReviewReport = z.output<typeof report>
type Finding = z.output<typeof finding> & { rechecks: number }
type Policy = NonNullable<Project['codeReview']>
export interface CodeReview {
  version: number
  candidate: string
  head: string
  base: string
  policy: Policy
  required: boolean
  reason: string
  status: 'skipped' | 'pending' | 'blocked' | 'decision' | 'passed'
  recheck?: Finding[]
  findings?: Finding[]
  resolved?: ReviewReport['resolved']
  evidence?: string
  ref?: string
  flowStage?: number
  flowRevision?: string
  decision?: { choice: 'accept' | 'fix'; note: string }
}

type ReviewTask = Task & {
  batchBase?: string
  developers?: Record<string, unknown>
  regressions?: Record<string, unknown>
  strategy?: { materials?: Record<string, string> }
  jointReasons?: string[]
  workflow?: import('../engine/workflow').Workflow
}
// Respect an explicitly sequenced pair. A workflow with one role only, or a
// parallel stage, keeps the normal concurrent dispatch path.
export function firstCheck(t: TransitionTask & { workflow?: ReviewTask['workflow'] }) {
  const flow = t.workflow
  if (!flow || t.stage !== 'test' || t.codeReview?.status !== 'pending' || t.testRef || t.tester !== QA)
    return
  const next = (role: string) =>
    flow.stages.findIndex(
      (group, i) =>
        i >= flow.current &&
        group.some((node, k) => node.role === role && (i !== flow.current || !flow.completed.includes(k))),
    )
  const review = next(REVIEWER),
    qa = next(QA)
  if (review < 0 || qa < 0 || review === qa) return
  return review < qa ? REVIEWER : QA
}
function risk(t: ReviewTask) {
  if (t.codeReviewRequired) return '负责人明确要求'
  if (t.codeReview?.required) return '候选变化后复审'
  if (t.workflow?.stages.some((group) => group.some((node) => node.kind !== 1 && node.role === REVIEWER)))
    return '已发布流程指定代码审查'
  if (t.strategy?.exposure === 'high' || ['L', 'XL'].includes(t.review?.size ?? '')) return '高风险或较大需求'
  if (Object.keys(t.developers ?? {}).filter((k) => ENGINEERS.has(k)).length > 1) return '跨岗开发'
  if (t.reviewRisk || nonempty(t.regressions) || nonempty(t.jointReasons)) return '公共逻辑或关联变更'
  if (
    t.strategy?.materials?.contract ||
    t.strategy?.materials?.sql ||
    Object.values(t.cases ?? {}).some((c) => c.via === 'data')
  )
    return '契约或数据变更'
  return ''
}
function distinctBot(team: TransitionTask['teamScope']) {
  const bots = team?.bots
  const bot = bots?.[REVIEWER]
  if (!bot?.id || !bot.name) return false
  return !Object.entries(bots ?? {}).some(
    ([role, b]) => role !== REVIEWER && (b.id === bot.id || b.name === bot.name),
  )
}

export function requireReviewBinding(
  team: TransitionTask['teamScope'],
  policy: Policy = 'risk',
  task: { mode?: string; workType?: string; codeReviewRequired?: boolean },
) {
  if (task.mode === 'report' || !['delivery', 'amend'].includes(task.workType ?? 'delivery')) return
  if (task.codeReviewRequired)
    ensure(policy !== 'off' && distinctBot(team), '已要求代码审查，请先启用并绑定独立代码审查工程师')
  ensure(
    policy !== 'all' || distinctBot(team),
    '项目要求全部代码审查，请先为团队发布独立代码审查工程师绑定，再受理交付',
  )
}
function independent(t: TransitionTask) {
  return !!t.coordinatorChat && distinctBot(t.teamScope)
}

// The policy is frozen with the candidate. A previously unbound installation never
// acquires a mandatory role from the default setting alone.
export function freezeReview(t: ReviewTask, policy: Policy = 'risk') {
  const prior = t.codeReview
  const w = t.workspace
  const start = t.batchBase ?? w?.base
  if (
    t.mode !== 'delivery' ||
    w?.mode !== 'write' ||
    !start ||
    t.verification?.kind === 'design' ||
    (start === w.head && !prior?.required)
  ) {
    delete t.codeReview
    return
  }
  ensure(['risk', 'off', 'all'].includes(policy), '代码审查设置须为 off、risk 或 all')
  const bound = independent(t)
  const requiredByLead = t.codeReviewRequired || policy === 'all'
  ensure(!requiredByLead || (policy !== 'off' && bound), '已要求代码审查，请先启用并绑定独立代码审查工程师')
  const trigger = policy === 'all' ? '项目要求全部审查' : risk(t)
  const required = policy !== 'off' && !!trigger && bound
  if (
    required &&
    !prior?.required &&
    w.path &&
    !git(w.path, 'diff', '--name-only', '--no-renames', '-z', start, w.head, '--')
  ) {
    delete t.codeReview
    return
  }
  const reason =
    policy === 'off'
      ? '项目已关闭代码审查'
      : !bound
        ? '未绑定独立代码审查工程师'
        : trigger || '未命中审查条件'
  const previous = prior?.required ? prior : undefined
  const recheck =
    previous?.status === 'passed'
      ? []
      : (previous?.findings?.filter((f) => f.level !== 'P3') ?? previous?.recheck)
  if (previous?.ref && previous.head === w.head && recheck?.length)
    throw new ValueError('上轮审查问题尚无新提交，请修复后再冻结候选')
  const base = previous?.ref && previous.head !== w.head ? previous.head : (previous?.base ?? start)
  t.codeReview = {
    version: t.version,
    candidate: t.candidate,
    head: w.head,
    base,
    policy,
    required,
    reason,
    status: required ? 'pending' : 'skipped',
    ...(recheck?.length ? { recheck } : {}),
  }
  if (required) {
    const first = firstCheck(t)
    t.next = first
      ? '按流程先派' + first
      : t.testRef
        ? '派独立代码审查，保留当前实测证据'
        : '同一候选并行派独立验收和代码审查'
  }
}

function current(t: TransitionTask) {
  const r = t.codeReview
  if (
    !r?.required ||
    !independent(t) ||
    r.version !== t.version ||
    r.candidate !== t.candidate ||
    r.head !== t.workspace?.head ||
    r.head !== t.build?.head ||
    r.candidate !== t.build?.candidate ||
    r.version !== t.build?.version
  )
    throw new ValueError('缺少本轮已冻结候选及独立代码审查绑定')
  return r
}
export function requireReview(t: TransitionTask) {
  if (!t.codeReview?.required) return
  const r = current(t)
  ensure(
    r.status === 'passed' && r.ref && r.evidence && r.ref !== t.testRef,
    '代码审查未通过，先核实当前候选的独立审查回执及阻断项',
  )
}
export function reserveReview(t: TransitionTask, x: TransitionEvent<'reserve'>, resources: string[]) {
  const r = current(t)
  ensure(t.stage === 'test' && r.status === 'pending', '仅待审候选可派代码审查工程师')
  ensure(
    !x.parentRef &&
      !x.jointCheck &&
      !x.restartFor &&
      !x.accountPool &&
      !x.environmentMode &&
      !x.dataMode &&
      !x.buildTool &&
      !x.system &&
      !x.sharedLogic &&
      resources.every((k) => k.startsWith('slot:')) &&
      (!x.scope || x.scope.length === t.criteria.length),
    '代码审查只读完整候选差异，仅使用执行名额',
  )
}
export function submitReview(
  t: Task,
  x: { job?: string; ref?: string; report?: unknown },
  actor: string | null,
) {
  const r = current(t)
  const j = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : undefined
  if (
    !actor ||
    actor === t.coordinatorChat ||
    !j?.ref ||
    j.ref !== x.ref ||
    j.chat !== actor ||
    t.chats?.[REVIEWER] !== actor ||
    j.role !== REVIEWER ||
    j.parentRef ||
    Object.entries(t.chats).some(([role, chat]) => role !== REVIEWER && chat === actor)
  )
    throw new ValueError('仅本次在途独立审查岗原会话可提交')
  ensure(t.stage === 'test' && r.status === 'pending' && !j.reviewReport, '仅可提交一次当前候选审查回执')
  const parsed = z.safeParse(report, x.report)
  if (!parsed.success)
    throw new ValueError(
      '审查传 candidate、head、base、evidence 和 findings，逐项填写 id、level、file、line、problem、suggestion、evidence',
    )
  const data = parsed.data
  ensure(
    data.candidate === r.candidate && data.head === r.head && data.base === r.base,
    '审查差异与冻结候选不符',
  )
  safeText(data.evidence, 1000)
  const path = t.workspace?.path
  if (!path) throw new ValueError('缺少审查工作区')
  const files = new Set(
    git(path, 'diff', '--name-only', '--no-renames', '-z', r.base, r.head, '--').split('\0').filter(Boolean),
  )
  const prior = new Map(r.recheck?.map((f) => [f.id, f]))
  const seen = new Set<string>()
  for (const f of data.findings) {
    const id = safeText(f.id, 80)
    ensure(id === f.id && !seen.has(id), '审查问题编号须稳定且唯一')
    seen.add(id)
    const old = prior.get(id)
    ensure(
      !old || !['P0', 'P1'].includes(old.level) || ['P0', 'P1'].includes(f.level),
      '未解决的阻断项须沿用 P0 或 P1，修复后用 resolved 给出证据',
    )
    ensure(files.has(f.file) || prior.get(id)?.file === f.file, '问题文件不属于本轮差异或复审范围')
    for (const value of [f.file, f.problem, f.suggestion, f.evidence]) safeText(value, 500)
  }
  for (const f of data.resolved ?? []) {
    ensure(prior.has(f.id) && !seen.has(f.id), '只可核销上轮未解决的问题，编号不得重复')
    ensure(files.size > 0 && r.head !== r.base, '没有代码差异，不能核销上轮问题')
    safeText(f.evidence, 500)
    seen.add(f.id)
  }
  ensure(
    [...prior.keys()].every((id) => seen.has(id)),
    '复审须逐项保留原编号或在 resolved 给出修复证据',
  )
  j.reviewReport = data
}

export function finishReview(t: TransitionTask, j: DispatchJob) {
  const r = current(t)
  const data = j.reviewReport
  if (
    !data ||
    j.role !== REVIEWER ||
    t.stage !== 'test' ||
    r.status !== 'pending' ||
    data.head !== r.head ||
    data.candidate !== r.candidate ||
    data.base !== r.base ||
    !j.ref ||
    !j.chat ||
    j.chat !== t.chats?.[REVIEWER]
  )
    throw new ValueError('代码审查尚无本轮原岗登记的有效回执')
  r.ref = j.ref
  if (j.flowRevision && j.flowStage !== undefined) {
    r.flowRevision = j.flowRevision
    r.flowStage = j.flowStage
  }
  r.evidence = data.evidence
  if (data.resolved?.length) r.resolved = data.resolved
  r.findings = data.findings.map((f) => {
    const old = r.recheck?.find((o) => o.id === f.id)
    return { ...f, rechecks: old ? old.rechecks + 1 : 0 }
  })
  delete r.recheck
  r.status = r.findings.some((f) => f.level === 'P0' || f.level === 'P1')
    ? 'blocked'
    : r.findings.some((f) => f.level === 'P2')
      ? 'decision'
      : 'passed'
}

export function decideReview(t: TransitionTask, x: TransitionEvent<'review-decision'>): null {
  const r = current(t)
  ensure(
    t.stage === 'test' &&
      x.candidate === r.candidate &&
      x.reviewed === true &&
      r.ref &&
      !r.decision &&
      (r.status === 'blocked' || r.status === 'decision'),
    '请核实当前候选待处理的审查意见',
  )
  const note = safeText(x.note, 500)
  if (x.decision === 'accept') {
    ensure(r.status === 'decision', 'P0、P1 必须修复并重新审查')
    r.status = 'passed'
    r.decision = { choice: 'accept', note }
    return null
  }
  const owner = x.owner
  if (x.decision !== 'fix' || !owner || !ENGINEERS.has(owner))
    throw new ValueError('返工须传 decision=fix 并指定前端或后端主修岗位')
  const blockers = (r.findings ?? []).filter((f) => f.level !== 'P3')
  r.decision = { choice: 'fix', note }
  r.status = 'blocked'
  const cause = '代码审查 · ' + blockers.map((f) => f.id).join('、')
  t.repair = {
    tester: t.tester ?? QA,
    owner,
    failed: [...t.criteria],
    defects: [],
    baseline: t.candidate,
    cause,
    reviewRef: r.ref,
  }
  t.evidence = note
  if (t.verification && t.verification.role !== owner) delete t.verification
  if (t.rounds >= 3) {
    t.stage = 'decision'
    t.previous = 'escalate'
    t.owner = '研发总负责人'
    t.next = '已达返工上限，按原流程审批新方案'
  } else if (blockers.some((f) => f.rechecks >= 2)) {
    t.stage = 'escalate'
    t.owner = '研发总负责人'
    t.next = '同一审查问题两轮修复未消除，负责人核实证据后裁决新方案'
  } else {
    t.rounds++
    t.stage = 'fix'
    t.owner = owner
    t.next = note
  }
  return null
}
