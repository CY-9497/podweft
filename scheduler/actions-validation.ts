import { checkBusinessResult } from './workflow-failure'
import { itemStatus } from '../host/item-status'
import { nativeNumber, nativeOwner, type Address } from '../engine/native-address'
import { LEAD } from '../engine/labels'
import { isDeepStrictEqual } from 'node:util'
import { requireCoverage } from './case_changes'
import { load, readLedger } from './actions-ledger'
import { summary } from './actions-status'
import type { ActionTask, Fields } from './actions-types'
import { waits } from './assignment'
import { selected } from './casebook'
import { ensure, nonempty, textProblem, ValueError } from './collections'
import * as coord from './coord'
import type { Card, Executable } from './coord-host'
import * as maintenance from './git_maintenance'
import { gaps, usage_text, expandCases } from './handoff'
import { safe } from './routing_policy'
import type { FilePath } from './runtime'
import { dump } from './task-helpers'

export function build(home: FilePath, t: ActionTask, x: Fields) {
  // This is a planning label only. Evidence and the low-level event still
  // require explicit input from their respective owners.
  if (!Object.hasOwn(x, 'note')) {
    const label = t.currentPhase || t.criteria.join('、')
    x.note = '按本轮验收范围实施 · ' + (textProblem(label, 100) ? t.criteria.length + ' 项' : label)
  }
  if (Object.hasOwn(x, 'cases')) x.cases = expandCases(x.cases)
  ensure(t.stage !== 'build', '已进入 build，直接派工，不重复 build。')
  if (!t.projectId && (x.integration || x.verification === 'self'))
    throw new ValueError(
      '非项目单无写工作区。去掉 integration、verification=self，以 cases.via=source 登记源码验收；页面或接口仍需实际验证。',
    )
  if (Object.hasOwn(x, 'fromItem')) {
    if (!Object.hasOwn(x, 'select')) x.select = Object.fromEntries(t.criteria.map((k) => [k, k]))
    if (Array.isArray(x.select)) x.select = Object.fromEntries(x.select.map((k) => [k, k]))
    const prior = readLedger(home, (db) => selected(db, t, x))
    ensure(!Object.keys(prior.cases).some((k) => Object.hasOwn(x.cases ?? {}, k)), '新用例须用不同编号')
    x.cases = { ...prior.cases, ...x.cases }
  }
  if (maintenance.active(t))
    throw new ValueError('维护不走 build 或验收，绑定 workspace 后直接 dispatch 给一名开发工程师')
  if (
    t.projectId &&
    (x.verification === undefined || x.verification === 'independent') &&
    x.integration !== 'source'
  )
    requireCoverage({ ...t, cases: { ...t.cases, ...x.cases } })
}

export function review(t: ActionTask, x: Fields) {
  const job = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : undefined
  checkBusinessResult(t.workflow, job, x)
  if (job?.receipt && t.stage === 'test')
    ensure(x.completed === true, '已登记回执，请按完成交付接收，验收结论另行裁决')
  if (job?.receipt && x.completed) {
    for (const [key, value] of Object.entries(job.receipt)) {
      if (!Object.hasOwn(x, key))
        Object.defineProperty(x, key, { value, writable: true, configurable: true, enumerable: true })
      ensure(isDeepStrictEqual(x[key], value), '原岗已登记回执，禁止重新转录或覆盖')
    }
  }
  if (Object.hasOwn(x, 'usage')) usage_text(x.usage)
  if (job?.account && !Object.hasOwn(x, 'accountStatus'))
    throw new ValueError(
      '请按原岗位回执填 accountStatus：确认注销 logged-out，未登录 unused，未知 unknown，账号在线且未执行 online。不要猜测或打印账号。',
    )
  ensure(
    job?.ref && job.ref === x.ref && x.confirmed === true && typeof x.completed === 'boolean',
    '按原 job、ref 核实结束，传 confirmed=true 和 completed 布尔值',
  )
}

function observations(t: ActionTask) {
  const records: Record<string, Record<string, string>> = Object.create(null)
  const report = t.caseReport
  if (!report) throw new ValueError('缺少字段 caseReport')
  for (const [key, c] of Object.entries(t.cases ?? {})) {
    const row = report.results[key]
    const parts = (records[c.ac] ??= {})
    for (const channel of row.via.split('+')) {
      const dim = channel === 'ui' ? 'flow' : channel === 'api' || channel === 'data' ? 'logic' : 'result'
      const text = [parts[dim] ?? '', key, row.actual, row.evidence].join(' ').trim()
      parts[dim] = [...text].length > 500 ? '详见本次逐项实测回执 ' + report.ref : text
    }
  }
  return records
}

export function decide(t: ActionTask, x: Fields) {
  ensure(x.candidate && x.candidate === t.candidate, '按本轮实际 candidate 裁决')
  ensure(x.reviewed === true, '核实实际证据后传 reviewed=true')
  x.evidence = summary(t, x.evidence ?? null)
  if (!Object.hasOwn(x, 'independent')) x.independent = !t.verification
  if (x.result !== 'PASS') return
  const missing = gaps(t)
  ensure(!nonempty(missing), '缺少用例证据 ' + dump(missing))
  if (!nonempty(t.cases)) return
  const coverage = new Set(Object.values(t.cases ?? {}).map((c) => c.ac))
  ensure(isDeepStrictEqual(coverage, new Set(t.criteria)), '仍有验收项未定义用例，核对本轮范围')
  if (!nonempty(x.observations)) x.observations = observations(t)
  if (!Object.hasOwn(x, 'passed')) x.passed = t.criteria
}

function show(exe: Executable, ticket: Address): Card {
  const item = nativeNumber(ticket)
  const card: Card | undefined = coord.cli(exe, 'bot', 'item', 'show', item).item
  if (!card) throw new ValueError('缺少字段 item')
  ensure(
    card.number === item && (!nativeOwner(ticket) || nativeOwner(ticket) === card.owner?.botId),
    '原生事项入口不符',
  )
  return card
}

export function finish(home: FilePath, exe: Executable, t: ActionTask, x: Fields) {
  // Never publish a historical incomplete PASS. A report may be closed with
  // an explicit negative outcome, which does not represent acceptance.
  if (t.workflow && !(t.mode === 'report' && (nonempty(t.reportedFailures) || nonempty(t.reportGaps))))
    ensure(t.workflow.current === t.workflow.stages.length, '流程未完成，不能按验收通过结单')
  ensure(
    t.stage === 'done' &&
      !t.phaseQueue?.length &&
      !t.externalClosure &&
      !nonempty(t.jobs) &&
      !nonempty(waits(t)) &&
      !nonempty(t.checkStop) &&
      !nonempty(t.handoffs) &&
      !nonempty(t.approval),
    '尚未完成裁决或仍有在途资源',
  )
  ensure(Object.keys(x).length === 1 && Object.hasOwn(x, 'note'), '只传已核实的结单摘要 note')
  const note = safe(summary(t, x.note ?? null), 500)
  const [me] = coord.identity(exe, t.teamScope?.bots[LEAD])
  ensure(me.id === t.coordinatorChat && !me.home, '仅原协调聊天可结单')
  let card = show(exe, t)
  ensure(card.number === nativeNumber(t) && card.chat?.id === me.id && card.title === t.title, '原卡已变更')
  if (card.status !== 'done') {
    ensure(
      itemStatus(card.status) === 'in-progress' && load(home, t.item).rev === t.rev,
      '先核对原卡状态及版本',
    )
    coord.cli(
      exe,
      'bot',
      'item',
      'set',
      nativeNumber(t),
      '--expected-version',
      card.version,
      '--status',
      'done',
      '--comment',
      note,
    )
    card = show(exe, t)
    ensure(card.status === 'done', '核对原生卡状态，勿重复写评论')
  }
  return { nativeVersion: card.version }
}

export function plan(exe: Executable, t: ActionTask, x: Fields) {
  let card = show(exe, t)
  ensure(card.chat?.id === t.coordinatorChat && card.title === t.title, '已计划，核实原卡身份')
  if (card.status === 'planned' && !t.startedNative) {
    coord.cli(
      exe,
      'bot',
      'item',
      'set',
      nativeNumber(t),
      '--expected-version',
      card.version,
      '--status',
      'in-progress',
      '--comment',
      x.note,
    )
    card = show(exe, t)
  }
  if (itemStatus(card.status) === 'in-progress') return { nativeVersion: card.version }
}
