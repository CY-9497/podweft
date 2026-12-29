import * as R from './runtime'
import * as account_pool from './account_pool'
import * as action_errors from './action_errors'
import * as approval from './approval'
import * as coord from './coord'
import * as evolution from './evolution'
import * as manual_state from './manual_state'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as recovery from './recovery'
import * as schedule from './schedule'
import * as task_graph from './task_graph'
import * as turn_cleanup from './turn_cleanup'
import { ENGINEERS, QA } from './roles'
import { val } from './fields'
import { now, dump } from './task-helpers'
import { next_step } from './next-step'
import { rows, reference, statistics, lookup } from './queries'
import { available } from './schedule'
import { card } from './task-card'
import { mutate } from './mutation'
import { import_native, native_view, render } from './native-cards'
import { ensure } from './collections'
import { deliverNotice } from './notices'
import { eventInput, testInput } from './inputs'
import type { Command } from './commands'
import { dispatch_context, close_tree } from './dispatch-context'
export function execute(opt: Command) {
  let active: any,
    actor: any,
    alerts: any,
    before: any,
    board: any,
    counter: any,
    current: any,
    data: any,
    db: any,
    e: any,
    ev: any,
    event: any,
    event_result: any,
    fields: any,
    home: any,
    j: any,
    job: any,
    k: any,
    latest: any,
    live_card: any,
    match: any,
    me: any,
    mine: any,
    other: any,
    out: any,
    prior: any,
    raw: any,
    ready: any,
    reclaimed: any,
    recorded: any,
    ref: any,
    req: any,
    roles: any,
    signal: any,
    t: any,
    tab: any,
    ticket: any,
    ts: any,
    w: any
  if (R.has(['strategy', 'compare'], opt.action)) {
    req = R.json.loads(R.lstrip(R.sys.stdin.read(), '﻿'))
    R.print(dump(opt.action === 'strategy' ? policy.preview(req) : policy.compare(req)))
    return null
  }
  home = R.first(
    () => opt.sandbox,
    () => R.joinPath(R.Path.home(), '.orca-rd'),
  )
  home.mkdir({ parents: true, exist_ok: true })
  if (['context', 'deliveries', 'related', 'environment', 'efficiency'].includes(opt.action)) {
    R.print(dump(lookup(opt, home, dispatch_context)))
    return null
  }
  board = R.joinPath(home, 'rd-board.html')
  if (!R.nonempty(opt.sandbox) && R.nonempty(R.joinPath(home, 'board-path.txt').is_file())) {
    board = R.Path(R.strip(R.joinPath(home, 'board-path.txt').read_text({ encoding: 'utf-8-sig' })))
    ensure(R.nonempty(board.is_absolute()) && board.name === 'rd-board.html', '看板目标无效')
  }
  {
    const _scope = R.scope(
      R.contextlib.closing(R.sqlite3.connect(R.joinPath(home, 'state.sqlite'), { timeout: 10 })),
    )
    db = _scope.value
    let _success = true
    try {
      db.execute('CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY,data TEXT NOT NULL)')
      db.execute('CREATE TABLE IF NOT EXISTS events (token TEXT PRIMARY KEY,item INTEGER,ts TEXT,data TEXT)')
      db.execute('CREATE TABLE IF NOT EXISTS native (id INTEGER PRIMARY KEY,data TEXT,version INTEGER)')
      db.execute('CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY,data TEXT)')
      actor = null
      tab = null
      live_card = null
      if (R.has(['observe', 'commit', 'test-plan', 'test-results'], opt.action)) {
        ref = val({ ref: opt.arg }, 'ref')
        event = R.json.loads(R.lstrip(R.sys.stdin.read(), '﻿'))
        if (opt.action === 'commit') {
          ensure(
            !R.nonempty(opt.sandbox) &&
              R.isKind(event, 'dict') &&
              R.equal(R.set(event), new Set<any>(['files', 'message'])),
            '开发岗提交仅传 files 和 message',
          )
        } else if (R.has(['test-plan', 'test-results'], opt.action)) {
          ensure(!R.nonempty(opt.sandbox) && R.isKind(event, 'dict'), '测试用例须提交 JSON 对象')
          event = opt.action === 'test-plan' ? { plan: event } : { receipt: testInput(event) }
        } else {
          ensure(R.equal(R.set(event), new Set<any>(['runtime', 'point'])), '只接受本轮 runtime 和 point')
        }
        ;[ticket, job] = reference(db, ref, '请核实本次派工已绑定且仍在执行')
        if (!R.nonempty(opt.sandbox)) {
          if (R.has(['commit', 'test-plan', 'test-results'], opt.action)) {
            j = R.at(R.at(ticket, 'jobs'), job)
            roles = opt.action === 'commit' ? ENGINEERS : new Set<any>([QA])
            ensure(R.has(roles, R.at(j, 'role')) && R.nonempty(R.get(j, 'chat')), '仅对应的在途岗位可提交')
            active = coord.cli(opt.orca, 'bot', 'chats', '--bot', R.at(j, 'role'))
            mine = Array.from(
              (function* (): Generator<any> {
                for (const row of R.items(R.at(active, 'chats'))) {
                  if (
                    !(
                      R.nonempty(R.get(row, 'self')) &&
                      !R.nonempty(R.get(row, 'home')) &&
                      !R.nonempty(R.get(row, 'closed'))
                    )
                  )
                    continue
                  yield row
                }
              })(),
            )
            ensure(
              R.equal(R.get(active, 'bot'), R.at(j, 'role')) &&
                R.len(mine) === 1 &&
                R.equal(R.at(R.at(mine, 0), 'id'), R.at(j, 'chat')),
              '提交人须为本次派工的原岗位子会话',
            )
            actor = R.at(R.at(mine, 0), 'id')
          }
          live_card = coord.manager_item(opt.orca, ticket)
        }
      }
      reclaimed = []
      if (opt.action === 'apply') {
        raw = R.nonempty(opt.arg) && opt.arg !== '-' ? opt.arg : R.sys.stdin.read()
        ev = eventInput(R.json.loads(R.lstrip(raw, '﻿')))
        ensure(
          !R.isKind(ev, 'dict') || !R.has(['commit', 'test-plan', 'test-results'], R.get(ev, 'op')),
          '请由原岗位使用 rd.cjs commit 或 test-plan <ref>',
        )
        if (
          R.isKind(ev, 'dict') &&
          R.get(ev, 'op') !== 'checkpoint' &&
          (R.nonempty(R.get(ev, 'coordinatorChat')) ||
            R.nonempty(
              db
                .execute(
                  "SELECT 1 FROM tickets WHERE id=? AND json_extract(data,'$.coordinatorChat') IS NOT NULL",
                  [R.get(ev, 'item')],
                )
                .fetchone(),
            ))
        ) {
          ensure(!R.nonempty(opt.sandbox), '路由模拟使用离线测试，不访问 Orca')

          me = R.at(coord.identity(opt.orca), 0)
          actor = R.at(me, 'id')
          if (R.has(['reserve', 'attach'], R.at(ev, 'op'))) {
            ensure(!R.nonempty(R.get(me, 'home')), '主派工仅由本单协调子会话直达岗位子会话，Home 不派工')
          }
          if (
            R.has(['reserve', 'attach'], R.at(ev, 'op')) &&
            !R.nonempty(db.execute('SELECT 1 FROM events WHERE token=?', [R.get(ev, 'event')]).fetchone())
          ) {
            current = R.at(projects.tickets(db), R.at(ev, 'item'))
            ensure(R.equal(R.at(current, 'coordinatorChat'), actor), '非本单协调会话')
            tab = coord.preflight(opt.orca, current, ev)
          }
          if (
            R.has(
              [
                'reconcile-report',
                'reconcile-history',
                'new',
                'graph',
                'ops-review',
                'ops-take',
                'ops-result',
                'ops-drop',
                'review',
                'change',
                'repair-review',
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
              ],
              R.at(ev, 'op'),
            )
          ) {
            live_card = R.at(coord.cli(opt.orca, 'bot', 'item', 'show', R.at(ev, 'item')), 'item')
            ensure(
              R.equal(R.at(R.at(live_card, 'chat'), 'id'), actor) &&
                R.equal(R.at(live_card, 'number'), R.at(ev, 'item')),
              '原生卡已切换归属',
            )
            if (R.at(ev, 'op') === 'new' && R.nonempty(R.get(projects.config(db), 'projects'))) {
              ensure(
                R.nonempty(R.get(ev, 'projectId')) || R.get(ev, 'nonProject') === true,
                '新项目须经 coord.cjs init 受理',
              )
            }
          }
          if (
            R.at(ev, 'op') === 'reserve' &&
            tab === null &&
            R.nonempty(live_card) &&
            R.equal(actor, R.at(R.at(live_card, 'chat'), 'id'))
          ) {
            reclaimed = turn_cleanup.inspect(home, opt.orca, true, undefined, true)
          }
          if (R.at(ev, 'op') === 'workspace' && R.has(['read', 'write'], R.get(ev, 'mode'))) {
            current = R.get(projects.tickets(db), R.at(ev, 'item'), {})
            if (
              R.nonempty(R.get(current, 'projectId')) &&
              R.equal(actor, R.get(current, 'coordinatorChat'))
            ) {
              manual_state.check(
                home,
                undefined,
                undefined,
                R.at(current, 'projectId'),
                undefined,
                R.at(ev, 'item'),
              )
            }
          }
        }
      }
      db.execute('BEGIN IMMEDIATE')
      if (R.nonempty(live_card)) {
        import_native(db, { botId: R.at(R.at(live_card, 'owner'), 'botId'), items: [live_card] })
        db.commit()
        db.execute('BEGIN IMMEDIATE')
      }
      if (opt.action === 'import-native') {
        out = import_native(db, R.json.load(R.sys.stdin))
      } else if (R.has(['accounts', 'account-clear'], opt.action)) {
        if (opt.action === 'account-clear') {
          req = R.json.load(R.sys.stdin)
          ensure(
            R.isKind(req, 'dict') && R.get(req, 'confirmedOffline') === true,
            '请先核实专用测试账号确已离线',
          )
          before = available(db, rows(db))
          account_pool.clear(db, val(req, 'account'), val(req, 'event'))
        }
        out = account_pool.status(db, rows(db))
        if (opt.action === 'account-clear') {
          ready = available(db, rows(db))
          out['ready'] = R.list(
            R.unique(
              (function* (): Generator<any> {
                for (const a of R.items(ready)) {
                  yield R.at(a, 'item')
                }
              })(),
            ),
          )
          out['wake'] = schedule.notifications(db, before, ready)
        }
      } else if (R.has(['observe', 'commit', 'test-plan', 'test-results'], opt.action)) {
        t = R.at(projects.tickets(db), R.at(ticket, 'item'))
        ensure(
          R.nonempty(R.get(t, 'coordinatorChat')) && R.equal(R.at(t, 'version'), R.at(ticket, 'version')),
          '重新核实派工',
        )
        e = {
          ...event,
          op: opt.action,
          item: R.at(t, 'item'),
          event: R.uuid4().hex,
          job: job,
          ref: ref,
          version: R.at(t, 'version'),
          rev: R.at(t, 'rev'),
        }
        if (opt.action === 'test-results') {
          const previous = t.jobs?.[job]
          const sameReceipt =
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
            R.equal(previous.receipt, e.receipt)
          // A lost response may cause the tester to submit the same report
          // again. The existing notice owns delivery and the original revision.
          const result = sameReceipt ? t : mutate(db, e, actor)
          out = { item: t.item, rev: R.at(result, 'rev'), registered: true }
        } else if (opt.action === 'test-plan') {
          out = mutate(db, e, actor)
          recorded = R.at(projects.tickets(db), R.at(t, 'item'))
          out = {
            item: R.at(t, 'item'),
            rev: R.at(out, 'rev'),
            file: R.at(R.at(recorded, 'casePlan'), 'file'),
            cases: R.list(R.at(recorded, 'cases')),
          }
        } else if (opt.action === 'commit') {
          ensure(
            R.equal(R.at(t, 'coordinatorChat'), R.at(ticket, 'coordinatorChat')),
            '负责人已变更，请重新核实',
          )
          out = mutate(db, e, actor)
          out = {
            item: R.at(t, 'item'),
            job: job,
            head: R.at(R.at(out, 'workspace'), 'head'),
            rev: R.at(out, 'rev'),
          }
        } else {
          out = mutate(db, e, undefined, ref)
          out = {
            item: R.at(t, 'item'),
            job: job,
            point: R.at(e, 'point'),
            rev: R.at(out, 'rev'),
            recorded: true,
          }
        }
      } else if (opt.action === 'stats') {
        out = statistics(rows(db), opt.arg ? R.int(opt.arg) : null, now())
      } else if (opt.action === 'checkpoint') {
        ref = val({ ref: opt.arg }, 'ref')
        ;[t, k] = reference(db, ref, '仅允许当前在途派工更新自己的检查点')
        fields = R.json.loads(R.lstrip(R.sys.stdin.read(), '﻿'))
        ensure(
          R.isKind(fields, 'dict') &&
            R.within(
              R.set(fields),
              new Set<any>(['done', 'next', 'sideEffects', 'evidence', 'restartReady']),
            ),
          '检查点字段不符',
        )

        event_result = mutate(db, {
          ...fields,
          op: 'checkpoint',
          item: R.at(t, 'item'),
          job: k,
          ref: ref,
          version: R.at(t, 'version'),
          rev: R.at(t, 'rev'),
          event: R.uuid4().hex,
        })
        out = { saved: true, item: R.at(t, 'item'), job: k }
        if (R.nonempty(R.get(event_result, 'executionSignal'))) {
          out['executionSignal'] = R.at(event_result, 'executionSignal')
        }
      } else if (opt.action === 'patrol') {
        data = rows(db)
        ts = R.dt.datetime.now(R.dt.timezone.utc)
        if (R.nonempty(opt.precheck)) {
          alerts = recovery.due(db, data, ts, true)
          if (R.nonempty(alerts)) {
            db.execute("INSERT OR REPLACE INTO config VALUES('patrol-latest',?)", [
              dump({ at: ts.isoformat(), alerts: alerts }),
            ])
          }
          db.commit()
          if (!R.nonempty(alerts)) {
            R.sys.exit(1)
          }
          out = { count: R.len(alerts) }
        } else {
          latest = db.execute("SELECT data FROM config WHERE name='patrol-latest'").fetchone()
          out = {
            due: recovery.due(db, data, ts),
            lastWake: R.nonempty(latest) ? R.json.loads(R.at(latest, 0)) : null,
          }
        }
      } else if (opt.action === 'apply') {
        current = R.get(projects.tickets(db), R.get(ev, 'item'))
        counter = action_errors.check(db, current, ev, actor)
        try {
          out = mutate(db, ev, actor)
        } catch (_caught: any) {
          if (_caught instanceof R.Exit) throw _caught
          const err = _caught
          db.rollback()
          if (R.nonempty(counter)) {
            db.execute('BEGIN IMMEDIATE')
            signal = action_errors.record(db, counter, current, err)
            db.commit()
            if (R.nonempty(signal)) {
              throw new R.ValueError(R.plus(signal + ' ', R.str(err)))
            }
          }
          throw _caught
        }
        if (R.nonempty(reclaimed)) {
          out['turns'] = reclaimed
        }
      } else if (opt.action === 'routes') {
        out = coord.routes(db)
      } else if (opt.action === 'history') {
        out = Array.from(
          (function* (): Generator<any> {
            for (const [a, b] of R.items(
              db.execute('SELECT ts,data FROM events WHERE item=? ORDER BY rowid', [R.int(opt.arg)]),
            )) {
              yield { time: a, event: R.json.loads(b) }
            }
          })(),
        )
      } else if (R.has(['show', 'handover'], opt.action)) {
        match = db.execute('SELECT data FROM tickets WHERE id=?', [R.int(opt.arg)]).fetchone()
        ensure(R.nonempty(match), '事项未登记')
        out = R.json.loads(R.at(match, 0))
        prior = evolution.carry(db, out)
        if (opt.action === 'handover') {
          out = recovery.handover(out)
        }
        if (R.nonempty(prior)) {
          out['priorDelivery'] = prior
        }
        R.update(out, next_step(out))
        if (R.nonempty(R.get(out, 'graph'))) {
          out['graphStatus'] = R.get(task_graph.preview(out), 'graph')
        }
        if (R.nonempty(policy.joint(out))) {
          out['joint'] = policy.joint(out)
        }
      } else if (opt.action === 'pending') {
        data = rows(db)
        other = native_view(db, data)
        out = {
          pending: Array.from(
            (function* (): Generator<any> {
              for (const t of R.items(data)) {
                if (!!R.equal(R.at(t, 'synced'), R.at(t, 'rev'))) continue
                yield card(t)
              }
            })(),
          ),
          nativeOnly: Array.from(
            (function* (): Generator<any> {
              for (const r of R.items(other)) {
                yield R.at(r, 'item')
              }
            })(),
          ),
        }
      } else if (opt.action === 'list') {
        out = rows(db)
      } else {
        out = { board: R.str(board), count: R.len(rows(db)) }
      }
      db.commit()
      // Notify only after the receipt is durable, in the authenticated caller's
      // CLI session. A background worker must never impersonate a role.
      if (
        !opt.sandbox &&
        actor &&
        (opt.action === 'test-results' || (opt.action === 'apply' && out?.resumeJob))
      ) {
        const qa = opt.action === 'test-results'
        out.continuation = deliverNotice(
          String(R.joinPath(home, 'state.sqlite')),
          out.item,
          qa ? job : out.resumeJob,
          qa ? ref : ev.ref,
          qa ? 'results' : 'restart',
          actor,
          (...args) => coord.cli(opt.orca, ...args),
          qa ? undefined : (current) => coord.manager_item(opt.orca, current, true),
        )
        delete out.resumeJob
      }
      if (opt.action === 'apply' && !R.nonempty(R.get(out, 'duplicate')) && !R.nonempty(opt.sandbox)) {
        if (R.at(ev, 'op') === 'sync' && R.get(out, 'nextAction') === 'cleanup' && R.nonempty(live_card)) {
          try {
            db.execute('BEGIN IMMEDIATE')
            current = R.at(projects.tickets(db), R.at(ev, 'item'))
            ensure(
              R.equal(R.at(current, 'coordinatorChat'), actor) &&
                R.equal(R.at(current, 'rev'), R.at(out, 'rev')),
              '待回收任务已变更',
            )
            close_tree(db, current)
            db.commit()
            R.pop(out, 'nextAction')
            R.update(out, { cleaned: true, workspace: R.at(current, 'workspace') })
          } catch (_caught: any) {
            if (_caught instanceof R.Exit) throw _caught
            const err = _caught
            db.rollback()
            out['cleanupNotice'] = '已结单，回收需核实。' + R.str(err).slice(0, 200)
          }
        }
        if (
          R.nonempty(live_card) &&
          (R.nonempty(R.get(out, 'approval')) ||
            R.at(ev, 'op') === 'answer' ||
            R.nonempty(R.get(out, 'scopeUpdate')))
        ) {
          try {
            if (R.nonempty(R.get(out, 'approval'))) {
              approval.ask(
                coord.cli,
                opt.orca,
                R.at(ev, 'item'),
                R.at(out, 'approval'),
                R.at(live_card, 'version'),
              )
              out['cardUpdate'] = '已提交原生待确认'
            } else if (
              R.get(ev, 'choice') !== 'hold' &&
              R.has(['in-progress', 'planned', 'canceled'], R.at(R.at(out, 'board'), 'status'))
            ) {
              approval.update(coord.cli, opt.orca, live_card, out)
              out['cardUpdate'] = '已记录审批结论'
            }
          } catch (_caught: any) {
            if (_caught instanceof R.Exit) throw _caught
            const err = _caught
            out['cardNotice'] = '本地已保存，核对原生卡后仅补缺，勿重复执行。' + R.str(err).slice(0, 160)
          }
        }
        if (
          R.nonempty(live_card) &&
          R.nonempty(R.get(out, 'batch')) &&
          (R.at(ev, 'op') === 'append' || R.get(out, 'nextAction') === 'plan')
        ) {
          try {
            out['cardUpdate'] = coord.update_batch(opt.orca, live_card, out, ev)
          } catch (_caught: any) {
            if (_caught instanceof R.Exit) throw _caught
            const err = _caught
            out['cardNotice'] = '本地已记录，核实原生卡后仅补缺，不重复追加。' + R.str(err).slice(0, 160)
          }
        }
      }
      if (R.nonempty(tab) && !R.nonempty(R.get(out, 'duplicate'))) {
        out['tab'] = coord.open_tab(opt.orca, tab[0], tab[1])
      }
      if (
        R.has(['apply', 'account-clear'], opt.action) &&
        !R.nonempty(opt.sandbox) &&
        R.nonempty(R.get(out, 'wake'))
      ) {
        for (w of R.items(R.at(out, 'wake'))) {
          try {
            w['delivery'] = schedule.deliver(home, opt.orca, w)
          } catch (_caught: any) {
            if (_caught instanceof R.Exit) throw _caught
            const err = _caught
            w['delivery'] = '原操作已保存，通知结果待核实，勿重发原操作 ' + R.str(err).slice(0, 350)
          }
        }
      }
      if (opt.action === 'board') {
        db.execute('BEGIN IMMEDIATE')
        data = rows(db)
        other = native_view(db, data)
        render(data, board, other)
        out['nativeOnly'] = R.len(other)
        db.commit()
      }
      return out
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return null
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
