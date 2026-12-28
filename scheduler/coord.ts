import * as R from './runtime'
import * as approval from './approval'
import * as delivery from './delivery'
import * as environments from './environments'
import * as evolution from './evolution'
import * as ledger from './ledger'
import * as manual_state from './manual_state'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as rd from './rd'
import * as schedule from './schedule'
import * as turn_cleanup from './turn_cleanup'

export const HOME: any = R.joinPath(R.Path.home(), '.orca-rd')
export const MANAGER: any = '研发总负责人'

export const cli = R.orca
export function verify_chat(exe: any, role: any, chat: any, item: any = null): any {
  let found: any, label: any, matches: any, tag: any
  found = cli(exe, 'bot', 'chats', '--bot', role)
  matches = Array.from(
    (function* (): Generator<any> {
      for (const c of R.items(R.at(found, 'chats'))) {
        if (
          !(R.equal(R.at(c, 'id'), chat) && !R.nonempty(R.get(c, 'home')) && !R.nonempty(R.get(c, 'closed')))
        )
          continue
        yield c
      }
    })(),
  )
  rd.need(
    R.equal(R.get(found, 'bot'), role) && R.len(matches) === 1,
    '未核实该岗位的独立在用聊天，保留原派工，禁止重复发送',
  )
  if (item !== null) {
    label = R.first(
      () => R.get(R.at(matches, 0), 'title'),
      () => '',
    )
    label = R.re.sub('^' + R.re.escape(MANAGER) + '\\s*[:：]\\s*', '', label)
    tag = R.re.match('^(?:执行\\s*)?#(\\d+)\\b', label)
    rd.need(
      R.nonempty(tag) && R.equal(R.int(R.at(tag, 1)), item),
      '首次派工须核实本单编号与岗位聊天标题，核对原消息，勿重发',
    )
  }
  return null
}

// Only read Orca outside the database write transaction.
export function preflight(exe: any, t: any, ev: any): any {
  let bots: any, chat: any, job: any, matches: any, retry: any, role: any, target: any

  if (R.at(ev, 'op') === 'reserve') {
    role = rd.val(ev, 'role')
    if (role === 'Worker') {
      return null
    }
    rd.need(R.has(rd.SPECIALISTS, role), '仅向团队在用岗位派工，评审和裁决由本单负责人负责')
    bots = R.at(cli(exe, 'bot', 'list'), 'bots')
    matches = Array.from(
      (function* (): Generator<any> {
        for (const b of R.items(bots)) {
          if (!R.equal(R.at(b, 'name'), role)) continue
          yield b
        }
      })(),
    )
    rd.need(
      !R.equal(role, MANAGER) && R.len(matches) === 1 && !R.nonempty(R.get(R.at(matches, 0), 'paused')),
      '请先核实本机唯一可用的岗位 Bot',
    )
    retry = R.get(R.get(t, 'handoffs', {}), role, {})
    target = R.first(
      () => R.get(ev, 'chat'),
      () => R.get(retry, 'chat'),
      () => R.get(R.get(t, 'chats', {}), role),
    )
    if (R.nonempty(target) && target !== 'new') {
      verify_chat(exe, role, R.str(R.UUID(R.removeprefix(target, 'orca_session_id:'))))
    }
  } else if (R.at(ev, 'op') === 'attach') {
    job = R.get(R.at(t, 'jobs'), rd.val(ev, 'job'))
    rd.need(R.nonempty(job) && !R.nonempty(R.get(job, 'ref')), '请先核实派工预留和已登记的回执')
    if (R.has(job, 'target')) {
      rd.need(R.nonempty(R.re.fullmatch('msg_[\\w-]+', rd.val(ev, 'ref'))), '需要原始 Bot 派工消息 ID')
      chat = R.str(R.UUID(R.removeprefix(rd.val(ev, 'chat'), 'orca_session_id:')))
      verify_chat(exe, R.at(job, 'role'), chat, R.at(job, 'target') === 'new' ? R.at(t, 'item') : null)
      return [R.at(job, 'role'), chat]
    }
  }
  return null
}

export function open_tab(exe: any, role: any, chat: any): any {
  let result: any
  result = { role: role, chat: chat, opened: false }
  try {
    cli(exe, 'bot', 'chats', 'open', chat, '--bot', role)
    result['opened'] = true
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    result['notice'] = '派工已登记，标签显示待核实。仅用 bot chats open 恢复显示，禁止重发任务'
  }
  return result
}

// Find the exact card across native pages, never substitute a similarly titled item.
export function manager_item(exe: any, t: any, include_closed: any = false): any {
  let args: any, cursor: any, matches: any, owner: any, page: any, seen: any

  args = ['bot', 'item', 'list', '--bot', MANAGER, '--chat', R.at(t, 'coordinatorChat'), '--limit', 100]
  if (R.nonempty(include_closed)) {
    args.push('--all')
  }
  owner = cursor = null
  seen = R.set()
  while (R.nonempty(true)) {
    page = cli(exe, ...R.items(args), ...R.items(R.nonempty(cursor) ? ['--cursor', cursor] : []))
    rd.need(
      R.equal(R.get(page, 'botName'), MANAGER) &&
        R.nonempty(R.get(page, 'botId')) &&
        R.has([null, R.at(page, 'botId')], owner),
      '未能核实原生主卡负责人',
    )
    owner = R.at(page, 'botId')
    matches = Array.from(
      (function* (): Generator<any> {
        for (const c of R.items(R.at(page, 'items'))) {
          if (!R.equal(R.at(c, 'number'), R.at(t, 'item'))) continue
          yield c
        }
      })(),
    )
    if (R.nonempty(matches)) {
      rd.need(
        R.len(matches) === 1 &&
          R.equal(R.at(R.at(R.at(matches, 0), 'owner'), 'botId'), owner) &&
          R.equal(
            R.get(
              R.first(
                () => R.get(R.at(matches, 0), 'chat'),
                () => ({}),
              ),
              'id',
            ),
            R.at(t, 'coordinatorChat'),
          ),
        '原生主卡聊天或负责人不符',
      )
      return R.at(matches, 0)
    }
    cursor = R.first(
      () => R.get(page, 'nextCursor'),
      () => R.get(page, 'cursor'),
    )
    rd.need(
      R.nonempty(cursor) && !R.has(seen, cursor),
      '未找到协调聊天的在途主卡或游标重复，交由原协调者核实',
    )
    R.add(seen, cursor)
  }
  return null
}

export function identity(exe: any): any {
  let chats: any, me: any
  chats = R.at(cli(exe, 'bot', 'chats', '--bot', MANAGER), 'chats')
  me = Array.from(
    (function* (): Generator<any> {
      for (const c of R.items(chats)) {
        if (!(R.nonempty(R.get(c, 'self')) && !R.nonempty(R.get(c, 'closed')))) continue
        yield c
      }
    })(),
  )
  rd.need(R.len(me) === 1, '需从本机研发总负责人自己的聊天使用，不能代入其他会话')
  return [
    R.at(me, 0),
    new Set<any>(
      (function* (): Generator<any> {
        for (const c of R.items(chats)) {
          if (!!R.nonempty(R.get(c, 'closed'))) continue
          yield R.at(c, 'id')
        }
      })(),
    ),
  ]
}

export function claim(db: any, k: any, parent: any, title: any): any {
  rd.need(R.bool(R.re.fullmatch('[\\w.-]{1,120}', k)), '受理号只含文字、数字、点、短横或下划线')
  return db.execute('INSERT OR IGNORE INTO config VALUES(?,?)', [
    'intake:' + k,
    rd.dump({ intakeId: k, parentChat: parent, title: title, created: rd.now() }),
  ]).rowcount
}

export function intake(db: any, k: any): any {
  let row: any
  row = db.execute('SELECT data FROM config WHERE name=?', ['intake:' + k]).fetchone()
  rd.need(R.nonempty(row), '未登记受理号')
  return R.json.loads(R.at(row, 0))
}

export function update(db: any, a: any): any {
  db.execute('UPDATE config SET data=? WHERE name=?', [rd.dump(a), 'intake:' + R.at(a, 'intakeId')])
  return null
}

export function routes(db: any, entry: any = null): any {
  let bound: any, data: any, out: any, pending: any
  data = rd.rows(db)
  out = Array.from(
    (function* (): Generator<any> {
      for (const t of R.items(data)) {
        if (!R.nonempty(R.get(t, 'coordinatorChat'))) continue
        yield R.union(
          R.record(
            (function* (): Generator<any> {
              for (const k of [
                'item',
                'title',
                'project',
                'projectId',
                'entryChat',
                'dependsOn',
                'stage',
                'priority',
                'version',
                'run',
                'coordinatorChat',
                'parentChat',
                'requestRef',
                'intakeId',
                'smallBatch',
                'workspaceWait',
              ]) {
                if (!R.has(t, k)) continue
                yield [k, R.at(t, k)]
              }
            })(),
          ),
          { active: R.len(R.at(t, 'jobs')), waiting: R.list(rd.waits(t)) },
        )
      }
    })(),
  )
  bound = new Set<any>(
    (function* (): Generator<any> {
      for (const t of R.items(data)) {
        yield R.get(t, 'intakeId')
      }
    })(),
  )
  pending = Array.from(
    (function* (): Generator<any> {
      for (const r of R.items(db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"))) {
        yield R.json.loads(R.at(r, 0))
      }
    })(),
  )
  function visible(r: any): any {
    return R.first(
      () => entry === null,
      () => R.has([R.get(r, 'coordinatorChat'), R.get(r, 'parentChat'), R.get(r, 'entryChat')], entry),
    )
  }

  return {
    routes: Array.from(
      (function* (): Generator<any> {
        for (const r of R.items(out)) {
          if (!R.nonempty(visible(r))) continue
          yield r
        }
      })(),
    ),
    starting: Array.from(
      (function* (): Generator<any> {
        for (const r of R.items(pending)) {
          if (!(!R.has(bound, R.at(r, 'intakeId')) && R.nonempty(visible(r)))) continue
          yield r
        }
      })(),
    ),
    ready: Array.from(
      (function* (): Generator<any> {
        for (const r of R.items(rd.available(db, data))) {
          if (!R.nonempty(visible(r))) continue
          yield r
        }
      })(),
    ),
    occupied: R.sum(
      (function* (): Generator<any> {
        for (const t of R.items(data)) {
          yield R.len(R.at(t, 'jobs'))
        }
      })(),
    ),
  }
}

export function mail(exe: any, chat: any, title: any, body: any, kind: any = 'handoff'): any {
  let folder: any, path: any
  {
    const _scope = R.scope(R.tempfile.TemporaryDirectory({ prefix: 'rd-message-' }))
    folder = _scope.value
    let _success = true
    try {
      path = R.joinPath(R.Path(folder), 'body.txt')
      path.write_text(body, { encoding: 'utf8' })
      return cli(
        exe,
        'orchestration',
        'send',
        '--type',
        kind,
        '--to',
        'bot:' + MANAGER,
        '--chat',
        chat,
        '--subject',
        title,
        '--body-file',
        path,
      )
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return null
}

export function start(exe: any, me: any, x: any, live: any = null): any {
  let body: any,
    chat: any,
    db: any,
    delta: any,
    follow: any,
    k: any,
    link: any,
    match: any,
    note: any,
    old: any,
    pid: any,
    receipt: any,
    title: any

  link = {}
  follow = null
  rd.val(x, 'title', 120)
  rd.val(x, 'brief', 6000)
  chat = R.at(me, 'id')
  k = rd.val(x, 'intakeId', 120)
  if (R.get(x, 'workType') === 'maintenance') {
    rd.need(!R.nonempty(R.get(x, 'nonProject')), 'Git 维护须指定已登记项目')
  }
  if (!R.nonempty(R.get(x, 'nonProject'))) {
    {
      const _scope = R.scope(ledger.transaction(HOME))
      db = _scope.value
      let _success = true
      try {
        if (R.nonempty(R.get(projects.config(db), 'projects'))) {
          match = projects.resolve(db, chat, { intent: 'new', projectId: R.get(x, 'projectId') })
          if (R.nonempty(R.get(match, 'clarify'))) {
            return match
          }
          pid = R.at(match, 'projectId')
          policy.route(x)
          if (R.nonempty(R.get(x, 'environment'))) {
            environments.select(db, pid, R.at(x, 'environment'))
          }
          old = projects.get(db, 'follow:' + k)
          if (R.nonempty(old)) {
            return { duplicate: true, check: old }
          }
          if (R.nonempty(projects.get(db, 'intake:' + k))) {
            return { duplicate: true, check: intake(db, k) }
          }
          follow = evolution.decide(db, pid, x, live, chat)
          if (R.nonempty(follow) && R.has(follow, 'link')) {
            link['relatedItem'] = R.at(follow, 'link')
            follow = null
          }
          if (R.nonempty(follow)) {
            if (!R.has(follow, 'continueItem') || R.at(follow, 'action') === 'here') {
              return follow
            }
            if (live === null || !R.has(live, R.at(follow, 'coordinatorChat'))) {
              return { checkRelated: [follow] }
            }
            if (R.get(x, 'source') === 'user') {
              projects.focus(db, chat, R.at(follow, 'continueItem'), 'user')
            }
            projects.put(db, 'follow:' + k, { ...follow, delivery: 'verify' })
          }
        }
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
  }
  if (R.nonempty(follow)) {
    title = rd.val(x, 'title', 120)
    note = rd.val(x, 'brief', 6000)
    delta = R.record(
      (function* (): Generator<any> {
        for (const k of ['materials', 'environment', 'workType', 'size', 'hasUI', 'independentRequired']) {
          if (!R.has(x, k)) continue
          yield [k, R.at(x, k)]
        }
      })(),
    )
    if (R.nonempty(delta)) {
      note = R.plus(note, '\n本轮参数 ' + rd.dump(delta))
    }
    body =
      '[RD-CONTINUE] 原事项 #' +
      R.str(R.at(follow, 'continueItem')) +
      ' v' +
      R.str(R.at(follow, 'version')) +
      '。核对本轮用户授权、原卡和实际版本。仅咨询直接答。已验收的交付需继续时先恢复原生卡，再用 reopen 调整本期范围。未完成的在原单追加或变更。禁止重建原单、另开 Run 或重放派工。按本次消息关联回执。\n' +
      note
    receipt = mail(exe, R.at(follow, 'coordinatorChat'), title, body)
    {
      const _scope = R.scope(ledger.transaction(HOME))
      db = _scope.value
      let _success = true
      try {
        projects.put(db, 'follow:' + k, { ...follow, delivery: 'sent', sentRef: R.get(receipt, 'messageId') })
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
    return { ...follow, sent: true, receipt: receipt }
  }
  return start_new(exe, me, { ...x, ...link })
}

export function start_new(exe: any, me: any, x: any): any {
  let a: any,
    binding: any,
    brief: any,
    db: any,
    ids: any,
    k: any,
    mine: any,
    msg: any,
    pending: any,
    pid: any,
    receipt: any,
    record: any,
    same: any,
    title: any
  k = rd.val(x, 'intakeId', 120)
  title = rd.val(x, 'title', 120)
  brief = rd.val(x, 'brief', 6000)
  {
    const _scope = R.scope(ledger.transaction(HOME))
    db = _scope.value
    let _success = true
    try {
      binding = {}
      if (R.nonempty(R.get(projects.config(db), 'projects')) && !R.nonempty(R.get(x, 'nonProject'))) {
        binding = projects.resolve(db, R.at(me, 'id'), { intent: 'new', projectId: R.get(x, 'projectId') })
        if (R.nonempty(R.get(binding, 'clarify'))) {
          return binding
        }
      }
      approval.policy(x)
      policy.route(x)
      if (R.get(x, 'mode') === 'report') {
        rd.val(x, 'scopeReason')
      }
      rd.need(
        !(R.nonempty(R.get(x, 'smallBatch')) && R.get(x, 'exposure') === 'high'),
        '高风险事项不参与合批',
      )
      if (R.nonempty(projects.get(db, 'intake:' + k))) {
        return { duplicate: true, check: intake(db, k) }
      }
      if (R.nonempty(R.get(x, 'smallBatch'))) {
        rd.need(
          R.at(x, 'smallBatch') === true &&
            R.nonempty(R.get(binding, 'projectId')) &&
            R.get(x, 'mode', 'delivery') === 'delivery',
          '合办须先核实项目和交付边界',
        )
        mine = routes(db, R.at(me, 'id'))
        pending = Array.from(
          (function* (): Generator<any> {
            for (const a of R.items(R.at(mine, 'starting'))) {
              if (
                !(
                  R.nonempty(R.get(a, 'smallBatch')) &&
                  R.equal(R.get(a, 'projectId'), R.at(binding, 'projectId'))
                )
              )
                continue
              yield R.at(a, 'intakeId')
            }
          })(),
        )
        if (R.nonempty(pending)) {
          return { pendingBatch: pending }
        }
        same = Array.from(
          (function* (): Generator<any> {
            for (const a of R.items(R.at(mine, 'routes'))) {
              if (
                !(
                  R.nonempty(R.get(a, 'smallBatch')) &&
                  R.equal(R.get(a, 'projectId'), R.at(binding, 'projectId')) &&
                  !R.has(rd.CLOSED, R.at(a, 'stage'))
                )
              )
                continue
              yield a
            }
          })(),
        )
        if (R.nonempty(same)) {
          return {
            checkBatch: Array.from(
              (function* (): Generator<any> {
                for (const a of R.items(same)) {
                  yield {
                    item: R.at(a, 'item'),
                    coordinatorChat: R.at(a, 'coordinatorChat'),
                    stage: R.at(a, 'stage'),
                  }
                }
              })(),
            ),
          }
        }
      }
      if (!R.nonempty(claim(db, k, R.at(me, 'id'), title))) {
        return { duplicate: true, check: intake(db, k) }
      }
      record = intake(db, k)
      R.update(record, binding, {
        delivery: 'verify',
        nonProject: R.get(x, 'nonProject') === true,
        smallBatch: R.get(x, 'smallBatch') === true,
      })
      record['planning'] = R.union(R.union(approval.options(x), policy.options(x)), intake_options(x))
      projects.put(db, 'intake:' + k, record)
      if (R.nonempty(R.get(binding, 'projectId')) && R.get(x, 'source') === 'user') {
        projects.put(db, 'focus:' + R.at(me, 'id'), { projectId: R.at(binding, 'projectId'), intakeId: k })
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  pid = R.get(binding, 'projectId', '非项目')
  msg =
    '[RD-COORD] 项目 ' +
    R.str(pid) +
    '。 受理号 ' +
    R.str(k) +
    '。你是同一研发总负责人的独立需求协调者。此消息已分流，不再转派给自己。已给项目 ID 时直接按 references/actions.md 的 coord.cjs init 示例登记，不重复 resolve、mine、projects。非项目按 routing.md。仅你维护本单主卡、Run、派工和复验。按 rd-orchestrator/references/actions.md 用 rd.cjs next 和 act dispatch 给真实岗位 Bot 的独立聊天发 question，要求岗位在本聊天用普通文字记录进展和结论，禁止用临时 Worker 顶替。在卡片评论写可见的阶段结论，首句给出实际答案和未完成项。无需向入口重复报接单。用户在此直接提问时正常回答。完成后按原消息 ID 回一条带原生事项链接和具体结果的摘要，重大异常、跨单冲突或必要决策可提前上报。用户目标和边界如下。\n' +
    brief
  if (R.get(x, 'mode') === 'report' && R.get(x, 'workType') === 'verify') {
    msg =
      msg +
      '\n本单为独立测试报告。直接用 actions.md 的选测快捷方式和 act report 收尾。已指定来源和编号则不要重新编写基础 cases 或重复派单。'
  }
  if (R.nonempty(R.get(record, 'smallBatch'))) {
    msg = msg + '\n同项目小项合办，统一计划、按岗分批提交和整批验收，保留逐项清单。'
  }
  if (R.get(x, 'workType') === 'maintenance') {
    msg =
      msg +
      '\n本地 Git 维护独立关联原卡。按 actions.md 维护示例 plan、workspace、dispatch、review、finish。不重开原需求，不改项目登记。'
  }
  if (R.nonempty(R.at(record, 'planning'))) {
    msg = R.plus(msg, '\n本单计划参数 ' + rd.dump(R.at(record, 'planning')))
    if (R.get(x, 'workType') !== 'maintenance') {
      msg = msg + '。按 approval-manager 在原卡处理。'
    }
  }
  receipt = mail(exe, 'new', title, msg)
  {
    const _scope = R.scope(ledger.transaction(HOME))
    db = _scope.value
    let _success = true
    try {
      a = intake(db, k)
      a['delivery'] = 'sent'
      ids = R.set(R.re.findall('\\bmsg_[\\w-]+', R.json.dumps(receipt)))
      if (R.len(ids) === 1) {
        a['sentRef'] = R.pop(ids)
      }
      update(db, a)
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return { intakeId: k, sent: true, receipt: receipt }
}

export function prepare(db: any, me: any, x: any): any {
  let a: any,
    chat: any,
    data: any,
    k: any,
    old: any,
    pid: any,
    raw: any,
    record: any,
    ref: any,
    _require: any,
    title: any
  chat = R.at(me, 'id')
  rd.need(!R.nonempty(R.at(me, 'home')), 'Home 只受理和汇总，请用 open 分流')
  k = rd.val(x, 'intakeId', 120)
  title = rd.val(x, 'title', 120)
  ref = R.get(x, 'requestRef')
  data = rd.rows(db)
  old = R.next(
    (function* (): Generator<any> {
      for (const t of R.items(data)) {
        if (!(R.equal(R.get(t, 'intakeId'), k) || R.equal(R.get(t, 'coordinatorChat'), chat))) continue
        yield t
      }
    })(),
    null,
  )
  if (R.nonempty(old)) {
    return { duplicate: true, item: R.at(old, 'item'), coordinatorChat: R.at(old, 'coordinatorChat') }
  }
  _require = rd.need
  _require(!R.nonempty(projects.get(db, 'entry:' + chat)), '项目入口只用 open')
  if (!R.nonempty(ref)) {
    claim(db, k, chat, title)
  }
  a = intake(db, k)
  if (R.nonempty(R.get(a, 'sentRef'))) {
    _require(R.equal(ref, R.at(a, 'sentRef')), '原交接消息不符')
  }
  if (
    R.nonempty(R.get(projects.config(db), 'projects')) &&
    !(R.nonempty(R.get(a, 'nonProject')) || (!R.nonempty(ref) && R.get(x, 'nonProject') === true))
  ) {
    pid = projects.match(
      db,
      R.first(
        () => R.get(x, 'projectId'),
        () => R.get(a, 'projectId'),
        () => R.at(x, 'project'),
      ),
    )
    _require(!R.nonempty(R.get(a, 'projectId')) || R.equal(R.at(a, 'projectId'), pid), '上游项目与本次不一致')
    _require(R.equal(projects.match(db, R.at(x, 'project')), pid), '项目名不一致')
    projects.registry(db, pid)
    a['projectId'] = pid
  }
  rd.need(R.equal(R.at(a, 'title'), title), '请沿用受理标题')
  if (R.nonempty(ref)) {
    rd.need(
      R.nonempty(R.re.fullmatch('msg_[\\w-]+', ref)) && !R.equal(R.at(a, 'parentChat'), chat),
      '需要原始协调消息 ID',
    )
    rd.need(!R.nonempty(R.get(a, 'requestRef')) || R.equal(ref, R.at(a, 'requestRef')), '原消息不一致')
  } else {
    rd.need(R.equal(R.at(a, 'parentChat'), chat), '该需求应在单独的接收会话中受理')
  }
  for ([raw] of R.items(db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"))) {
    record = R.json.loads(raw)
    rd.need(
      R.equal(R.at(record, 'intakeId'), k) ||
        (!R.equal(R.get(record, 'coordinatorChat'), chat) &&
          (!R.nonempty(ref) || !R.equal(R.get(record, 'requestRef'), ref))),
      '另有受理记录，先查 routes',
    )
  }
  rd.need(
    !R.nonempty(R.get(a, 'coordinatorChat')) || R.equal(R.at(a, 'coordinatorChat'), chat),
    '已由其他会话接手',
  )
  if (R.nonempty(R.get(a, 'coordinatorChat')) && !R.nonempty(R.get(x, 'existing'))) {
    return { duplicate: true, check: a }
  }
  a['coordinatorChat'] = chat
  if (R.nonempty(ref)) {
    a['requestRef'] = ref
  }
  update(db, a)
  return a
}

export function intake_options(x: any): any {
  if (R.has(x, 'topic')) {
    policy.safe(R.at(x, 'topic'), 96)
  }
  return R.record(
    (function* (): Generator<any> {
      for (const k of ['environment', 'topic', 'relatedItem', 'independentRequired', 'mode', 'scopeReason']) {
        if (!R.has(x, k)) continue
        yield [k, R.at(x, k)]
      }
    })(),
  )
}

export function init(exe: any, me: any, x: any): any {
  let a: any,
    configured: any,
    criteria: any,
    db: any,
    description: any,
    destination: any,
    done: any,
    e: any,
    extra: any,
    field: any,
    item: any,
    label: any,
    n: any,
    opts: any,
    out: any,
    priority: any,
    project: any,
    r: any,
    related: any,
    result: any,
    rid: any,
    run: any
  criteria = rd.names(x, 'criteria')
  project = rd.val(x, 'project')
  done = rd.val(x, 'doneMeans', 3000)
  priority = R.get(x, 'priority', 'P2')
  rd.need(R.has(['P0', 'P1', 'P2', 'P3'], priority), '无效优先级')
  extra = {}
  rd.need(R.has(['delivery', 'report'], R.get(x, 'mode', 'delivery')), 'mode 仅支持 delivery 或 report')
  if (R.get(x, 'mode', 'delivery') === 'report') {
    extra = { mode: 'report', scopeReason: rd.val(x, 'scopeReason') }
  }
  {
    const _scope = R.scope(ledger.transaction(HOME))
    db = _scope.value
    let _success = true
    try {
      a = prepare(db, me, x)
      configured = R.get(a, 'planning', {})
      opts = R.union(R.union(approval.options(x), policy.options(x)), intake_options(x))
      rd.need(
        R.all(
          (function* (): Generator<any> {
            for (const [k, v] of R.items(R.entries(opts))) {
              yield R.first(
                () => !R.has(configured, k),
                () => R.equal(v, R.at(configured, k)),
              )
            }
          })(),
        ),
        '入口分级和审批范围有变化，先核实原始受理',
      )
      R.update(extra, R.union(configured, opts))
      if (R.get(extra, 'mode') === 'report') {
        rd.val(extra, 'scopeReason')
      }
      if (R.nonempty(R.get(a, 'projectId')) && !R.nonempty(R.get(a, 'duplicate'))) {
        if (R.nonempty(R.get(extra, 'environment'))) {
          environments.select(db, R.at(a, 'projectId'), R.at(extra, 'environment'))
        }
        if (R.nonempty(R.get(extra, 'relatedItem'))) {
          related = R.get(projects.tickets(db), R.at(extra, 'relatedItem'))
          rd.need(
            R.nonempty(related) && R.equal(R.get(related, 'projectId'), R.at(a, 'projectId')),
            '原单项目不符',
          )
        }
      }
      for (field of ['checks', 'touches']) {
        if (R.has(x, field)) {
          extra[field] = R.at(x, field)
        }
      }
      policy.begin(
        { criteria: criteria },
        {
          ...extra,
          smallBatch: R.first(
            () => R.get(a, 'smallBatch'),
            () => R.get(x, 'smallBatch'),
          ),
        },
      )
      approval.policy({
        ...extra,
        smallBatch: R.first(
          () => R.get(a, 'smallBatch'),
          () => R.get(x, 'smallBatch'),
        ),
      })
      if (
        !R.nonempty(R.get(a, 'duplicate')) &&
        (R.nonempty(R.get(a, 'smallBatch')) || R.nonempty(R.get(x, 'smallBatch')))
      ) {
        rd.need(
          R.nonempty(R.get(a, 'projectId')) &&
            !R.nonempty(R.get(extra, 'mode')) &&
            R.get(x, 'smallBatch', true) === true,
          '合办须先核实项目和交付边界',
        )
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  if (R.nonempty(R.get(a, 'duplicate'))) {
    return a
  }
  if (R.nonempty(R.get(x, 'existing'))) {
    item = R.at(cli(exe, 'bot', 'item', 'show', R.int(R.at(x, 'existing'))), 'item')
  } else {
    destination = R.nonempty(R.get(a, 'requestRef')) ? '最初提出需求的聊天' : '当前聊天'
    description =
      R.str(project) +
      ' · ' +
      R.str(R.at(a, 'title')) +
      '\n\n进度和验收结论见本事项评论。最终答复回到' +
      R.str(destination) +
      '。'
    result = cli(
      exe,
      'bot',
      'item',
      'add',
      '--title',
      R.at(a, 'title'),
      '--description',
      description,
      '--done-means',
      done,
      '--status',
      'planned',
    )
    item = R.get(result, 'item', result)
  }
  rd.need(
    R.equal(R.get(R.get(item, 'chat', {}), 'id'), R.at(me, 'id')) &&
      R.equal(R.get(item, 'title'), R.at(a, 'title')) &&
      R.get(item, 'status') === 'planned',
    '请核对原生卡归属和状态，勿重建，核实后用 existing',
  )
  n = R.at(item, 'number')
  e = {
    op: 'new',
    item: n,
    event: 'intake-' + R.at(a, 'intakeId'),
    intakeId: R.at(a, 'intakeId'),
    coordinatorChat: R.at(me, 'id'),
    project: project,
    title: R.at(a, 'title'),
    priority: priority,
    criteria: criteria,
    ...extra,
  }
  if (R.nonempty(R.get(a, 'projectId'))) {
    R.update(e, { projectId: R.at(a, 'projectId') })
  }
  if (R.nonempty(R.get(a, 'smallBatch')) || R.get(x, 'smallBatch') === true) {
    R.update(e, { smallBatch: true })
  }
  if (R.nonempty(R.get(a, 'requestRef'))) {
    R.update(e, { parentChat: R.at(a, 'parentChat'), requestRef: R.at(a, 'requestRef') })
  }
  {
    const _scope = R.scope(ledger.transaction(HOME))
    db = _scope.value
    let _success = true
    try {
      out = rd.mutate(db, e, R.at(me, 'id'))
      if (R.nonempty(R.get(e, 'projectId')) && !R.nonempty(R.get(e, 'requestRef'))) {
        projects.focus(db, R.at(me, 'id'), n, 'user')
      } else if (
        R.nonempty(R.get(e, 'projectId')) &&
        R.equal(
          R.get(
            R.first(
              () => projects.get(db, 'focus:' + R.at(a, 'parentChat')),
              () => ({}),
            ),
            'intakeId',
          ),
          R.at(a, 'intakeId'),
        )
      ) {
        projects.focus(db, R.at(a, 'parentChat'), n, 'user')
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  run = cli(exe, 'orchestration', 'run-create', '--objective', '#' + R.str(n) + ' ' + R.at(a, 'title'))
  r = R.get(run, 'run', run)
  rid = R.isKind(r, 'str')
    ? r
    : R.first(
        () => R.get(r, 'runId'),
        () => R.get(r, 'id'),
      )
  if (!R.nonempty(rid) || !R.nonempty(R.startswith(R.str(rid), 'run_'))) {
    return { ...out, bindManually: run }
  }
  {
    const _scope = R.scope(ledger.transaction(HOME))
    db = _scope.value
    let _success = true
    try {
      out = rd.mutate(
        db,
        { op: 'bind', item: n, event: 'bind-' + R.str(n), version: 1, rev: R.at(out, 'rev'), run: rid },
        R.at(me, 'id'),
      )
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  result = { ...out, run: rid, coordinatorChat: R.at(me, 'id'), strategy: policy.route(extra) }
  if (
    R.nonempty(R.get(a, 'requestRef')) &&
    !R.nonempty(R.get(x, 'existing')) &&
    R.equal(R.get(me, 'title'), R.at(a, 'title'))
  ) {
    label = ('协作 #' + R.str(n) + ' · ' + R.str(R.at(a, 'title'))).slice(0, 80)
    try {
      cli(exe, 'chat', 'rename', '--session', R.at(me, 'id'), '--name', label)
      result['chatLabel'] = label
    } catch (_caught: any) {
      if (_caught instanceof R.Exit) throw _caught
      result['labelNotice'] = '协作标题未确认，事项已登记，无需重新建卡'
    }
  }
  return result
}

export function update_batch(exe: any, card: any, out: any, ev: any): any {
  let batch: any, changed: any, goal: any, label: any, msg: any, opts: any
  batch = R.at(out, 'batch')
  if (R.at(ev, 'op') === 'append') {
    label = R.at(out, 'placement') === 'current' ? '并入本批' : '排入下一批'
    changed = R.join('、', rd.names(ev, 'criteria'))
    msg = R.str(label) + ' · ' + R.str(changed) + '。' + R.str(R.at(ev, 'note'))
    rd.need(R.has(card, 'doneMeans'), '原生验收条件未读全，请核对原卡')
    goal = R.plus(
      R.rstrip(
        R.first(
          () => R.at(card, 'doneMeans'),
          () => '',
        ),
      ) + '\n新增验收项 · ',
      changed,
    )
    opts = ['--done-means', goal]
  } else {
    msg = '上一批已通过，开始第 ' + R.str(R.at(batch, 'passed') + 1) + ' 批。'
    opts = []
  }
  msg = R.plus(msg, '\n本批 · ' + R.join('、', R.at(batch, 'criteria')))
  if (R.nonempty(R.at(batch, 'nextBatch'))) {
    msg = R.plus(msg, '\n下一批 · ' + R.join('、', R.at(batch, 'nextBatch')))
  }
  cli(
    exe,
    'bot',
    'item',
    'set',
    R.at(out, 'item'),
    '--expected-version',
    R.at(card, 'version'),
    ...R.items(opts),
    '--comment',
    msg,
  )
  return '已更新原卡'
}

export function signal(exe: any, w: any): any {
  let chat: any, db: any, live: any, me: any, n: any
  n = R.at(w, 'item')
  chat = R.at(w, 'coordinatorChat')
  ;[me, live] = identity(exe)
  rd.need(R.has(live, chat) && !R.equal(chat, R.at(me, 'id')), '目标聊天不在线，先核实原事项')
  {
    const _scope = R.scope(ledger.transaction(HOME))
    db = _scope.value
    let _success = true
    try {
      if (!R.has(rd.available(db, rd.rows(db)), w)) {
        return '已变化，无需唤醒'
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  if (R.get(w, 'step') === 'workspace') {
    mail(
      exe,
      chat,
      '#' + R.str(n) + ' 主工作区可重查',
      '[RD-READY] #' +
        R.str(n) +
        ' v' +
        R.str(R.at(w, 'version')) +
        ' 核实 workspaceWait 后按原 mode 重试 workspace，成功后继续，不另开树。',
    )
    return '已通知'
  }
  if (R.get(w, 'step') === 'integrate') {
    mail(
      exe,
      chat,
      '#' + R.str(n) + ' 集成可重查',
      '[RD-READY] #' +
        R.str(n) +
        ' v' +
        R.str(R.at(w, 'version')) +
        ' 核对本单集成队列，仍符合条件才执行 integrate 和回归。无需回复通知者。',
    )
    return '已通知'
  }
  mail(
    exe,
    chat,
    '#' + R.str(n) + ' 等待资源可重查',
    '[RD-READY] #' +
      R.str(n) +
      ' v' +
      R.str(R.at(w, 'version')) +
      ' 的 ' +
      R.str(R.at(w, 'job')) +
      ' 可重查。仅按本会话原单 show 和 coord.cjs mine 核实等待项，按原资源重新 reserve，成功才派工。已在途、已结、暂停或版本变化则忽略。这是资源通知，不建单、不反馈给通知者。',
  )
  return '已通知'
}

export function transfer(db: any, me: any, live: any, x: any, card: any): any {
  let n: any, _new: any, old: any, t: any
  n = R.int(R.at(x, 'item'))
  t = R.at(projects.tickets(db), n)
  old = R.get(t, 'coordinatorChat')
  _new = R.at(me, 'id')
  rd.need(
    R.equal(old, R.get(x, 'previous')) &&
      !R.has(live, old) &&
      R.get(x, 'stopped') === true &&
      !R.nonempty(R.at(me, 'home')),
    '原协调者仍可用或未确认停止，请恢复原聊天',
  )
  rd.need(
    R.equal(R.at(card, 'number'), n) &&
      R.equal(R.at(R.at(card, 'chat'), 'id'), _new) &&
      R.equal(R.at(card, 'title'), R.at(t, 'title')) &&
      R.has(['in_progress', 'in-progress', 'waiting', 'planned'], R.at(card, 'status')) &&
      R.equal(R.at(card, 'version'), R.at(x, 'nativeVersion')),
    '原生卡归属未转移或版本不符，禁止新建替代卡或冒领',
  )
  rd.need(
    R.equal(R.at(t, 'rev'), R.at(x, 'rev')) &&
      R.equal(R.at(t, 'run'), R.at(x, 'run')) &&
      R.get(x, 'runVerified') === true &&
      !R.has(rd.CLOSED, R.at(t, 'stage')) &&
      !R.nonempty(projects.get(db, 'entry:' + _new)),
    'Run、协调权或版本不符',
  )
  rd.need(
    !R.any(
      (function* (): Generator<any> {
        for (const r of R.items(rd.rows(db))) {
          yield R.first(
            () => R.equal(_new, R.get(r, 'coordinatorChat')),
            () => R.has(R.get(r, 'usedChats', []), _new),
          )
        }
      })(),
    ),
    '需空闲独立会话',
  )
  R.setdefault(t, 'coordinatorHistory', []).push(old)
  if (R.equal(R.get(t, 'entryChat'), old)) {
    t['entryChat'] = _new
  }
  R.update(t, { coordinatorChat: _new, rev: R.at(t, 'rev') + 1, updated: rd.now() })
  db.execute('UPDATE tickets SET data=? WHERE id=?', [rd.dump(t), n])
  db.execute('INSERT INTO events VALUES(?,?,?,?)', [
    rd.val(x, 'event'),
    n,
    rd.now(),
    rd.dump({ op: 'transfer', previous: old, chat: _new }),
  ])
  rd.import_native(db, { botId: R.at(R.at(card, 'owner'), 'botId'), items: [card] })
  return { item: n, rev: R.at(t, 'rev'), review: '核对原 Run、在途和检查点后继续' }
}

export function main(args: any): any {
  let a: any,
    b: any,
    card: any,
    chat: any,
    closed: any,
    data: any,
    db: any,
    endings: any,
    followup: any,
    inspected: any,
    key: any,
    limit: any,
    live: any,
    me: any,
    missing: any,
    notice: any,
    out: any,
    own: any,
    pending: any,
    r: any,
    result: any,
    starters: any,
    targets: any,
    x: any
  if (args.action === 'projects') {
    const db = R.ledger(HOME)
    try {
      const configured = projects.config(db).projects ?? {}
      return Object.keys(configured).map((id) => delivery.inspect(projects.registry(db, id)))
    } finally {
      db.finish(false)
    }
  }
  ;[me, live] = identity(args.orca)
  if (args.action === 'here') {
    return { chat: R.at(me, 'id'), home: R.at(me, 'home') }
  }
  if (args.action === 'mine') {
    {
      const _scope = R.scope(ledger.transaction(HOME))
      db = _scope.value
      let _success = true
      try {
        chat = R.at(me, 'id')
        result = routes(db, chat)
        limit = R.get(schedule.policy(db), 'summaryLimit', 24)
        closed = Array.from(
          (function* (): Generator<any> {
            for (const r of R.items(R.at(result, 'routes'))) {
              if (!R.has(rd.CLOSED, R.at(r, 'stage'))) continue
              yield r
            }
          })(),
        )
        result['routes'] = R.plus(
          Array.from(
            (function* (): Generator<any> {
              for (const r of R.items(R.at(result, 'routes'))) {
                if (!!R.has(rd.CLOSED, R.at(r, 'stage'))) continue
                yield r
              }
            })(),
          ),
          R.sorted([closed], { key: (r: any) => -R.at(r, 'item') }).slice(0, limit),
        )
        if (R.len(closed) > limit) {
          result['moreClosed'] = { count: R.subtract(R.len(closed), limit), full: 'rd.cjs routes' }
        }
        return {
          ...result,
          chat: chat,
          home: R.at(me, 'home'),
          projectId: projects.get(db, 'entry:' + chat),
          focus: projects.get(db, 'focus:' + chat),
        }
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
  }
  if (args.action === 'reconcile') {
    endings = manual_state.check(HOME)
    inspected = turn_cleanup.inspect(HOME, args.orca, true)
    {
      const _scope = R.scope(ledger.transaction(HOME))
      db = _scope.value
      let _success = true
      try {
        pending = schedule.reconcile(db)
        data = rd.rows(db)
        missing = Array.from(
          (function* (): Generator<any> {
            for (const t of R.items(data)) {
              for (const [j, v] of R.items(R.entries(R.at(t, 'jobs')))) {
                if (!!R.nonempty(R.at(v, 'ref'))) continue
                yield { item: R.at(t, 'item'), job: j }
              }
            }
          })(),
        )
        own = Array.from(
          (function* (): Generator<any> {
            for (const t of R.items(data)) {
              if (!R.equal(R.get(t, 'coordinatorChat'), R.at(me, 'id'))) continue
              yield t
            }
          })(),
        )
        followup = Array.from(
          (function* (): Generator<any> {
            for (const t of R.items(own)) {
              yield {
                item: R.at(t, 'item'),
                stage: R.at(t, 'stage'),
                status: R.get(schedule.native(db, R.at(t, 'item')), 'status'),
                needsRun: !R.nonempty(R.at(t, 'run')),
                cleanup: delivery.pending_tree(t),
              }
            }
          })(),
        )
        starters = R.at(routes(db, R.at(me, 'id')), 'starting')
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
    for (notice of R.items(pending)) {
      if (
        R.at(notice, 'status') === 'pending' &&
        !R.equal(R.at(R.at(notice, 'target'), 'coordinatorChat'), R.at(me, 'id'))
      ) {
        notice['delivery'] = schedule.deliver(HOME, args.orca, R.at(notice, 'target'))
      }
    }
    return {
      wakes: pending,
      unattached: missing,
      followup: followup,
      starting: starters,
      turns: inspected,
      manualReleased: R.at(endings, 'released'),
      manualHeld: R.at(endings, 'held'),
    }
  }
  x = R.json.loads(R.decode(R.sys.stdin.bytes(), 'utf-8-sig'))
  if (args.action === 'init') {
    return init(args.orca, me, x)
  }
  if (R.has(['project', 'focus', 'resolve', 'review'], args.action)) {
    {
      const _scope = R.scope(ledger.transaction(HOME))
      db = _scope.value
      let _success = true
      try {
        if (args.action === 'project') {
          rd.need(!R.nonempty(R.at(me, 'home')) && R.has(x, 'projectId'), 'Home 保持全局，解绑显式传 null')
          return projects.bind(db, R.at(me, 'id'), R.at(x, 'projectId'))
        }
        if (args.action === 'focus') {
          return projects.focus(db, R.at(me, 'id'), R.at(x, 'item'), R.at(x, 'source'))
        }
        if (args.action === 'review') {
          key = 'wake:' + rd.val(x, 'id')
          r = projects.get(db, key)
          rd.need(
            R.nonempty(r) &&
              R.at(r, 'status') === 'verify' &&
              R.get(x, 'confirmedAbsent') === true &&
              R.has(live, R.at(R.at(r, 'target'), 'coordinatorChat')) &&
              !R.equal(R.at(R.at(r, 'target'), 'coordinatorChat'), R.at(me, 'id')),
            '请先核实未送达及收件人',
          )
          r['status'] = 'pending'
          projects.put(db, key, r)
          return { pending: R.at(r, 'id') }
        }
        return projects.resolve(db, R.at(me, 'id'), x)
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
  }
  if (args.action === 'recover') {
    card = R.at(cli(args.orca, 'bot', 'item', 'show', R.int(R.at(x, 'item'))), 'item')
    {
      const _scope = R.scope(ledger.transaction(HOME))
      db = _scope.value
      let _success = true
      try {
        return transfer(db, me, live, x, card)
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
  }
  out = []
  if (R.isKind(x, 'list') && R.len(x) > 1) {
    x = Array.from(
      (function* (): Generator<any> {
        for (const a of R.items(x)) {
          yield { ...a, source: 'batch' }
        }
      })(),
    )
    {
      const _scope = R.scope(ledger.transaction(HOME))
      db = _scope.value
      let _success = true
      try {
        targets = Array.from(
          (function* (): Generator<any> {
            for (const a of R.items(x)) {
              yield projects.resolve(db, R.at(me, 'id'), { intent: 'new', projectId: R.get(a, 'projectId') })
            }
          })(),
        )
        for ([a, b] of R.items(R.zip(x, targets))) {
          if (R.nonempty(R.get(b, 'projectId'))) {
            a['projectId'] = R.at(b, 'projectId')
          }
        }
        projects.put(db, 'focus:' + R.at(me, 'id'), null)
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
  }
  for (a of R.items(R.isKind(x, 'list') ? x : [x])) {
    try {
      out.push(start(args.orca, me, a, live))
    } catch (_caught: any) {
      if (_caught instanceof R.Exit) throw _caught
      const e = _caught
      out.push({ error: R.str(e) })
    }
  }
  return out
}
