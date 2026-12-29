import { decision, health } from '../engine/health'
import { workflowNext } from '../engine/workflow'
import { inspectNotification, deliverNotice } from './notices'
import type { Notice } from '../engine/health'
import * as R from './runtime'
import * as restart from './restart'
import * as retry from './followup'
import * as action_errors from './action_errors'
import * as case_changes from './case_changes'
import * as casebook from './casebook'
import * as coord from './coord'
import * as devcheck from './devcheck'
import * as efficiency from './efficiency'
import * as handoff from './handoff'
import * as maintenance from './git_maintenance'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as rd from './rd'
import * as schedule from './schedule'
import * as task_graph from './task_graph'

export const ACTIONS: any = {
  'reconcile-report': 'reconcile-report',
  'reconcile-history': 'reconcile-history',
  guides: 'guides',
  resume: 'resume',
  checked: 'checked',
  plan: 'plan',
  workspace: 'workspace',
  build: 'build',
  dispatch: 'reserve',
  review: 'release',
  verify: 'candidate',
  decide: 'verdict',
  approve: 'review',
  change: 'change',
  attach: 'attach',
  finish: 'sync',
}
export function load(home: any, item: any): any {
  let db: any, row: any
  {
    const _scope = R.scope(
      R.contextlib.closing(
        R.sqlite3.connect(R.joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true }),
      ),
    )
    db = _scope.value
    let _success = true
    try {
      row = db.execute('SELECT data FROM tickets WHERE id=?', [item]).fetchone()
      projects.require(R.nonempty(row), '未登记事项，请先核对本单卡号')
      return R.json.loads(R.at(row, 0))
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return null
}

export function service_notice(records: any): any {
  let bad: any
  bad = Array.from(
    (function* (): Generator<any> {
      for (const [k, r] of R.items(R.entries(records))) {
        if (!R.has(['down', 'degraded'], R.at(r, 'state'))) continue
        yield R.plus(k + '=', R.at(r, 'state'))
      }
    })(),
  )
  if (R.nonempty(bad)) {
    return '交接时健康异常（' + R.join(', ', bad) + '），不可据此认定可用。单列实际影响，不推断需重启。'
  }
  return ''
}

export function summary(t: any, value: any): any {
  let notice: any
  notice = service_notice(handoff.services(t))
  if (!R.nonempty(notice) || !R.isKind(value, 'str') || R.nonempty(R.startswith(value, notice))) {
    return value
  }
  projects.require(
    R.plus(R.len(value), R.len(notice)) <= 500,
    '有异常组件，请单列事实并精简摘要至 ' + R.str(R.subtract(500, R.len(notice))) + ' 字',
  )
  return R.plus(notice, value)
}

export function status(t: any): any {
  let current: any,
    gaps: any,
    hint: any,
    hint_progress: any,
    issue: any,
    job: any,
    jobs: any,
    key: any,
    n: any,
    records: any,
    step: any
  n = rd.next_step(t)
  step = R.at(t, 'stage')
  records = handoff.services(t)
  if (R.nonempty(service_notice(records))) {
    n['healthNotice'] = service_notice(records)
  }
  jobs = R.record(
    (function* (): Generator<any> {
      for (const [k, j] of R.items(R.entries(R.at(t, 'jobs')))) {
        yield [
          k,
          R.record(
            (function* (): Generator<any> {
              for (const f of ['role', 'ref', 'checkpoint', 'commits', 'attention', 'testData']) {
                if (!R.has(j, f)) continue
                yield [f, R.at(j, f)]
              }
            })(),
          ),
        ]
      }
    })(),
  )
  for ([key, job] of R.items(R.entries(R.at(t, 'jobs')))) {
    if (R.nonempty(R.get(job, 'receipt'))) {
      R.at(jobs, key)['receipt'] = R.at(job, 'receipt')
    }
    hint_progress = efficiency.progress_hint(job)
    if (R.nonempty(hint_progress)) {
      R.at(jobs, key)['progressHint'] = hint_progress
    }
  }
  current = R.bool(
    R.chain(
      () => R.has(['build', 'fix'], step),
      () => R.get(t, 'smoke'),
      () => !R.nonempty(jobs),
      () => !R.nonempty(R.get(n, 'devCheck')),
      () => devcheck.fresh(t, false),
    ),
  )
  if (R.has(['build', 'fix'], step)) {
    if (R.nonempty(R.get(t, 'lastSmoke'))) {
      n['lastSmoke'] = { ...R.at(t, 'lastSmoke'), current: current }
    }
    if (R.nonempty(R.get(t, 'developers'))) {
      n['delivered'] = R.list(R.at(t, 'developers'))
    }
    if (R.nonempty(devcheck.unfinished(t))) {
      n['regressionGaps'] = devcheck.unfinished(t)
    }
  }
  if (R.nonempty(R.get(t, 'usage'))) {
    n['usageRoles'] = R.list(R.at(t, 'usage'))
  }
  gaps = step === 'test' && R.nonempty(R.get(t, 'testRef')) ? handoff.gaps(t) : {}
  if (step === 'done' && !R.equal(R.get(t, 'synced'), R.at(t, 'rev'))) {
    hint = 'finish'
  } else if (R.nonempty(R.get(n, 'awaiting')) || R.nonempty(R.get(n, 'nextAction'))) {
    hint = R.first(
      () => R.get(n, 'awaiting'),
      () => R.at(n, 'nextAction'),
    )
  } else if (R.nonempty(jobs)) {
    hint = R.any(
      (function* (): Generator<any> {
        for (const j of R.items(R.values(jobs))) {
          yield !R.nonempty(R.get(j, 'ref'))
        }
      })(),
    )
      ? '核实未绑定消息，勿重发'
      : '收到终态回执后 review'
  } else if (R.nonempty(rd.waits(t))) {
    hint = '已有排队，待资源通知'
  } else if (step === 'done') {
    hint = !R.equal(R.get(t, 'synced'), R.at(t, 'rev')) ? 'finish' : '已结单'
  } else if (R.has(R.union(rd.HOLD, rd.CLOSED), step)) {
    hint = R.get(t, 'next')
  } else if (
    step === 'build' &&
    R.get(R.get(t, 'strategy', {}), 'workType') === 'verify' &&
    !R.nonempty(R.get(t, 'verification'))
  ) {
    hint = '核实运行对象后 verify，再 dispatch 验收'
  } else if (R.nonempty(R.get(n, 'devCheck'))) {
    hint = R.at(R.at(n, 'devCheck'), 'action')
  } else if (R.nonempty(R.get(n, 'dispatch'))) {
    hint = 'dispatch'
  } else if (R.nonempty(devcheck.eligible(t)) && R.nonempty(current)) {
    hint = 'verify'
  } else if (step === 'queued') {
    hint = 'plan'
  } else if (step === 'plan' && R.nonempty(maintenance.active(t))) {
    hint = R.nonempty(R.get(t, 'workspace')) ? 'dispatch' : 'workspace'
  } else if (step === 'plan') {
    hint =
      R.nonempty(R.get(t, 'projectId')) && !R.nonempty(R.get(t, 'workspace'))
        ? 'workspace'
        : 'build 或准备审批'
  } else {
    hint = 'dispatch 或核实交付后 verify'
  }
  if (
    R.len(jobs) === 1 &&
    R.nonempty(R.get(R.next(R.iter(R.values(jobs))), 'receipt')) &&
    R.get(t, 'mode') === 'report'
  ) {
    hint = '核对证据后 act report，传 ref、candidate、result、confirmed=true、reviewed=true、note'
  }
  const pending = retry.followup(t)
  if (pending) n.followup = pending
  if (t.repairAccounting?.version === t.version) n.repairRounds = t.rounds
  if (R.nonempty(gaps)) {
    hint = Object.values(gaps).includes('FAIL')
      ? '核对实际失败和缺证，仅确认的缺陷进入返工'
      : '缺少验证条件，补验或 decide BLOCKED，不计返工。条件具备后原单 resume。'
  }
  if (
    R.nonempty(R.get(R.get(t, 'caseReport', {}), 'ref')) &&
    R.equal(R.at(R.at(t, 'caseReport'), 'ref'), R.get(t, 'testRef'))
  ) {
    n['results'] = R.at(R.at(t, 'caseReport'), 'results')
  }
  if (R.nonempty(maintenance.active(t)) || R.nonempty(R.get(t, 'maintenance'))) {
    n['maintenance'] = R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(R.get(t, 'maintenance', R.get(t, 'strategy', {}))))) {
          if (!(k !== 'index')) continue
          yield [k, v]
        }
      })(),
    )
  }
  if (R.nonempty(R.get(t, 'reportGaps'))) {
    n['reportGaps'] = R.at(t, 'reportGaps')
  }
  if (R.at(t, 'stage') === 'test' && R.get(t, 'mode') === 'report') {
    n['reportMode'] = true
  }
  if (R.nonempty(R.get(t, 'caseSource'))) {
    n['selection'] = {
      fromItem: R.at(R.at(t, 'caseSource'), 'fromItem'),
      cases: R.list(R.at(R.at(t, 'caseSource'), 'steps')),
      copyFrom: R.get(R.at(t, 'caseSource'), 'copyFrom'),
    }
  }
  if (R.nonempty(R.get(t, 'casePlan'))) {
    n['caseFile'] = R.at(R.at(t, 'casePlan'), 'file')
  }
  if (R.nonempty(R.get(R.get(t, 'caseReport', {}), 'file'))) {
    n['reportFile'] = R.at(R.at(t, 'caseReport'), 'file')
  }
  if (R.nonempty(R.get(t, 'checks'))) {
    n['checks'] = R.at(t, 'checks')
  }
  if (R.nonempty(R.get(t, 'workspace'))) {
    n['workspace'] = R.record(
      (function* (): Generator<any> {
        for (const k of ['mode', 'path', 'branch']) {
          yield [k, R.get(R.at(t, 'workspace'), k)]
        }
      })(),
    )
  }
  if (R.nonempty(R.get(t, 'requestRef'))) {
    n['replyTo'] = R.at(t, 'requestRef')
  }
  if (R.nonempty(R.get(t, 'repair'))) {
    n['repair'] = R.record(
      (function* (): Generator<any> {
        for (const k of ['failed', 'owner', 'cause']) {
          yield [k, R.get(R.at(t, 'repair'), k)]
        }
      })(),
    )
  }
  if (R.nonempty(R.get(t, 'approval'))) {
    n['approval'] = R.get(R.at(t, 'approval'), 'step')
  }
  if (R.nonempty(policy.joint(t))) {
    n['joint'] = policy.joint(t)
  }
  if (R.nonempty(rd.waits(t))) {
    n['queuedJobs'] = R.list(rd.waits(t))
  }
  if (R.nonempty(R.get(t, 'verification'))) {
    n['verification'] = R.at(R.at(t, 'verification'), 'kind')
  }
  if (step === 'test' && R.nonempty(R.get(t, 'testRef')) && !R.nonempty(gaps)) {
    hint = 'decide'
  }
  if (
    step === 'test' &&
    !R.nonempty(jobs) &&
    R.equal(R.get(t, 'tester'), rd.QA) &&
    R.get(R.get(t, 'build', {}), 'validation') === 'runtime'
  ) {
    n['dataHint'] =
      '只读不传 dataMode。独立新建传 dataMode=create，自动分配前缀。改已有对象用 write 和真实 data:服务/对象ID。登录另传 accountPool。'
  }
  if (
    t.integration !== 'source' &&
    t.build?.validation !== 'source' &&
    R.nonempty(R.get(t, 'projectId')) &&
    R.has(['build', 'fix', 'test'], step) &&
    !R.nonempty(R.get(t, 'verification')) &&
    (R.nonempty(R.get(t, 'cases')) || R.nonempty(R.get(t, 'intakeId')))
  ) {
    issue = case_changes.inspectCoverage(t)
    if (R.nonempty(issue)) {
      n['caseIssue'] = issue
      if (
        !R.nonempty(jobs) &&
        !R.nonempty(R.get(t, 'approval')) &&
        !R.nonempty(R.get(t, 'changeDraft')) &&
        !R.nonempty(rd.waits(t))
      ) {
        hint = '先修正用例定义，再联调或验收'
      }
    }
  }
  const receiptDecision = decision(t)
  const workflow = workflowNext(t.workflow)
  if (workflow) {
    n.workflow = workflow
    if (n.reviewStep === 'workflow' && n.nextAction === 'prepare-review')
      hint = '准备流程确认 · ' + workflow.step + '。用 approve 提交本步实际材料，等待用户答复。'
    if (
      !n.awaiting &&
      !n.nextAction &&
      !t.approval &&
      !Object.keys(t.jobs).length &&
      !Object.keys(rd.waits(t)).length &&
      ['plan', 'build', 'test', 'fix'].includes(step)
    ) {
      if (!workflow.reviewStep && workflow.tasks.length && !n.dispatch && !n.devCheck) {
        n.suggestedRoles = [
          ...new Set(workflow.tasks.filter((r) => r.kind !== 1 && r.roleId !== 'r0').map((r) => r.role)),
        ]
      }
    }
  }
  if (receiptDecision) {
    n.decision = receiptDecision
    if (!n.awaiting && !n.nextAction && !t.approval && receiptDecision.action === 'review')
      hint = receiptDecision.reason
  }
  const pendingNotice = Object.entries(t.jobs as Record<string, { notice?: Notice }>).find(
    ([, job]) => job.notice?.state === 'pending',
  )
  if (pendingNotice && t.stage === 'test') {
    const [job, j] = pendingNotice
    n.pendingNotice = {
      action: 'resume-notice',
      job,
      ref: j.notice!.ref,
      role: j.notice!.kind === 'restart' ? '研发总负责人' : '测试工程师',
    }
  }
  const healthRows = health(t)
  if (healthRows.length) n.health = healthRows
  const assist = restart.readyTarget(t)
  if (assist) {
    n.localRestart = assist
    hint = assist.action
  }
  return {
    item: R.at(t, 'item'),
    version: R.at(t, 'version'),
    rev: R.at(t, 'rev'),
    stage: step,
    criteria: R.at(t, 'criteria'),
    jobs: jobs,
    candidate: R.get(t, 'candidate'),
    head: R.get(R.get(t, 'workspace', {}), 'head'),
    services: records,
    cases: R.get(t, 'cases', {}),
    missing: gaps,
    next: hint,
    ...n,
    ...task_graph.preview(t),
  }
}

export function qa_note(t: any): any {
  let digest: any, msg: any
  if (R.at(t, 'stage') !== 'test') {
    return ''
  }
  msg = '无需查调度脚本、数据库或全量历史。先验业务主路径，工具报错按提示修正一次仍阻塞就反馈。'
  if (R.nonempty(casebook.required(t))) {
    if (R.get(t, 'mode') === 'report' && R.get(R.get(t, 'strategy', {}), 'workType') === 'verify') {
      msg =
        msg +
        '实测后先 observe after，注销并回收浏览器，再用 $receipt | ConvertTo-Json -Depth 10 -Compress | node $rd test-results $ref 登记一次。receipt 传 results、登录过则附 accountStatus、保留测试对象时附 fixture={name,method:copy或new,retained:布尔,note}。test-results 已关联通知原负责人时不要再次回复，投递状态未知只核实原消息。'
    }
    msg = R.plus(
      msg,
      R.nonempty(casebook.valid(t))
        ? '同一候选补验复用 context.casePlan。'
        : '仅按本轮目标和 usage 设计用例。若有 context.caseSource，已选步骤可直接沿用，只补新增编号，见 quality-gate 的用例登记示例。传 module、feature、scope（默认 impact，明确全验 full，补验 retest）、preconditions、limits、steps 后执行 node $rd test-plan <原消息ID>，成功再 observe before。原用例不可删减，独立分支使用 extra 分编号，逐项回传。' +
            casebook.stepHelp,
    )
  }
  if (R.get(R.get(t, 'build', {}), 'validation') === 'runtime') {
    digest = R.nonempty(R.get(R.get(t, 'build', {}), 'runtimeDigest')) ? ';runtimeDigest=$actualDigest' : ''
    msg = R.plus(
      msg,
      R.plus(
        '运行前后各登记一次，$ref 为本次原消息 ID，$rd 为上面的 rd.cjs 路径。实测服务 PID 与版本依据，前后保持同一描述。' +
          (R.nonempty(digest) ? '每次独立取实际被测内容 SHA256 小写，和 context.runtimeDigest 比对。' : '') +
          "PowerShell 示例，后测改为 after。\n@{point='before';runtime=@{pid=$servicePid;deployment=$checkedBuild",
        digest,
      ) + '}} | ConvertTo-Json -Depth 6 -Compress | node $rd observe $ref\n',
    )
  }
  return (
    msg +
    '仅按本次原消息关联回复，无需读脚本或登记裁决。按 cases 编号和实际渠道逐项回传 results，status 取 PASS、FAIL、BLOCKED 或 UNTESTED，actual 和 evidence 各限500字，脱敏且不带查询串。如 {"C1":{"via":"ui","status":"PASS","actual":"实际结果","evidence":"可复核证据"}}，按实测填写。'
  )
}

export function dispatch(exe: any, t: any, x: any, out: any, apply: any): any {
  let body: any,
    chat: any,
    data: any,
    f: any,
    found: any,
    latest: any,
    listing: any,
    ref: any,
    result: any,
    role: any,
    route: any,
    subject: any,
    tag: any,
    tmp: any
  route = R.at(out, 'route')
  projects.require(R.at(route, 'kind') === 'bot' && R.at(route, 'type') === 'question', '只处理在用岗位 Bot')
  role = R.at(x, 'role')
  tag = R.at(x, 'event').slice(-10)
  subject =
    '#' +
    R.str(R.at(t, 'item')) +
    ' · ' +
    R.str(role) +
    ' · ' +
    R.str(tag) +
    ' · ' +
    R.str(R.at(t, 'title').slice(0, 22))
  body =
    R.str(subject) +
    '\n' +
    R.str(R.at(x, 'note')) +
    '\n只执行本次范围。先用本条原消息 ID 读取 node "$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs" context <原消息ID>，核对版本及资源。终态按 context-manager 关联回复并在岗位聊天写结果。服务有变更或复用时附 services，验收按 cases 回传 results。'
  if (R.nonempty(maintenance.active(t))) {
    body =
      body +
      '\n仅限本次授权的本地 Git 维护，按 context.maintenance 使用原生 Git。禁止改代码、推送和重启。保留本地修改，原回执列出新 HEAD、变更和核对结果。'
  }
  if (R.nonempty(R.get(out, 'testData'))) {
    data = R.at(out, 'testData')
    body = R.plus(
      body,
      R.plus('\n本轮测试数据前缀 ' + R.at(data, 'prefix') + '。', R.at(data, 'scope')) +
        ' 回执列出实际创建的测试对象和保留状态。',
    )
  }
  if (R.nonempty(R.get(R.get(out, 'testData', {}), 'copyFrom'))) {
    body = R.plus(
      body,
      '\n优先通过正常页面复制 ' +
        R.at(R.at(out, 'testData'), 'copyFrom') +
        '。确认本轮副本 ID 和源不同。旧对象不可见或不适用才新建，禁止越权。',
    )
  }
  if (R.nonempty(R.get(R.get(out, 'brief', {}), 'jointCheck'))) {
    body =
      body +
      '\n本轮仅联调，复用服务，按 context.jointCheck 实测。登记 observe 前后观测，回传 smokeStatus、evidence，不交 results、不改代码或服务。'
  } else if (
    R.has(rd.ENGINEERS, role) &&
    R.has(['build', 'fix'], R.at(t, 'stage')) &&
    !R.nonempty(maintenance.active(t))
  ) {
    if (R.nonempty(R.get(R.get(out, 'brief', {}), 'regressionRequired'))) {
      body = body + '\n公共逻辑变更，回传 regression，覆盖新行为和既有调用。'
    }
    body =
      body +
      '\n若有项目特有操作，终态附 usage 操作说明（按业务需要展开，长内容按场景分段）：入口、前置条件、最小配置、节点出口或交互要点。省略常规控件，不给测试结论。'
  }
  if (R.nonempty(R.get(x, 'accountPool')) || R.nonempty(R.get(out, 'account'))) {
    body =
      body +
      '\n账号仅用当前派工已分配的身份。遵循 resource-manager 登录规范，禁止打印账号池、原始填充返回值或凭据。终态附 accountStatus，确认注销 logged-out、未登录 unused、未知 unknown、在线未执行 online。'
  }
  if (R.equal(role, rd.QA)) {
    body = R.plus(body, '\n' + qa_note(t))
    const gaps = x.fullRetest ? undefined : retry.followup(t)
    if (gaps)
      body +=
        '\n本轮仅补验 ' +
        gaps.pending.join('、') +
        '。沿用已登记计划，不重复 test-plan。按 context.followup 核对运行版本，仅提交缺项 results，既有通过项由系统合并。'
    if (x.accountCount === 2)
      body += '\n仅使用本轮成对分配的两个专用测试身份，分别用独立浏览器正常登录，全部注销后才报 logged-out。'
    if (x.restartCase)
      body +=
        '\n重启用例 ' +
        x.restartCase +
        ' 最后执行。before/after 均填同一 artifact、同一版本说明和各自真实 PID。准备好旧执行后先用原 ref 提交 checkpoint，含 restartReady=true，再向原负责人发阶段回执申请重启。暂停环境操作，负责人选岗，收到续验消息后在原派工继续。不得等外部会话。'
    if (R.at(t, 'stage') === 'test') {
      if (gaps)
        body +=
          '\n完成后先 observe after、注销清理，再用 node $rd test-results $ref 登记缺项及 accountStatus。仍不可观测的项目写 BLOCKED，给出明确原因。'
      body =
        body +
        '\n先看 context.usage 和 caseSource。先跑最短可观察路径；副本就绪、首条结果、卡住时用原 ref 记 checkpoint。两次失败换方式仍受阻或五分钟无进展时报告具体障碍，保留现场，继续其他可验项。'
    }
  }
  if (x.restartFor) {
    body +=
      '\n使用 context.localRestart 复核被测本机进程和产物。仅重启该组件，保持启动参数，查业务就绪；不能重新构建、修改配置、操作账号或更新远端。回复原负责人并提交 services、action=restarted 及实际 pid、head、health、state。异常回报，不重复重启。'
  } else if (R.equal(role, handoff.OPS)) {
    body =
      body +
      '\n按组件回传 services，如 {"frontend":{"action":"observed","version":"实测版本","pid":1234,"state":"ready","health":"实际就绪依据"}}。只读不更新。健康异常写 degraded/down，未知写 unknown，不凭存活结论建议复用。'
  }
  {
    const _scope = R.scope(R.tempfile.TemporaryDirectory({ prefix: 'rd-question-' }))
    tmp = _scope.value
    let _success = true
    try {
      f = R.joinPath(R.Path(tmp), 'body.txt')
      f.write_text(body, { encoding: 'utf8' })
      result = coord.cli(
        exe,
        'orchestration',
        'send',
        '--run',
        R.at(t, 'run'),
        '--type',
        'question',
        '--to',
        R.at(route, 'to'),
        '--chat',
        R.at(route, 'chat'),
        '--subject',
        subject,
        '--body-file',
        f,
      )
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  ref = R.get(result, 'messageId')
  if (!R.nonempty(ref)) {
    return { pending: '核实原消息后 attach，勿重发', subject: subject }
  }
  chat = R.at(route, 'chat')
  try {
    if (chat === 'new') {
      listing = coord.cli(exe, 'bot', 'chats', '--bot', role)
      found = Array.from(
        (function* (): Generator<any> {
          for (const r of R.items(R.at(listing, 'chats'))) {
            if (
              !(
                !R.nonempty(R.get(r, 'closed')) &&
                !R.nonempty(R.get(r, 'home')) &&
                R.equal(
                  R.re.sub(
                    '^' + R.re.escape(coord.MANAGER) + '\\s*[:：]\\s*',
                    '',
                    R.first(
                      () => R.get(r, 'title'),
                      () => '',
                    ),
                  ),
                  subject,
                )
              )
            )
              continue
            yield r
          }
        })(),
      )
      projects.require(R.equal(R.at(listing, 'bot'), role) && R.len(found) === 1, '核对新会话标题')
      chat = R.at(R.at(found, 0), 'id')
    }
    latest = apply('attach', { job: R.at(x, 'job'), ref: ref, chat: chat }, R.at(out, 'rev'))
    return { ref: ref, chat: chat, tab: R.get(latest, 'tab'), attached: true }
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    return { ref: ref, subject: subject, pending: '已送达，核对本单绑定。未绑定只补 attach，勿重发' }
  }
  return null
}

// Compose existing transitions once, only for a new, linked, runtime-only report.
export function retest(opt: any, t: any, x: any, execute: any): any {
  let allowed: any, db: any, home: any, note: any, prior: any, select: any

  projects.require(
    R.at(t, 'stage') === 'queued' &&
      R.at(t, 'mode') === 'report' &&
      R.get(R.get(t, 'strategy', {}), 'workType') === 'verify' &&
      !R.nonempty(R.get(t, 'jobs')) &&
      !R.nonempty(R.get(t, 'smallBatch')) &&
      !R.nonempty(R.get(R.get(t, 'review', {}), 'steps')) &&
      R.nonempty(R.get(t, 'relatedItem')) &&
      R.equal(R.at(t, 'relatedItem'), R.get(x, 'fromItem')) &&
      R.get(x, 'reviewed') === true,
    '仅新受理的关联专项报告适用，请核实授权和版本。中途恢复用 next 补缺失动作',
  )
  allowed = new Set<any>([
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
  projects.require(
    R.within(R.set(x), allowed) &&
      R.has(['create', 'read'], R.get(x, 'dataMode')) &&
      (!R.nonempty(R.get(x, 'copyFrom')) || R.at(x, 'dataMode') === 'create'),
    '只读选 read，获准新建或复制时选 create，其他范围走常规派工',
  )
  projects.require(
    R.nonempty(R.re.fullmatch('[a-f0-9]{64}', R.str(R.get(x, 'runtimeDigest', '')))),
    '先核实实际运行摘要',
  )
  projects.require(R.nonempty(R.get(x, 'candidate')) && R.nonempty(R.get(x, 'job')), '填本轮唯一候选及 job')
  note = policy.safe(R.get(x, 'note'), 1000)
  home = R.joinPath(R.Path.home(), '.orca-rd')
  prior = load(home, R.at(x, 'fromItem'))
  projects.require(
    R.get(prior, 'stage') === 'done' &&
      R.equal(R.get(prior, 'environment'), R.at(t, 'environment')) &&
      R.equal(R.get(prior, 'projectId'), R.at(t, 'projectId')),
    '请使用同项目同环境的已结单测试来源',
  )
  select = R.record(
    (function* (): Generator<any> {
      for (const k of R.items(R.at(t, 'criteria'))) {
        yield [k, k]
      }
    })(),
  )
  {
    const _scope = R.scope(
      R.contextlib.closing(
        R.sqlite3.connect(R.joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true }),
      ),
    )
    db = _scope.value
    let _success = true
    try {
      casebook.selected(db, t, { ...x, select: select })
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  function step(action: any, payload: any = {}): any {
    let result: any

    result = run(opt, { action: action, rev: R.at(t, 'rev'), ...payload }, execute)
    t = load(home, R.at(t, 'item'))
    projects.require(R.equal(R.at(t, 'rev'), R.at(result, 'rev')), '状态有变，请核对 next')
    return result
  }

  step('plan', { note: note })
  step('workspace', { mode: 'runtime' })
  step('build', {
    fromItem: R.at(x, 'fromItem'),
    select: select,
    note: note,
    ...(R.nonempty(R.get(x, 'copyFrom')) ? { copyFrom: R.at(x, 'copyFrom') } : {}),
  })
  step('verify', {
    candidate: R.at(x, 'candidate'),
    validation: 'runtime',
    runtimeDigest: R.at(x, 'runtimeDigest'),
    note: note,
  })
  return step('dispatch', {
    role: rd.QA,
    job: R.at(x, 'job'),
    note: note,
    dataMode: R.at(x, 'dataMode'),
    environmentMode: 'exclusive',
    ...(R.nonempty(R.get(x, 'accountPool')) ? { accountPool: R.at(x, 'accountPool') } : {}),
  })
}

// Continue from the last durably recorded step. Never retry a native send.
export function close_report(opt: any, t: any, x: any, execute: any): any {
  let d: any, extra: any, j: any, job: any, note: any, ref: any, rows: any, summaryText: any, verdict: any

  projects.require(
    R.at(t, 'mode') === 'report' &&
      R.nonempty(casebook.valid(t)) &&
      R.get(R.get(t, 'strategy', {}), 'workType') === 'verify' &&
      !R.nonempty(R.get(t, 'verification')) &&
      !R.nonempty(R.get(t, 'smallBatch')) &&
      !R.nonempty(policy.joint(t)) &&
      R.has(['test', 'done'], R.at(t, 'stage')) &&
      !R.nonempty(R.get(t, 'checkStop')) &&
      !R.nonempty(R.get(t, 'approval')) &&
      !R.nonempty(R.get(t, 'handoffs')) &&
      !R.nonempty(rd.waits(t)),
    '仅独立专项报告使用 report，研发任务按原流程核验',
  )
  projects.require(
    R.get(x, 'reviewed') === true &&
      R.equal(R.get(x, 'candidate'), R.get(t, 'candidate')) &&
      R.get(x, 'confirmed') === true &&
      R.nonempty(R.get(x, 'ref')),
    '请核实原测评人已结束、原消息、候选和证据',
  )
  ref = R.at(x, 'ref')
  note = policy.safe(R.get(x, 'note'), 320)
  if (R.nonempty(R.at(t, 'jobs'))) {
    projects.require(R.len(R.at(t, 'jobs')) === 1, '其他任务尚未结束')
    ;[job, j] = R.next(R.iter(R.entries(R.at(t, 'jobs'))))
    projects.require(
      R.equal(R.get(j, 'ref'), ref) && R.equal(R.at(j, 'role'), rd.QA) && R.nonempty(R.get(j, 'receipt')),
      '等原测试岗用 test-results 登记完整实测回执',
    )
    rows = R.at(R.at(j, 'receipt'), 'results')
  } else {
    projects.require(
      R.equal(R.get(R.get(t, 'caseReport', {}), 'ref'), ref) && R.equal(R.get(t, 'testRef'), ref),
      '回执与交付版本不一致',
    )
    rows = R.at(R.at(t, 'caseReport'), 'results')
  }
  d = casebook.disposition(t, rows)
  projects.require(
    R.equal(R.get(x, 'result'), R.at(d, 'result')) && R.at(d, 'result') !== 'UNTESTED',
    '核验本次真实结果，存在未测项时改走 review 并补验。' + rd.dump(d),
  )
  projects.require(!R.has(R.at(d, 'counts'), 'UNTESTED'), '存在未测项，请 review 后补验')
  projects.require(
    !R.nonempty(R.get(t, 'assessment')) || R.equal(R.at(R.at(t, 'assessment'), 'result'), R.at(d, 'result')),
    '上轮裁决不一致',
  )
  verdict = R.at(d, 'result')
  summaryText = R.plus(
    R.plus(
      verdict + ' · ',
      R.join(
        ', ',
        (function* (): Generator<any> {
          for (const [k, v] of R.items(R.entries(R.at(d, 'counts')))) {
            yield R.plus(R.str(k) + ' ', R.str(v))
          }
        })(),
      ),
    ) + ' · ',
    note,
  )
  function step(payload: any = {}): any {
    let out: any

    out = run(opt, { ...payload, rev: R.at(t, 'rev') }, execute)
    t = load(R.joinPath(R.Path.home(), '.orca-rd'), R.at(t, 'item'))
    projects.require(R.equal(R.at(out, 'rev'), R.at(t, 'rev')), '进度变化，先核对 next')
    return out
  }

  if (R.nonempty(R.at(t, 'jobs'))) {
    step({ action: 'review', job: job, ref: ref, confirmed: true, completed: true, note: note })
  }
  if (R.at(t, 'stage') === 'test') {
    extra = {}
    if (verdict === 'FAIL') {
      extra['failed'] = R.sorted(
        [
          new Set<any>(
            (function* (): Generator<any> {
              for (const [k, status] of R.items(R.entries(R.at(d, 'issues')))) {
                if (!(status === 'FAIL')) continue
                yield R.at(R.at(R.at(t, 'cases'), k), 'ac')
              }
            })(),
          ),
        ],
        {},
      )
    }
    step({
      action: 'decide',
      candidate: R.at(t, 'candidate'),
      result: verdict,
      reviewed: true,
      note: note,
      evidence: summaryText,
      ...extra,
    })
  }
  if (R.at(t, 'stage') === 'done' && !R.equal(R.get(t, 'synced'), R.at(t, 'rev'))) {
    step({ action: 'finish', note: summaryText })
  }
  return {
    item: R.at(t, 'item'),
    stage: R.at(t, 'stage'),
    rev: R.at(t, 'rev'),
    reportFile: R.at(R.at(t, 'caseReport'), 'file'),
    next: R.equal(R.get(t, 'synced'), R.at(t, 'rev')) ? '已结单，按原消息回复入口一次' : '核实 next',
    ...d,
  }
}

export function run(opt: any, request: any, execute: any): any {
  let action: any,
    c: any,
    card: any,
    cases: any,
    db: any,
    dim: any,
    final: any,
    home: any,
    j: any,
    k: any,
    key: any,
    me: any,
    note: any,
    obs: any,
    out: any,
    parts: any,
    prior: any,
    result: any,
    rev: any,
    row: any,
    sent: any,
    stopped: any,
    stored: any,
    t: any,
    value: any,
    x: any
  home = R.joinPath(R.Path.home(), '.orca-rd')
  projects.require(!R.nonempty(opt.sandbox), '现场操作由真实协调聊天执行，沙盒用离线模拟')
  t = load(home, R.int(opt.arg))
  if (opt.action === 'next') {
    // On-demand evidence only. A worker signal or opening a panel must never send a message.
    const pending = Object.keys(t.jobs || {}).filter((k) =>
      ['unknown', 'notified'].includes(t.jobs[k].notice?.state),
    )
    if (pending.length && t.run && t.stage === 'test') {
      try {
        const inbox = coord.cli(
          opt.orca,
          'orchestration',
          'inbox',
          '--run',
          t.run,
          '--full',
          '--limit',
          '100',
        )
        if (Array.isArray(inbox.messages)) {
          for (const job of pending)
            inspectNotification(String(R.joinPath(home, 'state.sqlite')), t.item, job, inbox.messages)
          t = load(home, t.item)
        }
      } catch {
        /* Older hosts can still review the recorded result without inbox access. */
      }
    }
    result = status(t)
    if (R.nonempty(R.get(t, 'projectId')) && !R.has(rd.CLOSED, R.at(t, 'stage'))) {
      {
        const _scope = R.scope(
          R.contextlib.closing(
            R.sqlite3.connect(R.joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true }),
          ),
        )
        db = _scope.value
        let _success = true
        try {
          stopped = action_errors.stopped(db, t)
          if (R.nonempty(stopped)) {
            result['stopNotice'] = { operations: stopped, next: '先反馈，条件改变后传 correction 简述变化' }
          }
          if (!R.nonempty(schedule.allowed(db, t))) {
            result['cardNotice'] = '核实原卡状态与归属。已获恢复指令时先更新原卡进度，勿新开单。'
          }
          if (
            !R.equal(
              projects.guides(R.at(projects.registry(db, R.at(t, 'projectId')), 'root')),
              R.get(t, 'skillVersion'),
            )
          ) {
            result['guideNotice'] = '无在途且核实变化后 act guides，传 reviewed=true 与 note'
          }
        } catch (error) {
          _success = false
          throw error
        } finally {
          _scope.finish(_success)
        }
      }
    }
    return result
  }
  projects.require(R.isKind(request, 'dict'), '传一个 JSON 对象')
  x = { ...request }
  action = R.pop(x, 'action', null)
  if (action === 'resume-notice') {
    const job = rd.val(x, 'job'),
      ref = rd.val(x, 'ref')
    const notice: Notice | undefined = t.jobs?.[job]?.notice
    if (!notice || notice.ref !== ref || notice.state !== 'pending')
      throw new R.ValueError('仅允许继续本次未发送的通知')
    const chat =
      notice.kind === 'restart'
        ? coord.identity(opt.orca)[0]
        : coord.cli(opt.orca, 'bot', 'chats', '--bot', rd.QA).chats?.find((c: { self?: boolean }) => c.self)
    if (!chat || chat.home || chat.closed || chat.id !== notice.from)
      throw new R.ValueError('仅原会话可续发未发送的通知')
    return {
      item: t.item,
      continuation: deliverNotice(
        String(R.joinPath(home, 'state.sqlite')),
        t.item,
        job,
        ref,
        notice.kind,
        chat.id,
        (...args) => coord.cli(opt.orca, ...args),
        (current) => coord.manager_item(opt.orca, current, true),
      ),
    }
  }
  if (action === 'joint' && R.nonempty(R.get(t, 'cases'))) {
    case_changes.requireCoverage(t)
  }
  if (action === 'joint') {
    projects.require(
      R.equal(R.setdefault(x, 'role', devcheck.owner(t)), devcheck.owner(t)),
      '按页面或接口自动选择联调负责人',
    )
    R.update(x, { jointCheck: true, environmentMode: 'exclusive' })
    R.setdefault(x, 'note', '原岗复用本机服务验证主路径，回传联调证据')
    action = 'dispatch'
  }
  projects.require(
    R.has(ACTIONS, action) || R.has(['report', 'retest'], action),
    '可用 joint, retest, report, ' + R.join(', ', ACTIONS),
  )
  projects.require(
    !R.nonempty(
      R.intersect(
        R.set(x),
        new Set<any>([
          'op',
          'item',
          'event',
          'version',
          'coordinatorChat',
          'run',
          'source',
          'target',
          'parentRef',
        ]),
      ),
    ),
    '勿传底层事件字段',
  )
  rev = R.pop(x, 'rev', R.at(t, 'rev'))
  projects.require(R.equal(rev, R.at(t, 'rev')), '事项已变化，读 next 核对当前进度')
  projects.require(
    R.nonempty(R.get(t, 'coordinatorChat')) && R.nonempty(R.get(t, 'run')),
    '先用 coord.cjs init 绑定原卡及 Run',
  )
  if (action === 'retest') {
    return retest(opt, t, x, execute)
  }
  if (action === 'report') {
    return close_report(opt, t, x, execute)
  }
  function apply(op: any, fields: any, revision: any): any {
    let payload: any
    payload = {
      ...fields,
      item: R.at(t, 'item'),
      event: R.uuid.uuid4().hex,
      op: op,
      version: R.at(t, 'version'),
      rev: revision,
    }
    if (op === 'reserve') {
      x['event'] = R.at(payload, 'event')
    }

    return execute({ action: 'apply', arg: rd.dump(payload), sandbox: null, orca: opt.orca, precheck: false })
  }

  if (action === 'workspace' && R.nonempty(maintenance.active(t))) {
    R.setdefault(x, 'branch', R.at(R.at(t, 'strategy'), 'branch'))
    R.setdefault(x, 'mode', 'write')
  }
  if (action === 'build' && R.has(x, 'fromItem')) {
    if (!R.has(x, 'select')) {
      x['select'] = R.record(
        (function* (): Generator<any> {
          for (const k of R.items(R.at(t, 'criteria'))) {
            yield [k, k]
          }
        })(),
      )
    }
    if (R.isKind(R.get(x, 'select'), 'list')) {
      x['select'] = R.record(
        (function* (): Generator<any> {
          for (const k of R.items(R.at(x, 'select'))) {
            yield [k, k]
          }
        })(),
      )
    }
    {
      const _scope = R.scope(
        R.contextlib.closing(
          R.sqlite3.connect(R.joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true }),
        ),
      )
      db = _scope.value
      let _success = true
      try {
        prior = casebook.selected(db, t, x)
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
    projects.require(
      !R.nonempty(R.intersection(R.set(R.at(prior, 'cases')), R.get(x, 'cases', {}))),
      '新用例须用不同编号',
    )
    x['cases'] = { ...R.at(prior, 'cases'), ...R.get(x, 'cases', {}) }
  }
  if (action === 'build' && R.nonempty(maintenance.active(t))) {
    projects.require(
      R.nonempty(false),
      '维护不走 build 或验收，绑定 workspace 后直接 dispatch 给一名开发工程师',
    )
  }
  if (
    action === 'build' &&
    R.nonempty(R.get(t, 'projectId')) &&
    R.get(x, 'verification', 'independent') === 'independent'
  ) {
    cases = { ...R.get(t, 'cases', {}), ...R.get(x, 'cases', {}) }
    if (x.integration !== 'source') case_changes.requireCoverage({ ...t, cases })
  }
  if (action === 'dispatch') {
    projects.require(R.has(rd.SPECIALISTS, R.get(x, 'role')), '请用在用岗位')
    projects.require(
      !(
        R.equal(R.at(x, 'role'), rd.QA) &&
        R.has(['build', 'fix'], R.at(t, 'stage')) &&
        !R.nonempty(R.get(t, 'verification'))
      ),
      '独立测试先 verify 确定候选再 dispatch，未发送',
    )
    projects.require(
      R.len(R.get(x, 'note', '')) <= 1000,
      '派工说明超过 1000 字，删去 context 已有的用例、环境和工具模板；只传目标与边界',
    )
    policy.safe(R.get(x, 'note'), 1000)
    projects.require(
      !R.nonempty(R.get(R.at(t, 'jobs'), R.get(x, 'job'))),
      '岗位在途，核对 next 和原消息，不重发',
    )
    {
      const _scope = R.scope(
        R.contextlib.closing(
          R.sqlite3.connect(R.joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true }),
        ),
      )
      db = _scope.value
      let _success = true
      try {
        sent = db
          .execute(
            "SELECT 1 FROM events WHERE item=? AND json_extract(data,'$.op')='attach' AND json_extract(data,'$.job')=? LIMIT 1",
            [R.at(t, 'item'), R.get(x, 'job')],
          )
          .fetchone()
        projects.require(
          !R.nonempty(sent) ||
            R.equal(R.get(R.get(R.get(t, 'handoffs', {}), R.at(x, 'role'), {}), 'job'), R.get(x, 'job')),
          '该 job 已派过，先核对原回执。仅新一轮复验或明确补验使用新 job。',
        )
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
    if (x.restartFor) R.setdefault(x, 'environmentMode', 'exclusive')
    if (R.equal(R.at(x, 'role'), handoff.OPS)) {
      R.setdefault(x, 'environmentMode', 'read')
      projects.require(
        R.has(['build', 'fix', 'diagnose'], R.at(t, 'stage')) || !!x.restartFor,
        '实施岗须先 build。已有运行信息只需复核，不必重派',
      )
      projects.require(
        !R.nonempty(R.get(x, 'resources')) && !R.nonempty(R.get(x, 'dataMode')),
        '实施岗自动关联本机资源，去掉 resources 和 dataMode，更新时指定 environmentMode=exclusive',
      )
    }
  }
  if (action === 'review') {
    stored = R.get(R.get(R.at(t, 'jobs'), R.get(x, 'job'), {}), 'receipt')
    if (R.nonempty(stored) && R.nonempty(R.get(x, 'completed'))) {
      for ([k, value] of R.items(R.entries(stored))) {
        projects.require(R.equal(R.setdefault(x, k, value), value), '原岗已登记回执，禁止重新转录或覆盖')
      }
    }
    if (R.has(x, 'usage')) {
      handoff.usage_text(R.at(x, 'usage'))
    }
    j = R.get(R.at(t, 'jobs'), R.get(x, 'job'))
    if (R.nonempty(j) && R.nonempty(R.get(j, 'account')) && !R.has(x, 'accountStatus')) {
      projects.require(
        R.nonempty(false),
        '请按原岗位回执填 accountStatus：确认注销 logged-out，未登录 unused，未知 unknown，账号在线且未执行 online。不要猜测或打印账号。',
      )
    }
    projects.require(
      R.nonempty(j) &&
        R.nonempty(R.get(j, 'ref')) &&
        R.equal(R.at(j, 'ref'), R.get(x, 'ref')) &&
        R.get(x, 'confirmed') === true &&
        R.isKind(R.get(x, 'completed'), 'bool'),
      '按原 job、ref 核实结束，传 confirmed=true 和 completed 布尔值',
    )
  }
  if (action === 'decide') {
    projects.require(
      R.nonempty(R.get(x, 'candidate')) && R.equal(R.at(x, 'candidate'), R.get(t, 'candidate')),
      '按本轮实际 candidate 裁决',
    )
    projects.require(R.get(x, 'reviewed') === true, '核实实际证据后传 reviewed=true')
    x['evidence'] = summary(t, R.get(x, 'evidence'))
    R.setdefault(x, 'independent', !R.bool(R.get(t, 'verification')))
    if (R.get(x, 'result') === 'PASS') {
      projects.require(!R.nonempty(handoff.gaps(t)), '缺少用例证据 ' + rd.dump(handoff.gaps(t)))
      if (R.nonempty(R.get(t, 'cases'))) {
        projects.require(
          R.equal(
            R.set(
              (function* (): Generator<any> {
                for (const c of R.items(R.values(R.at(t, 'cases')))) {
                  yield R.at(c, 'ac')
                }
              })(),
            ),
            R.set(R.at(t, 'criteria')),
          ),
          '仍有验收项未定义用例，核对本轮范围',
        )
        if (!R.nonempty(R.get(x, 'observations'))) {
          obs = {}
          for ([key, c] of R.items(R.entries(R.at(t, 'cases')))) {
            row = R.at(R.at(R.at(t, 'caseReport'), 'results'), key)
            dim = R.get({ ui: 'flow', api: 'logic', data: 'logic' }, R.at(row, 'via'), 'result')
            parts = R.setdefault(obs, R.at(c, 'ac'), {})
            parts[dim] = R.strip(
              R.plus(
                R.plus(R.plus(R.get(parts, dim, '') + ' ', key) + ' ', R.at(row, 'actual')) + ' ',
                R.at(row, 'evidence'),
              ),
            )
            if (R.len(R.at(parts, dim)) > 500) {
              parts[dim] = '详见本次逐项实测回执 ' + R.at(R.at(t, 'caseReport'), 'ref')
            }
          }
          x['observations'] = obs
        }
      }
      if (
        R.nonempty(R.get(t, 'cases')) &&
        R.equal(
          R.set(
            (function* (): Generator<any> {
              for (const c of R.items(R.values(R.at(t, 'cases')))) {
                yield R.at(c, 'ac')
              }
            })(),
          ),
          R.set(R.at(t, 'criteria')),
        )
      ) {
        R.setdefault(x, 'passed', R.at(t, 'criteria'))
      }
    }
  }
  if (
    action === 'verify' &&
    R.get(R.get(t, 'workspace', {}), 'mode') === 'runtime' &&
    !R.nonempty(R.get(x, 'runtimeDigest'))
  ) {
    projects.require(R.nonempty(false), '纯运行验收需要 runtimeDigest，按实际被测组件版本计算 SHA256 后传入')
  }
  if (action === 'finish') {
    projects.require(
      R.at(t, 'stage') === 'done' &&
        !R.nonempty(R.get(t, 'externalClosure')) &&
        !R.nonempty(R.at(t, 'jobs')) &&
        !R.nonempty(rd.waits(t)) &&
        !R.nonempty(R.get(t, 'checkStop')) &&
        !R.nonempty(R.get(t, 'handoffs')) &&
        !R.nonempty(R.get(t, 'approval')),
      '尚未完成裁决或仍有在途资源',
    )
    projects.require(R.equal(R.set(x), new Set<any>(['note'])), '只传已核实的结单摘要 note')
    note = policy.safe(summary(t, R.at(x, 'note')), 500)
    me = R.at(coord.identity(opt.orca), 0)
    projects.require(
      R.equal(R.at(me, 'id'), R.at(t, 'coordinatorChat')) && !R.nonempty(R.get(me, 'home')),
      '仅原协调聊天可结单',
    )
    card = R.at(coord.cli(opt.orca, 'bot', 'item', 'show', R.at(t, 'item')), 'item')
    projects.require(
      R.equal(R.at(card, 'number'), R.at(t, 'item')) &&
        R.equal(R.at(R.at(card, 'chat'), 'id'), R.at(me, 'id')) &&
        R.equal(R.at(card, 'title'), R.at(t, 'title')),
      '原卡已变更',
    )
    if (R.at(card, 'status') !== 'done') {
      projects.require(
        R.has(['in-progress', 'in_progress'], R.at(card, 'status')) &&
          R.equal(R.at(load(home, R.at(t, 'item')), 'rev'), rev),
        '先核对原卡状态及版本',
      )
      coord.cli(
        opt.orca,
        'bot',
        'item',
        'set',
        R.at(t, 'item'),
        '--expected-version',
        R.at(card, 'version'),
        '--status',
        'done',
        '--comment',
        note,
      )
      card = R.at(coord.cli(opt.orca, 'bot', 'item', 'show', R.at(t, 'item')), 'item')
      projects.require(R.at(card, 'status') === 'done', '核对原生卡状态，勿重复写评论')
    }
    x = { nativeVersion: R.at(card, 'version') }
  }
  out = apply(R.at(ACTIONS, action), x, rev)
  result = R.record(
    (function* (): Generator<any> {
      for (const k of [
        'queued',
        'wake',
        'ready',
        'cardNotice',
        'cardUpdate',
        'reviewSignal',
        'guideNotice',
        'cleanupNotice',
        'cleaned',
        'tab',
      ]) {
        if (!R.has(out, k)) continue
        yield [k, R.at(out, k)]
      }
    })(),
  )
  if (action === 'plan' && !R.nonempty(R.get(out, 'approval'))) {
    card = R.at(coord.cli(opt.orca, 'bot', 'item', 'show', R.at(t, 'item')), 'item')
    projects.require(
      R.equal(R.at(R.at(card, 'chat'), 'id'), R.at(t, 'coordinatorChat')) &&
        R.equal(R.at(card, 'title'), R.at(t, 'title')),
      '已计划，核实原卡身份',
    )
    if (R.at(card, 'status') === 'planned' && !R.nonempty(R.get(t, 'startedNative'))) {
      coord.cli(
        opt.orca,
        'bot',
        'item',
        'set',
        R.at(t, 'item'),
        '--expected-version',
        R.at(card, 'version'),
        '--status',
        'in-progress',
        '--comment',
        R.at(x, 'note'),
      )
      card = R.at(coord.cli(opt.orca, 'bot', 'item', 'show', R.at(t, 'item')), 'item')
    }
    if (R.replace(R.at(card, 'status'), '_', '-') === 'in-progress') {
      apply('sync', { nativeVersion: R.at(card, 'version') }, R.at(out, 'rev'))
    }
  }
  if (action === 'dispatch' && !R.nonempty(R.get(out, 'queued'))) {
    try {
      result['delivery'] = dispatch(opt.orca, t, x, out, apply)
    } catch (_caught: any) {
      if (_caught instanceof R.Exit) throw _caught
      const exc = _caught
      result['delivery'] = {
        pending: '保留预留。先查原消息及收件人，禁止重发',
        reason: R.getattr(exc, 'code', R.errorName(exc)),
        tag: R.at(x, 'event').slice(-10),
      }
    }
  }
  final = load(home, R.at(t, 'item'))
  if (out.continuation) result.continuation = out.continuation
  if (action === 'finish' && R.nonempty(R.get(final, 'requestRef'))) {
    result['replyHint'] = '核实以原 requestRef 关联回复入口一次，勿重复发送'
  }
  return { ...status(final), ...result }
}
