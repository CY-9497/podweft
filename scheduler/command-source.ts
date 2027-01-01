import { readInbox } from '../host/run-inbox'
import { itemStatus } from '../host/item-status'
import { LEAD } from '../engine/labels'
import { address, nativeNumber, nativeOwner } from '../engine/native-address'
import { botName, matchesBinding } from '../engine/role-binding'
import { at, ensure, equal, nonempty } from './collections'
import { type Connection, type FilePath, stdin, parse } from './runtime'
import type { Command, LedgerTask } from './commands'
import type { Card, Chat } from './coord-host'
import { ENGINEERS, QA, REVIEWER } from './roles'
import * as coord from './coord'
import * as projects from './projects'
import * as manual from './manual_state'
import { inspect } from './turn_cleanup'
import { eventInput, testInput } from './inputs'
import { reference } from './queries'
import { val } from './fields'
import { firstReceipt } from './first-task'

type Submission =
  | 'handoff'
  | 'resolve-decision'
  | 'decision-result'
  | 'commit'
  | 'observe'
  | 'test-plan'
  | 'test-results'
  | 'code-review'
export const submission = (op: string): op is Submission =>
  [
    'handoff',
    'resolve-decision',
    'decision-result',
    'commit',
    'observe',
    'test-plan',
    'test-results',
    'code-review',
  ].includes(op)
export interface Sender {
  actor: string | null
  firstReceipt?: string
  live?: Card
  tab?: [string, string] | null
  turns?: ReturnType<typeof inspect>
}
export interface Posted extends Sender {
  op: Submission
  ref: string
  ticket: LedgerTask
  job: string
  fields: Record<string, unknown>
}
export function preflightSubmission(db: Connection, opt: Command, op: Submission): Posted {
  const ref = val({ ref: opt.arg }, 'ref')
  const input = parse<Record<string, unknown>>(opt.inputText ?? stdin.read())
  const keys = Object.keys(input ?? {})
  const matches = (a: string, b: string) => keys.length === 2 && keys.includes(a) && keys.includes(b)
  let fields = input
  const recording = op === 'resolve-decision' || op === 'decision-result'
  if (recording)
    ensure(
      !opt.sandbox &&
        input &&
        typeof input === 'object' &&
        !Array.isArray(input) &&
        !keys.some((k) =>
          ['event', 'job', 'ref', 'item', 'op', 'version', 'rev', 'role', 'kind', 'step'].includes(k),
        ),
      '原岗位仅登记本次决策或验证结果',
    )
  else if (op === 'handoff') {
    ensure(!opt.sandbox, '开发交接仅限在途原岗')
    fields = { transfer: input }
  } else if (op === 'code-review') {
    ensure(!opt.sandbox, '代码审查仅由在途审查岗提交')
    fields = { report: input }
  } else if (op === 'commit')
    ensure(!opt.sandbox && matches('files', 'message'), '开发岗提交仅传 files 和 message')
  else if (op === 'observe') ensure(matches('runtime', 'point'), '只接受本轮 runtime 和 point')
  else {
    ensure(
      !opt.sandbox && input && typeof input === 'object' && !Array.isArray(input),
      '测试用例须提交 JSON 对象',
    )
    fields = op === 'test-plan' ? { plan: input } : { receipt: testInput(input) }
  }
  const [ticket, job] = reference(db, ref, '请核实本次派工已绑定且仍在执行')
  const result: Posted = { ref, job, ticket, op, fields, actor: null }
  if (opt.sandbox) return result
  if (op !== 'observe') {
    const j = ticket.jobs[job]
    ensure(
      (recording ||
        (op === 'commit' || op === 'handoff'
          ? ENGINEERS.has(j.role)
          : j.role === (op === 'code-review' ? REVIEWER : QA))) &&
        j.chat,
      '仅对应的在途岗位可提交',
    )
    if (op === 'code-review') {
      const bound = ticket.teamScope?.bots[REVIEWER]
      const roster = coord.cli(opt.orca, 'bot', 'list')
      ensure(
        bound?.id && matchesBinding(roster.bots ?? [], bound.name, bound.id),
        '本轮独立审查岗绑定已变化，请核实原 Bot 身份',
      )
    }
    const active: { bot?: string; chats?: Chat[] } = coord.cli(
      opt.orca,
      'bot',
      'chats',
      '--bot',
      botName(ticket, j.role),
    )
    const mine = (active.chats ?? []).filter((row) => row.self && !row.home && !row.closed)
    ensure(
      active.bot === botName(ticket, j.role) && mine.length === 1 && mine[0].id === j.chat,
      '提交人须为本次派工的原岗位子会话',
    )
    result.actor = mine[0].id
  }
  result.live = coord.manager_item(opt.orca, ticket)
  return result
}

const requiresCard = new Set([
  'phase-blocked',
  'phases',
  'request-decision',
  'authority',
  'resolve-decision',
  'decision-result',
  'reconcile-report',
  'reconcile-history',
  'new',
  'graph',
  'ops-review',
  'ops-take',
  'ops-result',
  'ops-drop',
  'review',
  'workflow-skip',
  'change',
  'repair-review',
  'review-decision',
  'answer',
  'append',
  'reserve',
  'candidate',
  'workspace',
  'commit',
  'integrate',
  'observe',
  'build',
  'verdict',
  'sync',
  'cleanup',
  'adopt',
  'resume',
  'reopen',
  'reconcile-branch',
  'ruling',
  'independent',
])
// Never keep BEGIN IMMEDIATE open while asking the host for chat or item state.
export function preflightEvent(db: Connection, opt: Command, home: FilePath) {
  const raw = opt.arg && opt.arg !== '-' ? opt.arg : (opt.inputText ?? stdin.read())
  const ev = eventInput(parse(raw.replace(/^\uFEFF/, '')))
  const { item, op } = ev
  ensure(
    !['commit', 'test-plan', 'test-results', 'code-review', 'handoff'].includes(op),
    '请由原岗位使用 rd.cjs commit、handoff、code-review 或 test-plan/test-results <ref>',
  )

  const sender: Sender = { actor: null }
  if (
    op === 'checkpoint' ||
    (!nonempty(ev.coordinatorChat) &&
      !db.one(
        "SELECT 1 FROM tickets WHERE id=? AND json_extract(data,'$.coordinatorChat') IS NOT NULL",
        item,
      ))
  )
    return { sender, ev }
  ensure(!opt.sandbox, '路由模拟使用离线测试，不访问 Orca')
  const ticket = address(db, item)
  const [me] = coord.identity(opt.orca, ticket.teamScope?.bots[LEAD])
  sender.actor = me.id
  if (op === 'reserve' || op === 'attach') {
    ensure(!me.home, '主派工仅由本单协调子会话直达岗位子会话，Home 不派工')
    if (!db.one('SELECT 1 FROM events WHERE token=?', ev.event)) {
      const current = projects.tickets(db)[item]
      ensure(current?.coordinatorChat === me.id, '非本单协调会话')
      sender.tab = coord.preflight(opt.orca, current, ev)
    }
  }
  const first =
    op === 'release' &&
    ev.completed === true &&
    db.one(
      "SELECT data FROM tickets WHERE id=? AND (json_extract(data,'$.firstHandoff') IS NOT NULL OR json_extract(data,'$.workflow.business')=1)",
      item,
    )
  if (requiresCard.has(op) || first) {
    const native: Card = at(coord.cli(opt.orca, 'bot', 'item', 'show', nativeNumber(ticket)), 'item')
    ensure(
      native.chat?.id === me.id &&
        native.number === nativeNumber(ticket) &&
        (!nativeOwner(ticket) || native.owner?.botId === nativeOwner(ticket)),
      '原生卡已切换归属',
    )
    if (first) {
      const t = parse<LedgerTask>(first.data)
      ensure(me.id === t.coordinatorChat && !me.home && t.run, '首次协作仅由原负责人核实回执')
      ensure(
        itemStatus(native.status) === 'in-progress' && native.title === t.title,
        '首次协作原卡已停止或变更，请先核实回执',
      )
      const id = val(ev, 'receipt')
      const messages = readInbox(
        (...args) => coord.cli(opt.orca, ...args),
        t.run,
        (rows) => rows.some((m) => m.id === id),
      )
      sender.firstReceipt = firstReceipt(t, ev, messages)
    }
    if (op === 'new' && nonempty(projects.config(db).projects))
      ensure(nonempty(ev.projectId) || ev.nonProject === true, '新项目须经 coord.cjs init 受理')
    sender.live = native
  }
  if (op === 'reserve' && !sender.tab && sender.live)
    sender.turns = inspect(home, opt.orca, true, undefined, true)
  if (op === 'workspace' && (ev.mode === 'read' || ev.mode === 'write')) {
    const t = projects.tickets(db)[item]
    if (t?.projectId && me.id === t.coordinatorChat)
      manual.check(home, undefined, undefined, t.projectId, undefined, item)
  }
  return { sender, ev }
}
export function isRegistered(t: LedgerTask, posted: Posted) {
  const { job, ref, actor, ticket, fields } = posted
  const previous = t.jobs?.[job]
  return (
    previous?.ref === ref &&
    previous.chat === actor &&
    previous.role === QA &&
    t.stage === 'test' &&
    t.chats?.[QA] === actor &&
    t.coordinatorChat === ticket.coordinatorChat &&
    previous.notice?.kind === 'results' &&
    previous.notice.ref === ref &&
    previous.notice.version === t.version &&
    previous.notice.candidate === t.candidate &&
    previous.notice.run === t.run &&
    equal(previous.receipt, fields.receipt)
  )
}
