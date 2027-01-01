import { itemStatus } from '../host/item-status'
import { nativeNumber } from '../engine/native-address'
import { specialistDecision } from './inputs'
import { iso, uid, createLedgerTables } from '../engine/store'
import type { Destination } from '../engine/model'
import { at, ensure, nonempty, ValueError, Exit, int, str } from './collections'
import { Connection, Path, joinPath, parse, stdin, print, type FilePath } from './runtime'
import {
  preflightEvent,
  preflightSubmission,
  isRegistered,
  submission,
  type Sender,
  type Posted,
} from './command-source'
import { val } from './fields'
import * as accounts from './account_pool'
import * as actionErrors from './action_errors'
import * as approval from './review-card'
import * as coord from './coord'
import * as evolution from './evolution'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as recovery from './recovery'
import * as schedule from './schedule'
import { preview } from './task_graph'
import { now, dump } from './task-helpers'
import { next_step } from './next-step'
import { rows, reference, statistics, lookup } from './queries'
import { card } from './task-card'
import { load } from './actions-ledger'
import { mutate } from './mutation'
import { import_native, native_view, render } from './native-cards'
import { deliverNotice } from './notices'
import type { Command, LedgerEvent, LedgerTask, Mutation } from './commands'
import { dispatch_context, close_tree } from './dispatch-context'

function startWrite(db: Connection, sender?: Sender) {
  db.run('BEGIN IMMEDIATE')
  if (sender?.live) {
    const card = sender.live
    import_native(db, { botId: card.owner?.botId, items: [card] })
    // A later event failure must not undo a confirmed native status change.
    db.commit()
    db.run('BEGIN IMMEDIATE')
  }
}
function submit(db: Connection, opt: Command, home: FilePath, p: Posted) {
  const { ticket, fields, op, ref, job, actor } = p
  const t = projects.tickets(db)[ticket.item]
  ensure(t?.coordinatorChat && t.version === ticket.version, '重新核实派工')
  if (op === 'commit') ensure(t.coordinatorChat === ticket.coordinatorChat, '负责人已变更，请重新核实')
  const origin = { item: t.item, event: uid(), job, ref, version: t.version, rev: t.rev }
  const e =
    op === 'resolve-decision' || op === 'decision-result'
      ? { ...origin, ...specialistDecision(op, fields) }
      : { ...fields, op, ...origin }
  const result =
    op === 'test-results' && isRegistered(t, p) ? t : mutate(db, e, actor, op === 'observe' ? ref : null)
  if (!('rev' in result)) throw new ValueError('先核对原回执版本')
  const rev = result.rev,
    item = t.item
  if (op === 'resolve-decision' || op === 'decision-result') {
    db.commit()
    return { item, rev, job, ...(op === 'resolve-decision' ? { decisionId: e.event } : { registered: true }) }
  }
  if (op === 'code-review' || op === 'handoff') {
    db.commit()
    return { item, rev, job, registered: true }
  }
  if (op === 'test-plan') {
    const recorded = projects.tickets(db)[item]
    const out = { item, rev, file: at(recorded.casePlan, 'file'), cases: Object.keys(at(recorded, 'cases')) }
    db.commit()
    return out
  }
  if (op === 'commit') {
    const out = { item, job, head: at(at(result, 'workspace'), 'head'), rev }
    db.commit()
    return out
  }
  db.commit()
  if (op === 'observe') return { item, job, point: fields.point, rev, recorded: true }
  // The receipt must be durable before the original tester replies. A duplicate
  // submission consults the existing notice instead of persisting a new event.
  const continuation = actor
    ? deliverNotice(String(joinPath(home, 'state.sqlite')), item, job, ref, 'results', actor, (...a) =>
        coord.cli(opt.orca, ...a),
      )
    : undefined
  return { item, rev, registered: true, ...(continuation ? { continuation } : {}) }
}
function wake(home: FilePath, opt: Command, targets?: Destination[]) {
  if (opt.sandbox) return
  for (const dest of targets ?? []) {
    try {
      Object.assign(dest, { delivery: schedule.deliver(home, opt.orca, dest) })
    } catch (error) {
      if (error instanceof Exit) throw error
      Object.assign(dest, {
        delivery: '原操作已保存，通知结果待核实，勿重发原操作 ' + str(error).slice(0, 350),
      })
    }
  }
}
function checkProgressTarget(
  home: FilePath,
  opt: Command,
  actor: string | null,
  live: NonNullable<Sender['live']>,
  out: Mutation,
) {
  const current = load(home, out.item)
  ensure(
    current.rev === out.rev && current.version === out.version && current.coordinatorChat === actor,
    '本单协调会话或阶段已变更',
  )
  const card = coord.manager_item(opt.orca, current, true)
  ensure(
    card.number === nativeNumber(current) &&
      card.version === live.version &&
      card.title === current.title &&
      live.title === current.title &&
      card.chat?.id === actor &&
      card.owner?.botId &&
      card.owner.botId === live.owner?.botId &&
      itemStatus(card.status) === 'in-progress',
    '原生卡已变更或暂停，未写入进度评论',
  )
}
function afterApply(
  db: Connection,
  opt: Command,
  home: FilePath,
  sender: Sender,
  ev: LedgerEvent,
  out: Mutation,
) {
  const { actor, live, tab } = sender
  if (actor && out.resumeJob) {
    out.continuation = deliverNotice(
      String(joinPath(home, 'state.sqlite')),
      out.item,
      out.resumeJob,
      val(ev, 'ref'),
      'restart',
      actor,
      (...a) => coord.cli(opt.orca, ...a),
      (current) => coord.manager_item(opt.orca, current, true),
    )
    delete out.resumeJob
  }
  if (live && ev.op === 'sync' && out.nextAction === 'cleanup') {
    try {
      db.run('BEGIN IMMEDIATE')
      const current = projects.tickets(db)[ev.item]
      ensure(current.coordinatorChat === actor && current.rev === out.rev, '待回收任务已变更')
      close_tree(db, current)
      db.commit()
      delete out.nextAction
      out.cleaned = true
      out.workspace = current.workspace
    } catch (error) {
      if (error instanceof Exit) throw error
      db.rollback()
      out.cleanupNotice = '已结单，回收需核实。' + str(error).slice(0, 200)
    }
  }
  if (live && (out.approval || ev.op === 'answer' || out.scopeUpdate)) {
    try {
      if (out.approval) {
        approval.ask(coord.cli, opt.orca, live.number, out.approval, live.version)
        out.cardUpdate = '已提交原生待确认'
      } else if (
        ev.op === 'answer' &&
        ev.choice === 'approve' &&
        out.board.status === 'done' &&
        projects.tickets(db)[ev.item]?.workflow?.business
      ) {
        // The last human step releases the native hold. Only finish closes the original card.
        approval.update(coord.cli, opt.orca, live, {
          ...out,
          item: live.number,
          board: { ...out.board, status: 'in-progress' },
        })
        out.cardUpdate = '已记录审批结论'
      } else if (
        (ev.op !== 'answer' || ev.choice !== 'hold') &&
        ['in-progress', 'planned', 'canceled'].includes(out.board.status)
      ) {
        approval.update(coord.cli, opt.orca, live, { ...out, item: live.number })
        out.cardUpdate = '已记录审批结论'
      }
    } catch (error) {
      if (error instanceof Exit) throw error
      out.cardNotice = '本地已保存，核对原生卡后仅补缺，勿重复执行。' + str(error).slice(0, 160)
    }
  }
  if (live && out.phase) {
    try {
      checkProgressTarget(home, opt, actor, live, out)
      out.cardUpdate = coord.update_phase(opt.orca, { item: live.number, phase: out.phase })
    } catch (error) {
      if (error instanceof Exit) throw error
      out.cardNotice = '本地已进入下一阶段，原生卡评论待核实，勿重复更新。' + str(error).slice(0, 160)
    }
  } else if (live && out.batch && (ev.op === 'append' || out.nextAction === 'plan')) {
    try {
      if (ev.op !== 'append') checkProgressTarget(home, opt, actor, live, out)
      out.cardUpdate = coord.update_batch(opt.orca, live, { ...out, item: live.number, batch: out.batch }, ev)
    } catch (error) {
      if (error instanceof Exit) throw error
      out.cardNotice = '本地已记录，核实原生卡后仅补缺，不重复追加。' + str(error).slice(0, 160)
    }
  }
  if (tab) out.tab = coord.open_tab(opt.orca, tab[0], tab[1])
  wake(home, opt, out.wake)
}
function applyRequest(db: Connection, opt: Command, home: FilePath) {
  const { sender, ev: input } = preflightEvent(db, opt, home)
  // The envelope and high-risk shapes have been checked at the CLI boundary.
  // Operation-specific validation still runs in the transaction.
  const ev = input as LedgerEvent
  startWrite(db, sender)
  const current = projects.tickets(db)[ev.item]
  const counter = actionErrors.check(db, current, ev, sender.actor)
  let out
  try {
    out = mutate(db, ev, sender.actor, sender.firstReceipt)
  } catch (error) {
    if (error instanceof Exit) throw error
    db.rollback()
    if (counter) {
      db.run('BEGIN IMMEDIATE')
      const signal = actionErrors.record(db, counter, current, error)
      db.commit()
      if (signal)
        throw new ValueError(
          signal + ' ' + (error instanceof ValueError ? error.message : '核实操作结果'),
          'action_stopped',
        )
    }
    throw error
  }
  db.commit()
  if (sender.turns?.length) Object.assign(out, { turns: sender.turns })
  if (!opt.sandbox && 'rev' in out) afterApply(db, opt, home, sender, ev, out)
  return out
}
function checkpoint(db: Connection, opt: Command) {
  const ref = val({ ref: opt.arg }, 'ref')
  const [t, job] = reference(db, ref, '仅允许当前在途派工更新自己的检查点')
  const fields = parse<Record<string, unknown>>(opt.inputText ?? stdin.read())
  ensure(
    fields &&
      typeof fields === 'object' &&
      !Array.isArray(fields) &&
      Object.keys(fields).every((k) =>
        ['done', 'next', 'sideEffects', 'evidence', 'restartReady'].includes(k),
      ),
    '检查点字段不符',
  )
  const result = mutate(db, {
    ...fields,
    op: 'checkpoint',
    item: t.item,
    ref,
    job,
    version: t.version,
    rev: t.rev,
    event: uid(),
  })
  const signal = 'executionSignal' in result ? result.executionSignal : undefined
  return { saved: true, item: t.item, job, ...(nonempty(signal) ? { executionSignal: signal } : {}) }
}
function inspectLedger(db: Connection, opt: Command, board: FilePath) {
  switch (opt.action) {
    case 'import-native':
      return import_native(db, parse(opt.inputText ?? stdin.read()))
    case 'accounts':
      return accounts.status(db, rows(db))
    case 'stats':
      return statistics(rows(db), opt.arg ? int(opt.arg) : null, now())
    case 'checkpoint':
      return checkpoint(db, opt)
    case 'patrol': {
      const ts = Date.now(),
        alerts = recovery.due(db, rows(db), ts, !!opt.precheck)
      if (!opt.precheck) return { due: alerts, lastWake: projects.get(db, 'patrol-latest') }
      if (alerts.length)
        db.run("INSERT OR REPLACE INTO config VALUES('patrol-latest',?)", dump({ at: iso(ts), alerts }))
      db.commit()
      if (!alerts.length) throw new Exit(1)
      return { count: alerts.length }
    }
    case 'routes':
      return coord.routes(db)
    case 'history':
      return db
        .all('SELECT ts,data FROM events WHERE item=? ORDER BY rowid', int(opt.arg))
        .map((row) => ({ time: row.ts, event: parse<unknown>(row.data) }))
    case 'show':
    case 'handover': {
      const row = db.one('SELECT data FROM tickets WHERE id=?', int(opt.arg))
      if (!row) throw new ValueError('事项未登记', 'missing_request')
      const t = parse<LedgerTask>(row.data)
      const prior = evolution.carry(db, t)
      const out: Record<string, unknown> = opt.action === 'handover' ? recovery.handover(t) : { ...t }
      if (nonempty(prior)) out.priorDelivery = prior
      Object.assign(out, next_step(t))
      if (nonempty(out.graph)) out.graphStatus = preview(t).graph ?? null
      const joint = policy.joint(t)
      if (nonempty(joint)) out.joint = joint
      return out
    }
    case 'pending': {
      const data = rows(db),
        other = native_view(db, data)
      return {
        pending: data.filter((t) => t.synced !== t.rev).map(card),
        nativeOnly: other.map((r) => r.item),
      }
    }
    case 'list':
      return rows(db)
    default:
      return { board: String(board), count: rows(db).length }
  }
}
export function execute(opt: Command & { action: 'test-results' }): {
  item: number
  rev: number
  registered: boolean
  continuation?: ReturnType<typeof deliverNotice>
}
export function execute(opt: Command & { action: 'stats' }): ReturnType<typeof statistics>
export function execute(opt: Command): unknown
export function execute(opt: Command) {
  if (opt.action === 'strategy' || opt.action === 'compare') {
    const req = parse<Parameters<typeof policy.preview>[0] & Parameters<typeof policy.compare>[0]>(
      opt.inputText ?? stdin.read(),
    )
    print(dump(opt.action === 'strategy' ? policy.preview(req) : policy.compare(req)))
    return null
  }
  const home = opt.sandbox ?? joinPath(Path.home(), '.orca-rd')
  home.mkdir()
  if (['context', 'deliveries', 'related', 'environment', 'efficiency'].includes(opt.action)) {
    print(dump(lookup(opt, home, dispatch_context)))
    return null
  }
  const boardFile = joinPath(home, 'board-path.txt')
  let board = joinPath(home, 'rd-board.html')
  if (!opt.sandbox && boardFile.isFile()) {
    board = Path(boardFile.readText().trim())
    ensure(board.isAbsolute() && board.name === 'rd-board.html', '看板目标无效')
  }
  const db = new Connection(joinPath(home, 'state.sqlite'), { timeout: 10 })
  try {
    createLedgerTables(db)
    if (opt.action === 'apply') return applyRequest(db, opt, home)
    if (submission(opt.action)) {
      const posted = preflightSubmission(db, opt, opt.action)
      startWrite(db, posted)
      return submit(db, opt, home, posted)
    }
    startWrite(db)
    if (opt.action === 'account-clear') {
      const req = parse<{ confirmedOffline?: boolean }>(opt.inputText ?? stdin.read())
      ensure(req?.confirmedOffline === true, '请先核实专用测试账号确已离线')
      const data = rows(db),
        before = schedule.available(db, data)
      accounts.clear(db, val(req, 'account'), val(req, 'event'))
      const status = accounts.status(db, data),
        ready = schedule.available(db, data)
      const notices = schedule.notifications(db, before, ready)
      db.commit()
      wake(home, opt, notices)
      return { ...status, ready: [...new Set(ready.map((d) => d.item))], wake: notices }
    }
    if (opt.action === 'board') {
      const data = rows(db),
        other = native_view(db, data)
      render(data, board, other)
      db.commit()
      return { board: String(board), count: data.length, nativeOnly: other.length }
    }
    const result = inspectLedger(db, opt, board)
    db.commit()
    return result
  } finally {
    db.finish(false)
  }
}

export { ENGINEERS, PHASES, SPECIALISTS, QA, OPS } from './roles'
export { val, names, register_route, check_chat, key } from './fields'
export { now, dump, reset_check, save_proof } from './task-helpers'
export { engineer, route_failure } from './failure'
export { advance_batch, append_small } from './batches'
export { assignment, waits } from './assignment'
export { clear_wait } from './clear-wait'
export { next_step } from './next-step'
export { HOLD, CLOSED } from '../engine/queue-policy'
export { overlap } from '../engine/resource-policy'
export { rows, reference, statistics, lookup } from './queries'
export { apply } from './transition'
export { available } from './schedule'
export { fresh, card } from './task-card'
export { mutate } from './mutation'
export { import_native, native_view, render, ROOT } from './native-cards'
export { ensure as need } from './collections'
export { close_tree, dispatch_context } from './dispatch-context'
