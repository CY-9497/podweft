import { QA } from './roles'
import { now } from './task-helpers'
import { waits } from './assignment'
import { val } from './fields'
import { at, ensure, equal, isKind, nonempty, Path, type Connection, ValueError } from './runtime'
import { validPair, validateResults } from './followup'
import { verify } from './delivery-workspace'
import * as evolution from './evolution'
import * as handoff from './handoff'
import { safeText as safe } from './collections'
import * as schedule from './schedule'
import {
  valid,
  required,
  type CaseTask,
  type Cases,
  type Plan,
  type Receipt,
  type Results,
  type Steps,
} from './casebook-model'
import { publish } from './casebook-report'
import { directoryName } from './casebook-catalog'

export { valid, required, disposition } from './casebook-model'
export { publish, timings } from './casebook-report'
export { cell, table, location, save, slug, block, catalog, selected, reuse_info } from './casebook-catalog'

interface Submission {
  job?: string
  ref?: string
  plan?: unknown
  receipt?: unknown
}
interface Reconciliation {
  op?: string
  candidate?: string
  note?: string
  reviewed?: boolean
  reportOnly?: boolean
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return isKind(input, 'dict')
}

const priorities = ['P0', 'P1', 'P2', 'P3']
const kinds = ['主路径', '分支', '边界', '异常', '回归', '状态转换', '交接']
const encoding =
  process.platform === 'darwin'
    ? '在 zsh 中用 --file "$file" 提交 UTF-8 JSON。'
    : 'Windows PowerShell 管道先设 $OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)。'
export const stepHelp =
  'steps 按编号填 priority（' +
  priorities.join('/') +
  '）、kind（' +
  kinds.join('、') +
  '）、input（脱敏操作输入）。' +
  encoding

// Return all failing groups at once. Never echo sample inputs or unexpected values.
export function validateSteps(ids: string[], steps: unknown): asserts steps is Steps {
  if (!isRecord(steps)) throw new ValueError('steps 需要对象。' + stepHelp)
  const errors = new Map<string, string[]>()
  const add = (msg: string, key: string) => {
    const list = errors.get(msg) ?? []
    list.push(key.slice(0, 24))
    errors.set(msg, list)
  }
  const allowed = new Set(ids)
  let lostEncoding = false
  for (const key of ids) if (!Object.hasOwn(steps, key)) add('缺少步骤', key)
  for (const [key, row] of Object.entries(steps)) {
    if (!allowed.has(key)) {
      add('多余步骤，请核对编号或 extra', key)
      continue
    }
    if (!isRecord(row) || Object.keys(row).some((f) => !['priority', 'kind', 'input'].includes(f))) {
      add('每项只能有 priority、kind、input 三个字段', key)
      continue
    }
    if (typeof row.priority !== 'string' || !priorities.includes(row.priority))
      add('priority 可选 ' + priorities.join('/'), key)
    if (typeof row.kind !== 'string' || !kinds.includes(row.kind)) {
      if (typeof row.kind === 'string' && /[?�]/.test(row.kind)) lostEncoding = true
      add('kind 可选 ' + kinds.join('、'), key)
    }
    try {
      safe(row.input, 2000)
    } catch {
      add('input 需要 1 至 2000 字脱敏文本', key)
    }
  }
  if (errors.size) {
    const summary = Array.from(
      errors,
      ([message, keys]) =>
        keys.slice(0, 5).join('、') + (keys.length > 5 ? ' 等 ' + keys.length + ' 项' : '') + ' 的' + message,
    )
    throw new ValueError((lostEncoding ? '中文传输可能丢失。' + encoding : '') + summary.join('。'))
  }
}

function planSpec(t: CaseTask, input: unknown) {
  const message = '请传 module、feature、scope、preconditions、steps、limits，可附 extra 和 changed'
  if (!isRecord(input)) throw new ValueError(message)
  const spec = { ...input }
  const source = t.caseSource
  if (source && nonempty(source)) {
    ensure(
      (!Object.hasOwn(spec, 'module') || spec.module === at(source, 'module')) &&
        (!Object.hasOwn(spec, 'feature') || spec.feature === at(source, 'feature')),
      '沿用原功能目录，不能把其他功能材料混入',
    )
    spec.module = at(source, 'module')
    spec.feature = at(source, 'feature')
    spec.steps = Object.assign({}, at(source, 'steps'), spec.steps)
  }
  const fields = ['module', 'feature', 'scope', 'changed', 'preconditions', 'steps', 'limits', 'extra']
  ensure(
    Object.keys(spec).every((key) => fields.includes(key)),
    message,
  )
  if (Object.hasOwn(spec, 'extra')) {
    const extra = spec.extra
    ensure(
      isRecord(extra) &&
        Object.values(handoff.expandCases(extra)).every((c) => c.via !== 'mock' && c.via !== 'source'),
      '独立黑盒新增用例须按实际渠道验证',
    )
    handoff.define(t, { cases: extra })
  }
  return spec
}

function validateCoverage(t: CaseTask, cases: Cases) {
  const definitions = Object.values(cases)
  ensure(
    definitions.every((c) => !['source', 'mock'].includes(at(c, 'via'))),
    '黑盒验收不接受源码或模拟结果作为实测',
  )
  ensure(
    equal(new Set(definitions.map((c) => at(c, 'ac'))), new Set(at(t, 'criteria'))),
    '用例未覆盖全部验收项',
  )
}

function validateScope(cases: Cases, steps: Steps, scope: unknown): asserts scope is string {
  const seen = new Set<string>()
  const covered = new Set<string>()
  for (const [id, row] of Object.entries(steps)) {
    const c = cases[id]
    const signature = JSON.stringify([at(c, 'via'), at(c, 'action'), at(c, 'expect'), row.input.trim()])
    ensure(!seen.has(signature), '重复用例，请区分输入与预期')
    seen.add(signature)
    covered.add(row.kind)
  }
  ensure(scope === 'full' || scope === 'impact' || scope === 'retest', 'scope 用 full、impact 或 retest')
  covered.delete('交接')
  if (scope === 'full') {
    ensure(covered.has('主路径') && covered.size > 1, '全量验收须有主路径及分支、边界或回归')
  } else {
    ensure(covered.size > 0, '至少需要一项真实业务操作')
  }
}

export function submit(db: Connection, t: CaseTask, x: Submission, actor: string | null): null {
  const job = t.jobs[at(x, 'job')]
  if (
    !required(t) ||
    at(t, 'stage') !== 'test' ||
    !schedule.allowed(db, t) ||
    job?.role !== QA ||
    !actor ||
    job.chat !== actor ||
    job.ref !== at(x, 'ref') ||
    nonempty(job.before)
  ) {
    throw new ValueError('仅已绑定的测试工程师在实测前登记用例')
  }
  ensure(!nonempty(t.casePlan), '本候选已有用例，请读 context.casePlan，不重复写入')
  verify(db, t, true)
  const spec = planSpec(t, at(x, 'plan'))
  const cases: Cases = at(t, 'cases')
  validateCoverage(t, cases)
  const { steps, scope = 'impact', changed = [] } = spec
  validateSteps(Object.keys(cases), steps)
  validateScope(cases, steps, scope)
  if (!Array.isArray(changed) || !changed.every((id) => typeof id === 'string' && Object.hasOwn(cases, id))) {
    throw new ValueError('changed 只能填写本次确认变更的用例编号')
  }
  const preconditions = safe(spec.preconditions, 2000),
    limits = safe(spec.limits, 2000)
  const plan: Plan = {
    module: directoryName(spec.module),
    feature: directoryName(spec.feature),
    scope,
    changed,
    preconditions,
    limits,
    steps,
    candidate: at(t, 'candidate'),
    version: at(t, 'version'),
    ref: at(job, 'ref'),
  }
  t.casePlan = plan
  plan.file = publish(db, t)
  job.progressAt = now()
  job.checkpoint = {
    at: job.progressAt,
    done: '已登记 ' + Object.keys(cases).length + ' 项用例',
    next: '按用例实测',
    sideEffects: '仅更新测试用例文档',
  }
  return null
}

// Stage a structured receipt. The lead still verifies it and owns the verdict.
export function submit_results(t: CaseTask, x: Submission, actor: string | null): null {
  const job = t.jobs[at(x, 'job')]
  const isolated = handoff.isolatedReport(t)
  if (
    (!isolated && (!required(t) || !valid(t) || !nonempty(job?.after) || !job || !validPair(job))) ||
    at(t, 'stage') !== 'test' ||
    job?.role !== QA ||
    !actor ||
    job.chat !== actor ||
    job.ref !== at(x, 'ref') ||
    (isolated &&
      (t.chats?.[QA] !== actor ||
        job.parentRef ||
        job.restartFor ||
        job.jointCheck ||
        !t.run ||
        !t.coordinatorChat))
  ) {
    throw new ValueError(isolated ? '请核对本轮原测试岗、会话和派工引用' : '需原测试岗完成同版本前后观测')
  }
  const data = at(x, 'receipt')
  if (
    !isRecord(data) ||
    !Object.keys(data).every(
      (k) => ['results', 'accountStatus', 'fixture'].includes(k) || (isolated && k === 'temporary'),
    ) ||
    !isRecord(data.results)
  )
    throw new ValueError('只传 results、账号退出状态和可选 fixture' + (isolated ? '、temporary' : ''))
  const receipt = data as Pick<Receipt, 'fixture' | 'temporary'> & {
    results: Results
    accountStatus?: string
  }
  if (job.account) {
    ensure(
      ['logged-out', 'unused', 'unknown'].includes(receipt.accountStatus ?? ''),
      '请按实际状态填 accountStatus',
    )
  } else {
    ensure(!Object.hasOwn(data, 'accountStatus'), '未分配账号，无须传退出状态')
  }
  validateResults(t, job, receipt.results)
  const trial = structuredClone(t)
  handoff.record(trial, job, { ...receipt, completed: true })
  if (isolated) {
    trial.testRef = job.ref
    const missing = handoff.gaps(trial)
    for (const [id, issue] of Object.entries(missing))
      if (receipt.results[id]?.status === 'PASS')
        throw new ValueError(id + ' 的 via 不符，' + issue + '。保留真实渠道，缺证填 UNTESTED')
  }
  ensure(!nonempty(job.receipt) || equal(job.receipt, data), '已提交，不能覆盖原回执')
  job.receipt = receipt
  job.progressAt = now()
  job.checkpoint = {
    at: job.progressAt,
    done: '逐项实测回执已登记',
    next: '负责人核实结论',
    sideEffects: '核对本次测试对象与退出状态',
  }
  return null
}

// Check a delivered report independently of the product verdict.
export function blocked_report(t: CaseTask): null {
  const { assessment, caseReport: report, runtimeProof: proof } = t
  const ref = report?.ref
  ensure(t.strategy?.workType === 'verify' || t.mode === 'report', '研发交付的阻塞仍需复验，不能仅凭报告关闭')
  if (
    !required(t) ||
    !valid(t) ||
    assessment?.result !== 'BLOCKED' ||
    assessment.candidate !== t.candidate ||
    report?.candidate !== t.candidate ||
    assessment.version !== report.version ||
    report.version !== t.version ||
    !ref ||
    ref !== assessment.testRef ||
    proof?.ref !== ref ||
    proof.candidate !== t.candidate ||
    !equal(new Set(Object.keys(report.results ?? {})), new Set(Object.keys(at(t, 'cases')))) ||
    !Path(report.file ?? '').isFile()
  ) {
    throw new ValueError('仅核对有完整逐项结果、实测版本和报告的阻塞交付')
  }
  const issues: Record<string, string> = handoff.gaps({ ...t, stage: 'test', testRef: ref })
  ensure(Object.values(issues).includes('BLOCKED'), '缺少与裁决一致的阻塞项')
  const affected = Object.keys(issues).map((id): string => at(at(t.cases, id), 'ac'))
  t.stage = 'done'
  t.owner = '研发总负责人'
  t.reportedFailures = [...new Set(affected)].sort()
  t.next = '报告已交付，产品未全通过'
  t.testRef = ref
  t.reportGaps = issues
  delete t.previous
  return null
}

export function reconcile(db: Connection, t: CaseTask, x: Reconciliation, ts: string): null {
  const rec = schedule.native(db, at(t, 'item'))
  const pending = [
    t.approval,
    t.handoffs,
    t.checkStop,
    t.repair,
    t.nextBatch,
    t.changeDraft,
    t.workspaceWait,
    t.verification,
  ]
  ensure(
    at(t, 'stage') === 'blocked' &&
      t.previous === 'test' &&
      t.coordinatorChat &&
      !nonempty(at(t, 'jobs')) &&
      !nonempty(waits(t)) &&
      !pending.some(nonempty) &&
      rec.status === 'done' &&
      rec.chat === t.coordinatorChat &&
      rec.title === at(t, 'title') &&
      x.reviewed === true &&
      x.candidate === at(t, 'candidate') &&
      x.reportOnly === true,
    '仅同步已确认报告交付且原生卡已经关闭的独立核查，不改产品裁决',
  )
  blocked_report(t)
  t.mode = 'report'
  t.scopeReason = val(x, 'note')
  t.synced = at(t, 'rev') + 1
  t.nativeVersion = at(rec, 'nativeVersion')
  evolution.record(
    db,
    t,
    {
      version: at(t, 'version'),
      result: 'BLOCKED',
      candidate: at(t, 'candidate'),
      evidence: at(t, 'evidence'),
    },
    ts,
  )
  return null
}
