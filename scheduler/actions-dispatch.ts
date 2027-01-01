import { customBinding } from '../engine/role-binding'
import { nodeCommand, rdCommand } from './command-examples'
import { hasReference } from '../host/cli-contract'
import { LEAD } from '../engine/labels'
import { bareSubject, questionChat } from './coord-host'
import { botName } from '../engine/role-binding'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as casebook from './casebook'
import * as coord from './coord'
import type { Chat, Executable } from './coord-host'
import { CliError, ensure, Exit, nonempty, ValueError } from './collections'
import { followup } from './followup'
import * as maintenance from './git_maintenance'
import { ENGINEERS, QA, OPS, SPECIALISTS, REVIEWER } from './roles'
import { temporaryDirectory, type FilePath } from './runtime'
import { homePath, readLedger } from './actions-ledger'
import { withLedger } from './ledger'
import { decodeLedger } from '../engine/codec'
import { dump } from './task-helpers'
import { chatChoice, contextLoad, inferScope, thresholds } from './session-policy'
import { isolatedReport } from './handoff'
import { checkDispatchNote } from './transfer'
import { waits } from './assignment'
import type { ActionTask, Applied, Apply, Fields } from './actions-types'

export function checkDispatch(home: FilePath, t: ActionTask, x: Fields) {
  const { role, job, note } = x
  if (!role || (!SPECIALISTS.has(role) && !customBinding(t, role)))
    throw new ValueError('请用在用岗位', 'role_invalid')
  ensure(
    !(role === QA && ['build', 'fix'].includes(t.stage) && !t.verification),
    '独立测试先 verify 确定候选再 dispatch，未发送',
    'candidate_required',
  )
  ensure(
    typeof note !== 'string' || [...note].length <= 1000,
    '派工说明超过 1000 字，删去 context 已有的用例、环境和工具模板；只传目标与边界',
    'note_too_long',
  )
  const active = Object.entries(t.jobs).find(([, j]) => j.role === role)
  if (active)
    throw new ValueError(
      '岗位在途 · ' +
        active[0] +
        '。追加内容沿用原派工 ref 和聊天。独立任务等待释放或改派具备相应能力的空闲岗位。',
      'assignment_active',
    )
  checkDispatchNote(note)
  const prior = t.chats?.[role]
  let contextAdvice: string | undefined
  if (
    prior &&
    !x.restartFor &&
    !t.handoffs?.[role] &&
    !Object.values(waits(t)).some((w) => w.role === role) &&
    (x.chat === undefined || x.chat === prior || (x.chat === 'new' && !x.replacementReason))
  ) {
    const scope =
      t.sessionScope ??
      (!t.projectId && ENGINEERS.has(role) && t.stage === 'build' ? inferScope({ note }) : undefined)
    const choice = chatChoice(
      { ...t, sessionScope: scope },
      role,
      contextLoad(prior),
      readLedger(home, thresholds),
    )
    contextAdvice = choice.contextAdvice ?? choice.replacementReason
    if (choice.replacementReason)
      Object.assign(x, { chat: 'new', replacementReason: choice.replacementReason })
    else if (x.chat === 'new' && !x.replacementReason) x.chat = choice.chat
  }
  ensure(
    !job || !Object.hasOwn(t.jobs, job) || !nonempty(t.jobs[job]),
    '岗位在途，核对 next 和原消息，不重发',
    'assignment_active',
  )
  const sent = readLedger(home, (db) =>
    db.one(
      "SELECT 1 FROM events WHERE item=? AND json_extract(data,'$.op')='attach' AND json_extract(data,'$.job')=? LIMIT 1",
      t.item,
      job ?? null,
    ),
  )
  ensure(
    !sent || t.handoffs?.[role]?.job === job,
    '该 job 已派过，先核对原回执。仅新一轮复验或明确补验使用新 job。',
    'assignment_duplicate',
  )
  if (!Object.hasOwn(x, 'environmentMode')) {
    if (x.restartFor) x.environmentMode = 'exclusive'
    else if (role === OPS) x.environmentMode = 'read'
  }
  if (role === OPS) {
    ensure(
      ['build', 'fix', 'diagnose'].includes(t.stage) || x.restartFor,
      '实施岗须先 build。已有运行信息只需复核，不必重派',
    )
    ensure(
      !nonempty(x.resources) && !x.dataMode,
      '实施岗自动关联本机资源，去掉 resources 和 dataMode，更新时指定 environmentMode=exclusive',
    )
  }
  return contextAdvice
}

export function qa_note(t: ActionTask) {
  if (t.stage !== 'test') {
    return ''
  }
  if (isolatedReport(t))
    return '按 context.testFocus 实测。每个编号分别填 via、status、actual、evidence，status 取 PASS、FAIL、BLOCKED 或 UNTESTED，实测与证据各限 500 字。不改用例编号和实际渠道，缺证如实标注。按 context.cleanup 处理本轮临时副本。'
  let msg =
    '无需查调度脚本、数据库或全量历史。按 context.testFocus 验证，工具报错按提示修正一次仍阻塞就反馈。'
  if (casebook.required(t)) {
    if (t.mode === 'report' && t.strategy?.workType === 'verify') {
      msg +=
        '实测后先 observe after，注销并回收浏览器，再用 ' +
        rdCommand +
        ' test-results $ref --file <UTF-8 JSON 文件> 登记一次。传 results、登录过则附 accountStatus、保留测试对象时附 fixture={name,method:copy或new,retained:布尔,note}。test-results 已关联通知原负责人时不要再次回复，投递状态未知只核实原消息。'
    }
    msg += casebook.valid(t)
      ? '同一候选补验复用 context.casePlan。'
      : '仅按本轮目标和 usage 设计用例。若有 context.caseSource，已选步骤可直接沿用，只补新增编号，见 quality-gate 的用例登记示例。传 module、feature、scope（默认 impact，明确全验 full，补验 retest）、preconditions、limits、steps 后执行 ' +
        rdCommand +
        ' test-plan <原消息ID>，成功再 observe before。原用例不可删减，独立分支使用 extra 分编号，逐项回传。' +
        casebook.stepHelp
  }
  if (t.build?.validation === 'runtime') {
    const digest = t.build?.runtimeDigest ? ';runtimeDigest=$actualDigest' : ''
    msg +=
      '运行前后各登记一次，$ref 为本次原消息 ID，$rd 为上面的 rd.cjs 路径。实测服务 PID 与版本依据，前后保持同一描述。' +
      (digest ? '每次独立取实际被测内容 SHA256 小写，和 context.runtimeDigest 比对。' : '') +
      (process.platform === 'darwin'
        ? '在 zsh 中将实测值写入本轮 UTF-8 JSON 文件，后测将 before 改为 after。字段示例 {"point":"before","runtime":{"pid":123,"deployment":"实测版本"' +
          (digest ? ',"runtimeDigest":"实测 SHA256"' : '') +
          '}}。\n' +
          rdCommand +
          ' observe "$ref" --file "$file"\n'
        : "PowerShell 示例，后测改为 after。使用本人临时文件。\n$file=New-TemporaryFile\ntry {\n@{point='before';runtime=@{pid=$servicePid;deployment=$checkedBuild" +
          digest +
          '}} | ConvertTo-Json -Depth 6 -Compress | Set-Content -LiteralPath $file.FullName -Encoding utf8\n' +
          rdCommand +
          ' observe $ref --file $file.FullName\n} finally { Remove-Item -LiteralPath $file.FullName }\n')
  }
  return (
    msg +
    '仅按本次原消息关联回复，无需读脚本或登记裁决。按 cases 编号和实际渠道逐项回传 results，status 取 PASS、FAIL、BLOCKED 或 UNTESTED，actual 和 evidence 各限500字，脱敏且不带查询串。如 {"C1":{"via":"ui","status":"PASS","actual":"实际结果","evidence":"可复核证据"}}，按实测填写。'
  )
}

function question(t: ActionTask, x: Fields, role: string, out: Applied, subject: string) {
  let body =
    subject +
    '\n' +
    (x.note && x.note.length > 150 ? x.note.slice(0, 120) + '…（摘要）' : x.note) +
    '\n先用本条原消息 ID 执行 ' +
    nodeCommand +
    ' "$HOME/.agents/skills/rd-orchestrator/scripts/rd.cjs" context <原消息ID>，完整范围和限制见 instruction。未取得时先核实，不按摘要执行。交付只回原派工一次，自动通知后不另发。追加消息沿用本次派工 ID 查 context。另收到 question 时按其消息 ID 单独简答，不重复登记交付。勿查调度源码或用 next 传消息 ID。'
  if (customBinding(t, role))
    return (
      body +
      '按 context.workflowTask 和本次材料执行。指定 requiredSkill 时使用该 Skill，否则按需使用本岗已挂载的能力。仅在原问题中回复成果与证据。不得更改代码、部署、操作账号或代替用户确认。'
    )
  if (role === REVIEWER)
    return (
      body +
      '按 code-review 技能只读核对 context.codeReview 的差异。用 rd.cjs code-review <原消息ID> 提交本轮证据及问题。禁止改代码、提交、操作环境、代验或裁决。'
    )
  body +=
    !t.projectId && !t.workspace && t.mode === 'report' && t.build?.validation !== 'runtime'
      ? '隔离任务不执行 rd.cjs observe、commit 或 workspace。'
      : '服务有变更或复用时附 services，验收按 cases 回传 results。'
  if (maintenance.active(t)) {
    body +=
      '\n仅限本次授权的本地 Git 维护，按 context.maintenance 使用原生 Git。禁止改代码、推送和重启。保留本地修改，原回执列出新 HEAD、变更和核对结果。'
  }
  if (out.testData) {
    const data = out.testData
    body +=
      '\n本轮测试数据前缀 ' + data.prefix + '。' + data.scope + ' 回执列出实际创建的测试对象和保留状态。'
  }
  if (out.testData?.copyFrom) {
    body +=
      '\n优先通过正常页面复制 ' +
      out.testData.copyFrom +
      '。确认本轮副本 ID 和源不同。旧对象不可见或不适用才新建，禁止越权。'
  }
  if (out.brief?.jointCheck) {
    body +=
      '\n本轮仅联调，复用服务，按 context.jointCheck 实测。登记 observe 前后观测，回传 smokeStatus、evidence，不交 results、不改代码或服务。'
  } else if (ENGINEERS.has(role) && ['build', 'fix'].includes(t.stage) && !maintenance.active(t)) {
    if (out.brief?.regressionRequired) {
      body = body + '\n公共逻辑变更，回传 regression，覆盖新行为和既有调用。'
    }
    body +=
      '\n有后续交接时，先按 context.transferCommand 登记可复用的环境和验证入口，再回复原消息。项目特有操作附 usage。'
  }
  if (x.accountPool || out.account) {
    body +=
      '\n账号仅用当前派工已分配的身份。遵循 resource-manager 登录规范，禁止打印账号池、原始填充返回值或凭据。终态附 accountStatus，确认注销 logged-out、未登录 unused、未知 unknown、在线未执行 online。'
  }
  if (role === QA) {
    if (isolatedReport(t))
      body += '\n用 context.resultCommand 和 --file 登记逐项 results，由调度器回复原消息一次，勿另发。'
    body += '\n' + qa_note(t)
    const gaps = x.fullRetest ? undefined : followup(t)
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
    if (t.stage === 'test') {
      if (gaps)
        body +=
          '\n完成后先 observe after、注销清理，再用 ' +
          rdCommand +
          ' test-results $ref 登记缺项及 accountStatus。仍不可观测的项目写 BLOCKED，给出明确原因。'
      body += t.blind
        ? '\n独立盲验，只依据需求、验收口径与候选版本准备输入，不读取开发结论。'
        : '\n核对 context.handoff、usage 和 caseSource，仅复用兼容的环境和入口，独立验证结论。两次失败或五分钟无进展时报告具体障碍。'
    }
  }
  if (x.restartFor) {
    body +=
      '\n使用 context.localRestart 复核被测本机进程和产物。仅重启该组件，保持启动参数，查业务就绪；不能重新构建、修改配置、操作账号或更新远端。回复原负责人并提交 services、action=restarted 及实际 pid、head、health、state。异常回报，不重复重启。'
  } else if (role === OPS) {
    body +=
      '\n按组件回传 services，如 {"frontend":{"action":"observed","version":"实测版本","pid":1234,"state":"ready","health":"实际就绪依据"}}。只读不更新。健康异常写 degraded/down，未知写 unknown，不凭存活结论建议复用。'
  }

  if (t.authority)
    body +=
      '\n按 context.authority 处理本岗位可委托决策，超出范围直接回原需求负责人，不扩大本轮操作或验收权限。'
  return body
}
function newChat(
  exe: Executable,
  role: string,
  subject: string,
  manager: string,
  t: ActionTask,
  ref: string,
) {
  const listing: { bot?: string; chats?: Chat[] } = coord.cli(exe, 'bot', 'chats', '--bot', role)
  const found =
    listing.chats?.filter((r) => !r.closed && !r.home && bareSubject(r.title || '', manager) === subject) ??
    []
  ensure(listing.bot === role && Array.isArray(listing.chats), '核对新会话归属')
  if (found.length === 1 && found[0].id) return found[0].id
  const chat = questionChat(exe, t, ref, subject)
  ensure(
    chat && listing.chats!.filter((r) => !r.closed && !r.home && r.id === chat).length === 1,
    '核对新会话标题',
  )
  return chat!
}

// Keep delivery diagnostics separate from the business revision. A delayed
// rejection must not affect a replacement job or a receipt already attached.
function rejected(t: ActionTask, job: string, event: string) {
  withLedger(homePath(), true, (db) => {
    const row = db.one('SELECT data FROM tickets WHERE id=?', t.item)
    if (!row) return
    const current = decodeLedger<ActionTask>(row.data)
    const pending = current.jobs[job]
    if (
      current.version !== t.version ||
      current.run !== t.run ||
      current.coordinatorChat !== t.coordinatorChat ||
      !pending ||
      pending.ref ||
      pending.dispatchEvent !== event
    )
      return
    pending.sendFailed = true
    db.run('UPDATE tickets SET data=? WHERE id=?', dump(current), t.item)
  })
}
// A send is irreversible. A missing receipt or a failed attach can only be reconciled by the caller.
export function dispatch(
  exe: Executable,
  t: ActionTask,
  x: Fields & { event: string },
  out: Applied,
  apply: Apply,
) {
  const { route } = out
  if (route?.kind !== 'bot' || route.type !== 'question') throw new ValueError('只处理在用岗位 Bot')
  const { role, job } = x
  if (!role || !job) throw new ValueError('核实本次派工岗位和 job')
  const subject = ['#' + t.item, role, x.event.slice(-10), (t.currentPhase || t.title).slice(0, 22)].join(
    ' · ',
  )
  const body = question(t, x, role, out, subject)
  const folder = temporaryDirectory('rd-question-')
  let ref: string | undefined
  try {
    const file = join(folder.value, 'body.txt')
    writeFileSync(file, body, { mode: 0o600 })
    ref = coord.cli(
      exe,
      'orchestration',
      'send',
      '--run',
      t.run,
      '--type',
      'question',
      '--to',
      route.to,
      '--chat',
      route.chat,
      '--subject',
      subject,
      '--body-file',
      file,
    ).messageId
  } catch (error) {
    if (error instanceof CliError && ['orca_rejected', 'orca_unavailable'].includes(error.reason)) {
      try {
        rejected(t, job, x.event)
      } catch {
        // Keep the original failure. An unchanged reservation is rechecked at its deadline.
      }
    }
    throw error
  } finally {
    folder.finish()
  }
  if (!hasReference(ref)) return { pending: '核实原消息后 attach，勿重发', subject }
  try {
    const chat =
      route.chat === 'new' ? newChat(exe, botName(t, role), subject, botName(t, LEAD), t, ref) : route.chat
    const latest = apply('attach', { job, ref, chat }, out.rev)
    return { ref, chat, tab: latest.tab ?? null, attached: true }
  } catch (error) {
    if (error instanceof Exit) throw error
    return { ref, subject, pending: '已送达，核对本单绑定。未绑定只补 attach，勿重发' }
  }
}
