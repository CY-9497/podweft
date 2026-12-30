import * as R from './runtime'
import { effective } from '../engine/authority'
import * as restart from './restart'
import * as retry from './followup'
import * as casebook from './casebook'
import * as delivery from './delivery'
import * as evolution from './evolution'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as schedule from './schedule'
import { QA, REVIEWER, ENGINEERS } from './roles'
import { now, dump } from './task-helpers'
import { HOLD, CLOSED } from '../engine/queue-policy'
import { rows, reference } from './queries'
import { ensure } from './collections'
import { workflowNext } from '../engine/workflow'
// Run only after the owning chat has reconciled a closed native card.
export function close_tree(db: R.Connection, t: import('./commands').LedgerTask) {
  const n = t.item,
    native = schedule.native(db, n)
  ensure(
    R.nonempty(delivery.pending_tree(t)) &&
      R.equal(R.get(t, 'synced'), R.at(t, 'rev')) &&
      R.equal(R.get(native, 'status'), R.at(t, 'stage')) &&
      R.equal(R.get(native, 'chat'), R.get(t, 'coordinatorChat')) &&
      R.equal(R.get(native, 'title'), R.at(t, 'title')) &&
      R.equal(R.get(t, 'nativeVersion'), R.get(native, 'nativeVersion')),
    '需核对原生结单记录，暂不回收',
  )
  delivery.handle(db, t, { op: 'cleanup', confirmed: true }, rows(db))
  const evt = {
    op: 'auto-cleanup',
    item: n,
    version: R.at(t, 'version'),
    rev: R.at(t, 'rev'),
    event: R.uuid4().hex,
  }
  db.execute('UPDATE tickets SET data=? WHERE id=?', [dump(t), n])
  db.execute('INSERT INTO events VALUES(?,?,?,?)', [R.at(evt, 'event'), n, now(), dump(evt)])
  return true
}

export function dispatch_context(db: R.Connection, ref: string) {
  const project = (source: object, keys: string[]): Record<string, unknown> =>
    Object.fromEntries(keys.filter((k) => Object.hasOwn(source, k)).map((k) => [k, Reflect.get(source, k)]))
  const [t, id] = reference(
    db,
    ref,
    '未找到唯一有效派工。若刚收件，负责人可能尚未 attach。先读已授权材料，再按原消息 ID 核实一次。仍无效回报负责人，不猜引用或重发。',
  )
  const j = t.jobs[id]
  ensure(
    R.nonempty(schedule.allowed(db, t)) && !CLOSED.has(t.stage) && !HOLD.has(t.stage),
    '任务暂停或已结束',
  )
  if (R.nonempty(R.get(t, 'projectId'))) {
    delivery.verify(db, t)
  }
  const out: Record<string, unknown> & { workspace?: object; skillVersion?: object } = project(t, [
    'item',
    'version',
    'run',
    'projectId',
    'project',
    'workspace',
    'environment',
    'dataScope',
    'candidate',
    'skillVersion',
    'verification',
    'criteria',
  ])
  if (t.projectId) {
    const { runtime } = projects.bound(db, t)
    const info = project(runtime, [
      'entry',
      'services',
      'nginx',
      'localAI',
      'fallback',
      'mode',
      'upstream',
      'note',
    ])
    if (R.nonempty(runtime.systems)) info.systems = Object.keys(runtime.systems!)
    const upstream = projects.config(db, 'environments').upstreams?.[R.at(t, 'environment')]
    if (R.nonempty(upstream)) info.upstream = upstream
    out.runtime = info
  }
  out.role = j.role
  out.authority = {
    ...effective(t.authority, j.role),
    escalateTo: '原需求负责人',
    command: 'rd.cjs resolve-decision <ref>',
  }
  out.resources = R.at(j, 'resources')
  if (R.nonempty(j.testData)) out.testData = j.testData
  if (j.chat) out.chat = j.chat
  policy.compact(t, j, out)
  if (ENGINEERS.has(j.role) && ['build', 'fix'].includes(t.stage) && !j.jointCheck && !j.parentRef)
    out.transferCommand =
      '将脱敏 JSON 交给 node $rd handoff <本次原消息ID>。按需填写 root 工作目录、baseline 基线、candidate 候选、setup 安装参数及生成步骤、command 验证命令、entry 操作入口、changed 变更定位、limits 限制、cache 可复用工具、evidence 证据位置。每项为短字符串，勿传凭据。已登记后仍须回复原消息。'
  if (
    t.transfer &&
    ['test', 'fix', 'diagnose'].includes(t.stage) &&
    [QA, '前端工程师', '后端工程师', '架构师'].includes(j.role)
  ) {
    const current = Object.entries(t.transfer).filter(
      ([, v]) => v.version === t.version && v.scope.some((k) => (j.scope ?? t.criteria).includes(k)),
    )
    if (current.length) out.handoff = Object.fromEntries(current.map(([role, v]) => [role, v.details]))
  }
  if (
    !t.projectId &&
    t.mode === 'report' &&
    t.stage === 'test' &&
    j.role === QA &&
    t.cases &&
    Object.keys(t.cases).length &&
    !casebook.required(t) &&
    t.build?.validation !== 'runtime'
  ) {
    out.goal =
      '隔离复验同版结果。优先复用 handoff 中的工作目录、命令和依赖缓存。自行验证边界，UI 题必须真实交互。直接按原消息回复 results，勿执行 observe 或 test-results。'
  }
  if (t.workflow && j.flowStage === t.workflow.current && j.flowRevision === t.workflow.revision) {
    const task = workflowNext(t.workflow)?.tasks.find((n) => n.role === j.role)
    if (task) out.workflowTask = { label: task.label, work: task.work }
  }
  if (j.role === REVIEWER && t.codeReview) {
    const { base, head, candidate, recheck, reason } = t.codeReview
    out.codeReview = {
      base,
      head,
      candidate,
      recheck,
      reason,
      readOnly: true,
      command: 'rd.cjs code-review <原消息ID>',
    }
    return out
  }
  if (t.stage === 'fix' && t.codeReview?.findings?.length) out.reviewFindings = t.codeReview.findings
  if (j.restartFor) out.localRestart = restart.pinned(t, j)
  if (R.at(t, 'stage') === 'test' && R.equal(R.at(j, 'role'), QA) && R.nonempty(casebook.required(t))) {
    if (R.nonempty(R.get(t, 'caseSource'))) {
      out['caseSource'] = R.at(t, 'caseSource')
    }
    if (R.get(t, 'mode') === 'report') {
      out['resultCommand'] =
        'observe after 和退出清理后，按 ref 用 rd.cjs test-results 提交 results、账号状态和可选 fixture。命令按原消息通知负责人，见 continuation。已发送或结果未知均勿重复回复，勿自行结单。'
    }
    const pending = j.fullRetest ? undefined : retry.followup(t)
    if (pending) out.followup = pending
    if (j.restartCase && pending?.baseline?.pid) {
      const pinned = t.smoke?.observed?.components?.find(
        (c: import('./followup').RuntimeObservation) =>
          c.pid === pending.baseline?.pid && c.stamp === t.caseReport?.observed?.stamp,
      )
      if (pinned?.artifact) out.restartArtifact = pinned.artifact
    }
    if (j.accountCount === 2) out.accountCount = 2
    if (j.restartCase) out.restartCase = j.restartCase
    out.casePlan = R.nonempty(t.casePlan)
      ? t.casePlan
      : {
          required: true,
          command: 'node $rd test-plan <原消息ID>，先于 observe before。' + casebook.stepHelp,
        }
  }
  if (
    R.nonempty(R.get(j, 'jointCheck')) ||
    (R.at(t, 'stage') === 'test' &&
      (R.get(R.get(t, 'build', {}), 'validation') === 'runtime' ||
        (!!t.projectId && t.build?.validation !== 'source')) &&
      R.equal(R.at(j, 'role'), QA))
  ) {
    out['observe'] =
      '实际操作前后各用 rd.cjs observe <原消息ID>，标准输入 JSON {point:before或after,runtime:{pid:实测服务进程号,deployment:实测版本依据}}。运行工作区 runtime 对象还需实际对象 runtimeDigest，与候选核对。'
    if (!R.nonempty(R.get(j, 'jointCheck')) && R.nonempty(R.get(R.get(t, 'build', {}), 'runtimeDigest'))) {
      out['runtimeDigest'] = R.at(R.at(t, 'build'), 'runtimeDigest')
    }
  }
  const baseline = evolution.carry(db, t)
  if (R.nonempty(baseline) && !R.equal(R.at(j, 'role'), QA)) {
    out['priorDelivery'] = baseline
  }
  return out
}
