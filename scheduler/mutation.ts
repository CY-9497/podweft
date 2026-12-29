import * as R from './runtime'
import * as approval from './approval'
import * as case_changes from './case_changes'
import * as casebook from './casebook'
import * as delivery from './delivery'
import * as efficiency from './efficiency'
import * as environments from './environments'
import * as evolution from './evolution'
import * as maintenance from './git_maintenance'
import * as ops_guard from './ops_guard'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as recovery from './recovery'
import * as schedule from './schedule'
import * as task_graph from './task_graph'
import * as work_receipt from './handoff'
import { ENGINEERS, QA } from './roles'
import { val, register_route } from './fields'
import { now, dump } from './task-helpers'
import { advance_batch } from './batches'
import { next_step } from './next-step'
import { CLOSED } from '../engine/queue-policy'
import { rows } from './queries'
import { apply } from './transition'
import { available } from './schedule'
import { fresh, card } from './task-card'
import { ensure } from './collections'
import { Store } from '../engine/store'
import { bindWorkflow, recordStep, pinStep, completePinned, workflowNext } from '../engine/workflow'
import { prepareNotice } from './notices'
import type { LedgerTask, LedgerEvent, Mutation, MutationResult } from './commands'
const privateFields = new Set([
  'username',
  'password',
  'passwd',
  'secret',
  'authorization',
  'cookie',
  'token',
  'apikey',
  'credential',
  'credentials',
  'storagestate',
])

export function mutate(
  db: R.Connection,
  x: LedgerEvent,
  actor: string | null = null,
  observed_ref: string | null = null,
): MutationResult {
  ensure(R.isKind(x, 'dict'), '只接受单个事件对象')
  ensure(!Object.keys(x).some((k) => privateFields.has(R.casefold(k))), '事件禁止携带登录资料')
  const token = val(x, 'event'),
    { op, item } = x
  ensure(val(x, 'op') === op, '操作名称包含首尾空白')
  ensure(Number.isSafeInteger(item) && item > 0, 'item 必须是本机正整数事项编号')
  const old = db.execute('SELECT data FROM events WHERE token=?', [token]).fetchone()
  if (old) {
    const previous = R.json.loads<LedgerEvent>(old[0])
    if (op === 'escalation' && previous.op === op) previous.rev = x.rev
    ensure(R.equal(previous, x), '事件号已被另一条操作使用')
    return { duplicate: true, item }
  }
  const data = rows(db),
    ts = now()
  let t = data.find((row) => row.item === item)
  const changes_queue = !['checkpoint', 'sync', 'attach', 'note', 'observe'].includes(op)
  const before = changes_queue ? available(db, data) : []
  let actual, current, j, job, observed, p, ready, rec, record, ref, resubmit, saved, signal, tracked, v, w
  if (op === 'new') {
    ensure(!R.nonempty(t), '已登记，禁止重复建单')
    const created: LedgerTask = fresh(x, ts)
    t = created
    policy.begin(t, x)
    bindWorkflow(new Store(db.db), t)
    if (
      R.nonempty(
        R.intersect(R.set(x), new Set<string>(['coordinatorChat', 'requestRef', 'parentChat', 'intakeId'])),
      )
    ) {
      register_route(t, x, data)
    }
    projects.assign(db, t, x, data)
    if (R.nonempty(maintenance.active(t))) {
      ensure(
        R.nonempty(R.get(t, 'projectId')) && R.nonempty(R.get(t, 'coordinatorChat')),
        '维护需绑定项目和负责人',
      )
    }
    evolution.link(db, t, x)
    if (R.nonempty(R.get(t, 'projectId')) || R.has(x, 'size')) {
      t['review'] = approval.policy(x)
    }
    if (R.nonempty(R.get(x, 'smallBatch'))) {
      ensure(
        R.at(x, 'smallBatch') === true &&
          R.nonempty(R.get(t, 'projectId')) &&
          R.nonempty(R.get(t, 'coordinatorChat')) &&
          R.at(t, 'mode') === 'delivery',
        '小项需绑定项目、负责人及交付范围',
      )
      t['smallBatch'] = true
    }
  } else {
    ensure(
      R.nonempty(t) &&
        R.equal(R.at(t, 'rev'), R.get(x, 'rev')) &&
        R.equal(R.at(t, 'version'), R.get(x, 'version')),
      '事项不存在或已变更，先重读 show，再判断回执归属',
    )
  }
  if (!t) throw new R.ValueError('事项不存在')
  if (R.has(ops_guard.OPS, op)) {
    ensure(
      R.nonempty(R.get(t, 'coordinatorChat')) && R.equal(actor, R.at(t, 'coordinatorChat')),
      '只有本单负责人能处理更新',
    )
  }
  if (R.has(x, 'deliverySummary')) {
    evolution.extra(x)
  }
  if (
    op === 'reserve' &&
    R.get(t, 'stage') === 'test' &&
    R.equal(R.get(x, 'role'), QA) &&
    R.nonempty(casebook.required(t))
  ) {
    case_changes.requireCoverage(t)
  }
  if (op === 'reserve') {
    ensure(!R.has(x, 'receipt'), '测试结果由原岗在实测后登记')
    ensure(
      !R.has(new Set<string>(['独立评审员', '技术裁决专家']), R.get(x, 'role')),
      '评审和裁决由本单负责人完成',
    )
  }
  if (op === 'commit') {
    j = R.get(R.at(t, 'jobs'), R.get(x, 'job'))
    ensure(
      R.nonempty(j) &&
        R.has(ENGINEERS, R.at(j, 'role')) &&
        R.nonempty(R.get(j, 'ref')) &&
        R.equal(R.at(j, 'ref'), R.get(x, 'ref')) &&
        R.nonempty(actor) &&
        R.equal(actor, R.get(j, 'chat')) &&
        !R.equal(actor, R.get(t, 'coordinatorChat')) &&
        !R.nonempty(R.get(j, 'parentRef')) &&
        R.equal(R.get(R.get(t, 'chats', {}), R.at(j, 'role')), actor),
      '仅限在途原开发岗按本次 ref 分批提交',
    )
  } else if (R.has(['test-plan', 'test-results'], op)) {
    ensure(
      R.nonempty(R.get(t, 'coordinatorChat')) && !R.equal(actor, R.at(t, 'coordinatorChat')),
      '请由原测试岗提交用例',
    )
  } else if (
    R.nonempty(R.get(t, 'coordinatorChat')) &&
    op !== 'checkpoint' &&
    !(op === 'observe' && R.nonempty(observed_ref) && R.equal(observed_ref, R.get(x, 'ref')))
  ) {
    ensure(R.equal(actor, R.at(t, 'coordinatorChat')), '非本事项负责人聊天，禁止跨单写入')
  }
  maintenance.guard(t, x)
  approval.guard(t, x)
  ops_guard.guard(t, x)
  if (op === 'answer') {
    ensure(
      !R.has(
        new Set<string>([
          R.get(t, 'requestRef'),
          ...(function* (): Generator<string> {
            for (const j of R.items(R.values(R.at(t, 'jobs')))) {
              yield R.get(j, 'ref')
            }
          })(),
        ]),
        R.get(x, 'replyRef'),
      ),
      '派工或受理消息不能用作审批回复',
    )
    ensure(
      !R.nonempty(
        db
          .execute(
            "SELECT 1 FROM config WHERE name LIKE 'follow:%' AND json_extract(data,'$.sentRef')=? LIMIT 1",
            [R.get(x, 'replyRef')],
          )
          .fetchone(),
      ),
      '续办派工仅说明任务范围，不能代替本人审批',
    )
    ensure(
      !R.nonempty(
        db
          .execute(
            "SELECT 1 FROM events WHERE json_extract(data,'$.op')='answer' AND json_extract(data,'$.replyRef')=? LIMIT 1",
            [val(x, 'replyRef', 240)],
          )
          .fetchone(),
      ),
      '同一审批答复不能跨单复用',
    )
    rec = schedule.native(db, item)
    ensure(
      !R.nonempty(rec) ||
        (!R.has(CLOSED, R.get(rec, 'status')) &&
          R.equal(R.get(rec, 'title'), R.at(t, 'title')) &&
          R.equal(R.get(rec, 'chat'), R.get(t, 'coordinatorChat'))),
      '原生卡已关闭或归属变化',
    )
  }
  if (R.nonempty(R.get(t, 'workspaceWait'))) {
    ensure(
      !R.has(['build', 'reserve', 'candidate', 'commit', 'integrate', 'adopt'], op),
      '主工作区排队中，收到就绪回执后先重试 workspace',
    )
  }
  if (
    R.has(
      new Set<string>([
        'graph',
        'ops-review',
        'ops-take',
        'review',
        'change',
        'repair-review',
        'append',
        'reserve',
        'candidate',
        'build',
        'workspace',
        'commit',
        'integrate',
        'observe',
        'adopt',
        'reconcile-branch',
        'ruling',
        'independent',
      ]),
      op,
    ) ||
    (op === 'verdict' && R.get(x, 'result') === 'PASS')
  ) {
    const rec = schedule.native(db, item)
    resubmit = R.chain(
      () => op === 'repair-review',
      () => R.get(rec, 'status') === 'needs-you',
      () => R.equal(R.get(rec, 'chat'), R.get(t, 'coordinatorChat')),
      () => R.equal(R.get(rec, 'title'), R.at(t, 'title')),
    )
    ensure(
      R.nonempty(resubmit) || R.nonempty(schedule.allowed(db, t)),
      '原生卡已暂停、变更、取消或改派，核实后再操作',
    )
  }
  if (R.get(R.get(t, 'verification', {}), 'kind') === 'design') {
    ensure(
      !R.has(['commit', 'integrate', 'adopt', 'observe', 'workspace', 'reconcile-branch'], op),
      '设计复核不运行、提交或切换工作区',
    )
    if (op === 'verdict' && R.get(x, 'result') === 'FAIL') {
      ensure(
        R.get(x, 'reviewed') === true && R.get(x, 'independent') === false && R.nonempty(val(x, 'cause')),
        '请负责人写明本次设计差异',
      )
    }
  }
  if (R.has(new Set<string>(['candidate', 'integrate', 'commit', 'build']), op)) {
    ensure(!R.nonempty(schedule.prerequisites(t, data)), '前置事项未完成或版本变化')
  }
  if (
    R.nonempty(R.get(t, 'projectId')) &&
    R.has(['reserve', 'candidate', 'build', 'commit', 'integrate'], op)
  ) {
    p = projects.bound(db, t)
    if (op !== 'build' || R.nonempty(R.get(t, 'smallBatch'))) {
      ensure(R.nonempty(R.get(t, 'workspace')), '请先执行 workspace 绑定本单工作区')
    }
    v = projects.guides(R.at(p, 'root'))
    ensure(
      R.equal(v, R.at(t, 'skillVersion')),
      '团队或项目指南已变化，无在途且核实后用 act guides，传 reviewed=true 和 note',
    )
  }
  if (op === 'cleanup') {
    record = schedule.native(db, item)
    if (R.nonempty(record)) {
      ensure(
        R.equal(R.get(record, 'chat'), R.get(t, 'coordinatorChat')) &&
          R.equal(R.get(record, 'title'), R.at(t, 'title')) &&
          R.has([R.at(t, 'stage'), 'in-progress', 'waiting', 'planned'], R.get(record, 'status')),
        '原生卡归属、标题或状态变化，保留待核实',
      )
    }
  }
  if (op === 'sync') {
    actual = db.execute('SELECT data,version FROM native WHERE id=?', [item]).fetchone()
    ensure(
      R.nonempty(actual) && R.equal(R.at(actual, 1), R.get(x, 'nativeVersion')),
      '请刷新原生事项并提交核实过的 nativeVersion',
    )
    record = R.json.loads(R.at(actual, 0))
    ensure(
      !R.nonempty(R.get(t, 'coordinatorChat')) || R.equal(R.at(t, 'coordinatorChat'), R.get(record, 'chat')),
      '原生卡所属会话不符',
    )
    t['nativeVersion'] = R.at(actual, 1)
    if (R.at(record, 'status') === 'in-progress') {
      t['startedNative'] = true
      R.pop(t, 'waitingGrant', null)
    }
    if (R.at(record, 'status') === 'planned') {
      R.pop(t, 'startedNative', null)
    }
    ensure(
      R.equal(R.at(record, 'status'), R.at(card(t), 'status')) &&
        R.equal(R.at(record, 'title'), R.at(t, 'title')),
      '本地与原生事项状态或标题不一致',
    )
  }
  if (op === 'attach') {
    ref = val(x, 'ref')
    ensure(
      !R.nonempty(
        db
          .execute(
            "SELECT 1 FROM events WHERE json_extract(data,'$.op')='attach' AND json_extract(data,'$.ref')=? LIMIT 1",
            [ref],
          )
          .fetchone(),
      ),
      '此消息已登记，核实历史回执，不得再次认领',
    )
  }
  signal = null
  tracked = R.has(['checked', 'release'], op)
    ? R.get(op === 'checked' ? R.get(t, 'checkStop', {}) : R.at(t, 'jobs'), R.get(x, 'job'))
    : null
  observed = null
  if (
    R.has(['release', 'checkpoint'], op) &&
    R.equal(projects.home(db).resolve(), R.joinPath(R.Path.home(), '.orca-rd').resolve())
  ) {
    observed = R.get(R.get(t, 'jobs', {}), R.get(x, 'job'))
    if (
      R.nonempty(observed) &&
      R.nonempty(R.get(observed, 'ref')) &&
      R.equal(R.at(observed, 'ref'), R.get(x, 'ref'))
    ) {
      signal = efficiency.observe(observed)
      if (op === 'checkpoint' && !R.nonempty(signal)) {
        signal = efficiency.progress_hint(observed)
      }
    }
  }
  if (op === 'test-results') {
    ensure(R.nonempty(schedule.allowed(db, t)), '原卡已暂停，先核实')
    casebook.submit_results(t, x, actor)
    prepareNotice(t, val(x, 'job'), 'results', val(x, 'ref'))
  } else if (op === 'test-plan') {
    casebook.submit(db, t, x, actor)
  } else if (op === 'reconcile-report') {
    casebook.reconcile(db, t, x, ts)
  } else if (op === 'reconcile-history') {
    maintenance.reconcile(db, t, x, data, ts)
  } else if (op === 'checkpoint') {
    recovery.progress(t, x, ts)
  } else if (op === 'guides') {
    ensure(
      !R.nonempty(R.at(t, 'jobs')) && R.nonempty(R.get(t, 'projectId')) && R.get(x, 'reviewed') === true,
      '先核实本次技能和项目约束变化',
    )
    t['skillVersion'] = projects.guides(R.at(projects.bound(db, t), 'root'))
    t['next'] = val(x, 'note')
  } else if (
    op === 'workspace' ||
    op === 'commit' ||
    op === 'integrate' ||
    op === 'observe' ||
    op === 'cleanup' ||
    op === 'adopt' ||
    op === 'reconcile-branch'
  ) {
    ensure(R.nonempty(R.get(t, 'projectId')) && R.nonempty(R.get(t, 'run')), '缺少项目绑定或 Run')
    delivery.handle(db, t, x, data)
    if (op === 'reconcile-branch') {
      R.pop(t, 'assessment', null)
      R.setdefault(t, 'jointReasons', []).push('分支冲突解决后回归')
    }
  } else {
    if (R.nonempty(R.get(t, 'projectId')) && op === 'verdict' && R.get(x, 'result') === 'PASS') {
      ensure(
        R.equal(R.get(R.get(t, 'build', {}), 'head'), R.at(R.at(t, 'workspace'), 'head')),
        '候选版本变化',
      )
      delivery.check_design(t, delivery.verify(db, t, true))
      if (R.at(R.at(t, 'build'), 'validation') === 'runtime') {
        ensure(
          R.equal(R.get(R.get(t, 'runtimeProof', {}), 'ref'), R.get(t, 'testRef')) &&
            R.nonempty(R.get(t, 'testRef')),
          '缺少当前实际版本验收证据',
        )
      }
    }
    if (
      R.has(['resume', 'reopen'], op) &&
      R.has(
        ['canceled', 'done', 'needs-you', 'paused', 'planned'],
        R.get(schedule.native(db, item), 'status'),
      )
    ) {
      ensure(R.nonempty(false), '请按用户决定先核对并恢复原生卡状态')
    }
    if (op === 'reopen' && R.nonempty(R.get(t, 'projectId'))) {
      w = R.first(
        () => R.get(t, 'temporary'),
        () => R.get(t, 'workspace', {}),
      )
      ensure(R.get(w, 'kind') !== 'temporary' || R.nonempty(R.get(w, 'removed')), '先核实上轮待回收的工作树')
    }
    if (op === 'revise' && R.nonempty(R.get(t, 'projectId'))) {
      R.setdefault(t, 'changes', []).push({
        version: R.at(t, 'version'),
        prior: R.at(t, 'criteria'),
        impact: val(x, 'impact', 500),
        candidate: R.at(t, 'candidate'),
        testRef: R.get(t, 'testRef'),
      })
    }
    apply(t, x, data, db)
    if ((op === 'release' || op === 'checked') && x.completed && tracked?.restartFor)
      prepareNotice(t, tracked.restartFor, 'restart', x.ref)
    if (op === 'release' && R.nonempty(R.get(x, 'completed')) && R.nonempty(maintenance.active(t))) {
      maintenance.complete(db, t, x, ts)
    }
    if (op === 'revise') {
      policy.reset(t, x)
    }
    if (R.nonempty(R.get(t, 'projectId'))) {
      if (op === 'candidate') {
        delivery.candidate(db, t, x)
        R.pop(t, 'casePlan', null)
        if (
          !R.nonempty(R.get(t, 'verification')) &&
          R.at(R.at(t, 'build'), 'validation') === 'runtime' &&
          (R.nonempty(R.get(t, 'cases')) || R.nonempty(R.get(t, 'intakeId')))
        ) {
          ensure(
            R.nonempty(R.get(t, 'cases')) &&
              R.equal(
                new Set<string>(
                  (function* (): Generator<string> {
                    for (const c of R.items(R.values(R.at(t, 'cases')))) {
                      yield R.at(c, 'ac')
                    }
                  })(),
                ),
                R.set(R.at(t, 'criteria')),
              ),
            '独立运行验收须逐项提供 cases',
          )
          R.at(t, 'build')['caseDesign'] = true
        }
      }
      if (
        op === 'verdict' &&
        R.get(x, 'result') === 'PASS' &&
        R.at(R.at(t, 'workspace'), 'kind') === 'temporary' &&
        !R.equal(R.at(R.at(t, 'workspace'), 'head'), R.at(R.at(t, 'workspace'), 'base'))
      ) {
        R.update(t, { stage: 'integrate', next: '进入个人分支集成队列，集成后独立回归' })
      }
      if (R.has(['verdict', 'cancel'], op) && R.has(CLOSED, R.at(t, 'stage'))) {
        evolution.record(db, t, x, ts)
      }
      if (op === 'verdict' && R.get(x, 'result') === 'PASS') {
        advance_batch(t)
      }
      if (op === 'reopen' && R.nonempty(R.get(t, 'projectId')) && R.has(x, 'environment')) {
        p = projects.registry(db, R.at(t, 'projectId'))
        R.update(p, {
          environment: R.at(x, 'environment'),
          runtime: environments.select(db, R.at(t, 'projectId'), R.at(x, 'environment')),
        })
        R.update(t, { environment: R.at(x, 'environment'), policyHash: projects.fingerprint(p) })
      }
      if (op === 'reopen' && R.nonempty(R.get(t, 'workspace'))) {
        R.pop(t, 'workspace', null)
        R.pop(t, 'temporary', null)
        R.pop(t, 'integrationOwner', null)
      }
    }
  }
  if (t.workflow) {
    if (op === 'reserve' && t.jobs[x.job.trim()]) pinStep(t.workflow, t.jobs[x.job.trim()])
    if (tracked && (op === 'release' || op === 'checked')) completePinned(t.workflow, x, tracked)
    if (op === 'plan' || op === 'verdict') recordStep(t.workflow, x)
  }
  task_graph.record(t, x, tracked)
  ensure(R.has(['P0', 'P1', 'P2', 'P3'], R.at(t, 'priority')), '优先级要求 P0 至 P3')
  if (op === 'candidate' && !R.nonempty(R.get(t, 'verification'))) {
    R.pop(t, 'caseReport', null)
  }
  if (!R.has(new Set<string>(['sync', 'checkpoint', 'observe']), op)) {
    t['rev'] = R.at(t, 'rev') + 1
    t['updated'] = ts
  }
  db.execute('INSERT OR REPLACE INTO tickets VALUES(?,?)', [item, dump(t)])
  db.execute('INSERT INTO events VALUES(?,?,?,?)', [token, item, ts, dump(x)])
  const result: Mutation = {
    item: item,
    version: R.at(t, 'version'),
    rev: R.at(t, 'rev'),
    board: card(t),
    pending: !R.equal(R.at(t, 'rev'), R.at(t, 'synced')),
  }
  if (
    (op === 'release' || op === 'checked') &&
    tracked?.restartFor &&
    t.jobs[tracked.restartFor]?.notice?.ref === x.ref
  )
    result.resumeJob = tracked.restartFor
  if (op === 'release' && R.nonempty(R.get(x, 'services'))) {
    result['services'] = work_receipt.services(t)
  }
  if (op === 'reserve') {
    job = R.get(R.at(t, 'jobs'), R.strip(R.at(x, 'job')))
    if (!R.nonempty(job)) {
      result['queued'] = true
    } else {
      result['brief'] = policy.brief(t, job)
      if (!R.equal(R.at(job, 'role'), QA)) {
        saved = evolution.carry(db, t)
        if (R.nonempty(saved)) {
          R.at(result, 'brief')['priorDelivery'] = saved
        }
      }
      if (R.nonempty(R.get(job, 'account'))) {
        result['account'] = R.at(job, 'account')
      }
      if (R.has(job, 'target')) {
        result['route'] = {
          kind: 'bot',
          to: 'bot:' + R.at(job, 'role'),
          chat: R.at(job, 'target'),
          type: 'question',
        }
      } else if (R.nonempty(R.get(job, 'parentRef'))) {
        result['route'] = { kind: 'worker', parentRef: R.at(job, 'parentRef') }
      }
    }
  }
  if (R.nonempty(signal) && op !== 'release') {
    result['executionSignal'] = signal
  }
  if (
    op === 'release' &&
    R.nonempty(observed) &&
    R.get(R.get(observed, 'shellHealth', {}), 'level') === 'lead'
  ) {
    result['reviewSignal'] = {
      ...R.at(observed, 'shellHealth'),
      role: R.at(observed, 'role'),
      advice: efficiency.advice(R.at(observed, 'shellHealth')),
    }
  }
  if (op === 'release' && R.nonempty(observed) && R.nonempty(R.get(observed, 'costHint'))) {
    R.setdefault(result, 'reviewSignal', R.at(observed, 'costHint'))
  }
  if (
    op === 'answer' &&
    R.nonempty(R.get(t, 'projectId')) &&
    !R.has(CLOSED, R.at(t, 'stage')) &&
    !R.nonempty(R.get(t, 'approval'))
  ) {
    current = projects.guides(R.at(projects.registry(db, R.at(t, 'projectId')), 'root'))
    if (!R.equal(current, R.get(t, 'skillVersion'))) {
      result['guideNotice'] = '指南已变化。先核对本次变更，再按 guides 记录，不重复发起已完成的审批。'
    }
  }
  if (R.has(['new', 'plan', 'bind', 'build'], op)) {
    result['strategy'] = R.get(t, 'strategy', {})
  }
  if (R.has(['plan', 'build'], op) && R.has(t, 'comparison')) {
    result['comparison'] = R.at(t, 'comparison')
  }
  if (
    R.has(['plan', 'build', 'candidate', 'append', 'integrate', 'verdict', 'change', 'answer'], op) &&
    R.nonempty(policy.joint(t))
  ) {
    result['joint'] = policy.joint(t)
  }
  if (R.nonempty(changes_queue)) {
    ready = available(db, rows(db))
    result['ready'] = R.list(
      R.unique(
        (function* (): Generator<string> {
          for (const a of R.items(ready)) {
            yield R.at(a, 'item')
          }
        })(),
      ),
    )
    result['wake'] = schedule.notifications(db, before, ready, item)
  }
  if (R.nonempty(R.get(t, 'workspace'))) {
    result['workspace'] = R.at(t, 'workspace')
  }
  if (R.get(t, 'stage') === 'integrate') {
    result['nextAction'] = 'integrate'
  }
  if (op === 'workspace' && R.nonempty(R.get(t, 'workspaceWait'))) {
    R.update(result, { queued: true, workspaceWait: R.at(t, 'workspaceWait') })
  }
  if (op === 'append') {
    result['placement'] = R.nonempty(R.get(t, 'nextBatch')) ? 'next' : 'current'
  }
  if (R.nonempty(R.get(t, 'smallBatch')) && R.has(['new', 'append', 'verdict', 'revise'], op)) {
    result['batch'] = {
      criteria: R.at(t, 'criteria'),
      nextBatch: R.get(t, 'nextBatch', []),
      passed: R.len(R.get(t, 'batches', [])),
    }
    if (op === 'verdict' && R.at(t, 'stage') === 'plan') {
      result['nextAction'] = 'plan'
    }
  }
  if (R.nonempty(R.get(t, 'projectId')) && op === 'reserve' && !R.nonempty(R.get(result, 'queued'))) {
    result['dataScope'] = R.at(t, 'dataScope')
    if (R.nonempty(R.get(job, 'testData'))) {
      result['testData'] = R.at(job, 'testData')
    }
    result['environment'] = R.at(t, 'environment')
  }
  if (op === 'ops-take') {
    result['permit'] = {
      request: R.at(R.at(t, 'opsRunning'), 'request'),
      target: R.at(R.at(t, 'opsRunning'), 'target'),
      singleUse: true,
    }
  }
  if (
    R.nonempty(R.get(t, 'approval')) &&
    R.has(['review', 'change', 'repair-review', 'ops-review', 'answer'], op)
  ) {
    result['approval'] = { ...R.at(t, 'approval') }
    if (op === 'answer') {
      R.at(result, 'approval')['summary'] = '已暂缓，原请求保留。' + R.at(R.at(result, 'approval'), 'summary')
    }
  }
  if (op === 'change' && R.nonempty(R.get(t, 'changeDraft'))) {
    result['deferred'] = true
  }
  if (R.has(['change', 'answer'], op) && !R.equal(R.at(t, 'version'), R.get(x, 'version'))) {
    result['scopeUpdate'] = {
      criteria: R.at(t, 'criteria'),
      affected: R.at(R.at(t, 'changes').at(-1), 'affected'),
      impact: R.at(R.at(t, 'changes').at(-1), 'impact'),
    }
  }
  if (R.nonempty(R.get(t, 'dependsOn'))) {
    result['waitingFor'] = schedule.prerequisites(t, data)
  }
  R.update(result, next_step(t))
  if (t.workflow) result.workflow = workflowNext(t.workflow)
  if (op !== 'checkpoint') {
    R.update(result, task_graph.preview(t))
  }
  return result
}

export { import_native } from './native-cards'
