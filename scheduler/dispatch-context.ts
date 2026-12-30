import * as R from './runtime'
import { effective } from '../engine/authority'
import * as restart from './restart'
import * as retry from './followup'
import * as casebook from './casebook'
import * as delivery from './delivery'
import * as evolution from './evolution'
import * as policy from './routing_policy'
import { isolatedReport } from './handoff'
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
  const testMode =
    t.testMode ??
    (isolatedReport(t) && Object.values(t.cases ?? {}).some((c) => c.via === 'source')
      ? 'reproduction'
      : 'business')
  if (j.role === QA && t.stage === 'test') {
    out.testMode = testMode
    out.testFocus = {
      business:
        '以用户操作及真实数据为准，优先主路径、关键分支与相邻回归。安装编译、源码调查和类型检查交原开发岗。',
      reproduction:
        '用独立输入复现基线，再对同一候选验证差异。复用已核实的命令和兼容缓存，避免重复安装或全仓检查。',
      technical: '只验证授权的专项指标、边界及回归。明确环境、输入、测量方法与未测范围。',
    }[testMode]
    if (t.blind) {
      out.blind = true
      delete out.usage
      delete out.navigation
    }
  }
  if (
    t.setupHint &&
    t.setupHint.version < t.version &&
    t.setupHint.key === t.sessionScope &&
    ((ENGINEERS.has(j.role) && t.stage === 'build') ||
      (j.role === QA && !t.blind && !Object.values(t.transfer ?? {}).some((v) => v.details.cache)))
  ) {
    out.cacheHint = {
      cache: t.setupHint.cache,
      check:
        '同事项同范围的工具缓存线索。先核对锁文件、工具版本和可用性。写目录、账号、数据与浏览器配置独立。',
    }
  }
  if (!t.projectId && !t.workspace && t.mode === 'report' && t.build?.validation !== 'runtime') {
    out.isolated = true
    out.local =
      '本轮仅限指定隔离目录，不执行 rd.cjs observe、commit 或 workspace。按本次授权在本地保留差异、验证命令与证据。'
  }
  if (ENGINEERS.has(j.role) && ['build', 'fix'].includes(t.stage) && !j.jointCheck && !j.parentRef)
    out.transferCommand =
      'node $rd handoff <本次原消息ID> --file <UTF-8 JSON 文件>。按需填 root、baseline、candidate、setup、command、entry、changed、limits、cache、evidence。每项短字符串，不传凭据。登记后仍须回复原消息。'
  if (
    t.transfer &&
    ['test', 'fix', 'diagnose'].includes(t.stage) &&
    [QA, '前端工程师', '后端工程师', '架构师'].includes(j.role)
  ) {
    const current = Object.entries(t.transfer).filter(
      ([, v]) => v.version === t.version && v.scope.some((k) => (j.scope ?? t.criteria).includes(k)),
    )
    if (current.length)
      out.handoff = Object.fromEntries(
        current.map(([role, v]) => {
          if (j.role !== QA) return [role, v.details]
          const visible = t.blind
            ? ['root', 'candidate', 'baseline']
            : [
                'root',
                'candidate',
                'baseline',
                'cache',
                'entry',
                'setup',
                'command',
                'limits',
                ...(testMode === 'business' ? [] : ['changed']),
              ]
          return [role, project(v.details, visible)]
        }),
      )
  }
  if (j.role === QA && isolatedReport(t)) {
    out.goal =
      (t.blind ? '按需求独立准备输入，不读取开发结论。' : '核对同版候选和兼容环境，复用已有入口与工具。') +
      '独立验证主路径和边界。UI 须真实交互。'
    out.resultCommand =
      '按 context.cases 的每个编号独立记录 results，运行 node $rd test-results <本次原消息ID> --file <UTF-8 JSON 文件>。自动关联通知，成功或投递未知均不另发消息。'
    out.cleanup =
      '有临时副本才传 temporary。仅回收本岗本轮创建、已确认可丢弃的临时副本，记录 removed。须留证或仍被使用填 retained。归属不明或清理受阻填 pending 并说明原因。不得删除原目录、已有副本或共享缓存。'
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
    if (!t.blind && R.nonempty(R.get(t, 'caseSource'))) {
      out['caseSource'] = R.at(t, 'caseSource')
    }
    if (R.get(t, 'mode') === 'report') {
      out['resultCommand'] =
        'observe after 和退出清理后，按 ref 用 rd.cjs test-results <ref> --file <UTF-8 JSON 文件> 提交 results、账号状态和可选 fixture。命令按原消息通知负责人，见 continuation。已发送或结果未知均勿重复回复，勿自行结单。'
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
      '实际操作前后各用 rd.cjs observe <原消息ID>，用 --file 或标准输入提交 JSON {point:before或after,runtime:{pid:实测服务进程号,deployment:实测版本依据}}。运行工作区 runtime 对象还需实际对象 runtimeDigest，与候选核对。'
    if (!R.nonempty(R.get(j, 'jointCheck')) && R.nonempty(R.get(R.get(t, 'build', {}), 'runtimeDigest'))) {
      out['runtimeDigest'] = R.at(R.at(t, 'build'), 'runtimeDigest')
    }
  }
  if (j.role !== QA) {
    const baseline = evolution.carry(db, t)
    if (R.nonempty(baseline)) out.priorDelivery = baseline
  }
  return out
}
