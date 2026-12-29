import * as R from './runtime'
import * as restart from './restart'
import * as retry from './followup'
import * as casebook from './casebook'
import * as delivery from './delivery'
import * as evolution from './evolution'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as schedule from './schedule'
import { QA } from './roles'
import { now, dump } from './task-helpers'
import { HOLD, CLOSED } from '../engine/queue-policy'
import { rows, reference } from './queries'
import { ensure } from './collections'
import { workflowNext } from '../engine/workflow'
// Run only after the owning chat has reconciled a closed native card.
export function close_tree(db: any, t: any): any {
  let evt: any, n: any, native: any

  n = R.at(t, 'item')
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
  evt = {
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
  let baseline, out, runtime, upstream
  const [t, id] = reference(
    db,
    ref,
    '未找到唯一有效派工。若刚收件，负责人可能尚未 attach。先读已授权材料，再按原消息 ID 核实一次。仍无效回报负责人，不猜引用或重发。',
  )
  const j = t.jobs[id]
  ensure(
    R.nonempty(schedule.allowed(db, t)) && !R.has(R.union(CLOSED, HOLD), R.at(t, 'stage')),
    '任务暂停或已结束',
  )
  if (R.nonempty(R.get(t, 'projectId'))) {
    delivery.verify(db, t)
  }
  out = R.record(
    (function* (): Generator<any> {
      for (const k of [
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
      ]) {
        if (!R.has(t, k)) continue
        yield [k, R.at(t, k)]
      }
    })(),
  )
  if (R.nonempty(R.get(t, 'projectId'))) {
    runtime = R.at(projects.bound(db, t), 'runtime')
    out['runtime'] = R.record(
      (function* (): Generator<any> {
        for (const k of ['entry', 'services', 'nginx', 'localAI', 'fallback', 'mode', 'upstream', 'note']) {
          if (!R.has(runtime, k)) continue
          yield [k, R.at(runtime, k)]
        }
      })(),
    )
    if (R.nonempty(R.get(runtime, 'systems'))) {
      R.at(out, 'runtime')['systems'] = R.list(R.at(runtime, 'systems'))
    }
    upstream = R.get(R.get(projects.config(db, 'environments'), 'upstreams', {}), R.at(t, 'environment'))
    if (R.nonempty(upstream)) {
      R.at(out, 'runtime')['upstream'] = upstream
    }
  }
  R.update(out, { role: R.at(j, 'role'), resources: R.at(j, 'resources') })
  if (R.nonempty(R.get(j, 'testData'))) {
    out['testData'] = R.at(j, 'testData')
  }
  if (R.nonempty(R.get(j, 'chat'))) {
    out['chat'] = R.at(j, 'chat')
  }
  policy.compact(t, j, out)
  if (t.workflow && j.flowStage === t.workflow.current && j.flowRevision === t.workflow.revision) {
    const task = workflowNext(t.workflow)?.tasks.find((n) => n.role === j.role)
    if (task) out.workflowTask = { label: task.label, work: task.work }
  }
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
        (c: any) => c.pid === pending.baseline?.pid && c.stamp === t.caseReport?.observed?.stamp,
      )
      if (pinned?.artifact) out.restartArtifact = pinned.artifact
    }
    if (j.accountCount === 2) out.accountCount = 2
    if (j.restartCase) out.restartCase = j.restartCase
    out['casePlan'] = R.first(
      () => R.get(t, 'casePlan'),
      () => ({
        required: true,
        command: 'node $rd test-plan <原消息ID>，先于 observe before。' + casebook.stepHelp,
      }),
    )
  }
  if (
    R.nonempty(R.get(j, 'jointCheck')) ||
    (R.at(t, 'stage') === 'test' &&
      R.get(R.get(t, 'build', {}), 'validation') !== 'source' &&
      R.equal(R.at(j, 'role'), QA))
  ) {
    out['observe'] =
      '实际操作前后各用 rd.cjs observe <原消息ID>，标准输入 JSON {point:before或after,runtime:{pid:实测服务进程号,deployment:实测版本依据}}。运行工作区 runtime 对象还需实际对象 runtimeDigest，与候选核对。'
    if (!R.nonempty(R.get(j, 'jointCheck')) && R.nonempty(R.get(R.get(t, 'build', {}), 'runtimeDigest'))) {
      out['runtimeDigest'] = R.at(R.at(t, 'build'), 'runtimeDigest')
    }
  }
  baseline = evolution.carry(db, t)
  if (R.nonempty(baseline) && !R.equal(R.at(j, 'role'), QA)) {
    out['priorDelivery'] = baseline
  }
  return out
}
