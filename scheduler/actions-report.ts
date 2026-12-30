import { waits } from './assignment'
import { homePath, load, readLedger } from './actions-ledger'
import type { ActionTask, Fields, Request } from './actions-types'
import * as casebook from './casebook'
import { ensure, nonempty, ValueError } from './collections'
import { QA } from './roles'
import { joint, safe } from './routing_policy'
import { dump } from './task-helpers'

type Step = (request: Request & { action: string; rev: number }) => { rev: number }
const allowed = new Set([
  'fromItem',
  'copyFrom',
  'candidate',
  'runtimeDigest',
  'reviewed',
  'accountPool',
  'note',
  'dataMode',
  'job',
])

// Compose existing transitions once, only for a new, linked, runtime-only report.
export function retestReport(t: ActionTask, x: Fields, run: Step) {
  const { fromItem, copyFrom, candidate, runtimeDigest, job, dataMode, accountPool } = x
  if (
    !fromItem ||
    t.stage !== 'queued' ||
    t.mode !== 'report' ||
    t.strategy?.workType !== 'verify' ||
    nonempty(t.jobs) ||
    t.smallBatch ||
    t.review?.steps?.length ||
    t.relatedItem !== fromItem ||
    x.reviewed !== true
  )
    throw new ValueError('仅新受理的关联专项报告适用，请核实授权和版本。中途恢复用 next 补缺失动作')
  ensure(
    Object.keys(x).every((k) => allowed.has(k)) &&
      (dataMode === 'create' || (dataMode === 'read' && !copyFrom)),
    '只读选 read，获准新建或复制时选 create，其他范围走常规派工',
  )
  ensure(/^[a-f0-9]{64}$/.test(runtimeDigest ?? ''), '先核实实际运行摘要')
  ensure(candidate && job, '填本轮唯一候选及 job')
  const note = safe(x.note, 1000),
    home = homePath(),
    prior = load(home, fromItem)
  ensure(
    prior.stage === 'done' && prior.environment === t.environment && prior.projectId === t.projectId,
    '请使用同项目同环境的已结单测试来源',
  )
  const select = Object.fromEntries(t.criteria.map((k) => [k, k]))
  readLedger(home, (db) => casebook.selected(db, t, { ...x, select }))
  function step(action: string, payload: Fields) {
    const result = run({ action, rev: t.rev, ...payload })
    t = load(home, t.item)
    ensure(t.rev === result.rev, '状态有变，请核对 next')
    return result
  }
  step('plan', { note })
  step('workspace', { mode: 'runtime' })
  step('build', { fromItem, select, note, ...(copyFrom ? { copyFrom } : {}) })
  step('verify', { candidate, validation: 'runtime', runtimeDigest, note })
  return step('dispatch', {
    role: QA,
    job,
    note,
    dataMode,
    environmentMode: 'exclusive',
    ...(accountPool ? { accountPool } : {}),
  })
}

// Continue from the last durably recorded step. Never retry a native send.
export function closeReport(t: ActionTask, x: Fields, run: Step) {
  ensure(
    t.mode === 'report' &&
      casebook.valid(t) &&
      t.strategy?.workType === 'verify' &&
      !t.verification &&
      !t.smallBatch &&
      !nonempty(joint(t)) &&
      ['test', 'done'].includes(t.stage) &&
      !nonempty(t.checkStop) &&
      !t.approval &&
      !nonempty(t.handoffs) &&
      !nonempty(waits(t)),
    '仅独立专项报告使用 report，研发任务按原流程核验',
  )
  const { ref } = x
  ensure(
    x.reviewed === true && x.candidate === t.candidate && x.confirmed === true && ref,
    '请核实原测评人已结束、原消息、候选和证据',
  )
  const note = safe(x.note, 320)
  const jobs = Object.entries(t.jobs)
  let rows
  if (jobs.length) {
    ensure(jobs.length === 1, '其他任务尚未结束')
    const [, job] = jobs[0]
    ensure(
      job.ref === ref && job.role === QA && nonempty(job.receipt),
      '等原测试岗用 test-results 登记完整实测回执',
    )
    rows = job.receipt?.results
  } else {
    ensure(t.caseReport?.ref === ref && t.testRef === ref, '回执与交付版本不一致')
    rows = t.caseReport?.results
  }
  if (!rows) throw new ValueError('缺少字段 results')
  const d = casebook.disposition(t, rows)
  const { result, counts, issues } = d
  ensure(
    x.result === result && result !== 'UNTESTED',
    '核验本次真实结果，存在未测项时改走 review 并补验。' + dump(d),
  )
  ensure(!counts.UNTESTED, '存在未测项，请 review 后补验')
  ensure(!t.assessment || t.assessment.result === result, '上轮裁决不一致')
  const summaryText = [
    result,
    Object.entries(counts)
      .map(([key, count]) => key + ' ' + count)
      .join(', '),
    note,
  ].join(' · ')
  function step(action: string, fields: Fields) {
    const out = run({ action, ...fields, rev: t.rev })
    t = load(homePath(), t.item)
    ensure(out.rev === t.rev, '进度变化，先核对 next')
  }
  if (jobs.length) step('review', { job: jobs[0][0], ref, confirmed: true, completed: true, note })
  const reportFile = t.caseReport?.file
  if (t.stage === 'test') {
    const extra: Fields = {}
    if (result === 'FAIL') {
      const cases = t.cases ?? {}
      const failed = Object.keys(issues)
        .filter((k) => issues[k] === 'FAIL')
        .map((k) => cases[k].ac)
      extra.failed = [...new Set(failed)].sort()
    }
    step('decide', { candidate: t.candidate, result, reviewed: true, note, evidence: summaryText, ...extra })
  }
  if (t.stage === 'plan' || t.phaseQueue?.length)
    return {
      item: t.item,
      stage: t.stage,
      rev: t.rev,
      reportFile,
      next: t.stage === 'plan' ? '继续当前阶段' : '保留未通过记录，核对队首续办',
      ...d,
    }
  if (t.stage === 'done' && t.synced !== t.rev) step('finish', { note: summaryText })
  if (!t.caseReport) throw new ValueError('缺少字段 caseReport')
  return {
    item: t.item,
    stage: t.stage,
    rev: t.rev,
    reportFile: t.caseReport.file,
    next: t.synced === t.rev ? '已结单，按原消息回复入口一次' : '核实 next',
    ...d,
  }
}
