import { health, decision } from '../engine/health'
import * as R from './runtime'
import * as coord from './coord'
import * as projects from './projects'
import * as rd from './rd'
import * as schedule from './schedule'

export const OUTCOMES: any = ['continued', 'running', 'waiting', 'blocked', 'done']
export const PREFIX: any = 'recovery-notice:'
function ledger(write = false) {
  return R.ledger(coord.HOME, write)
}
export function inventory(exe: any): any {
  let args: any, card: any, cards: any, cursor: any, n: any, owner: any, page: any, seen: any
  args = ['bot', 'item', 'list', '--bot', coord.MANAGER, '--all', '--limit', '100']
  cards = {}
  seen = R.set()
  owner = null
  cursor = null
  while (R.nonempty(true)) {
    page = coord.cli(exe, ...R.items(args), ...R.items(R.nonempty(cursor) ? ['--cursor', cursor] : []))
    rd.need(
      R.equal(R.at(page, 'botName'), coord.MANAGER) &&
        R.nonempty(R.at(page, 'botId')) &&
        (!R.nonempty(owner) || R.equal(owner, R.at(page, 'botId'))),
      '负责人身份发生变化',
    )
    owner = R.at(page, 'botId')
    for (card of R.items(R.at(page, 'items'))) {
      n = R.at(card, 'number')
      rd.need(R.isKind(n, 'int') && n > 0 && !R.has(cards, n), '分页存在重复或无效事项，请重新只读核对')
      cards[n] = card
    }
    cursor = R.first(
      () => R.get(page, 'nextCursor'),
      () => R.get(page, 'cursor'),
    )
    if (!R.nonempty(cursor)) {
      return [owner, cards]
    }
    rd.need(!R.has(seen, cursor), '原生事项分页游标重复')
    R.add(seen, cursor)
  }
  return null
}

export function check_owner(db: any, owner: any): any {
  let row: any
  row = db.execute("SELECT data FROM config WHERE name='bot'").fetchone()
  rd.need(!R.nonempty(row) || R.equal(R.at(row, 0), owner), '台账属于其他负责人，请核对本机团队')
  return null
}

export function signature(t: any): any {
  return [R.get(t, 'coordinatorChat'), R.at(t, 'run'), R.at(t, 'version'), R.at(t, 'rev')]
}

export function disposition(db: any, t: any, card: any, owner: any, live: any, data: any): any {
  let assigned: any, chat: any, dest: any, stage: any, status: any, versions: any
  stage = R.at(t, 'stage')
  chat = R.get(t, 'coordinatorChat')
  if (R.has(rd.CLOSED, stage)) {
    return ['review', '本地已结，核对原生状态或待回收工作区']
  }
  if (R.has(rd.HOLD, stage) || R.nonempty(R.get(t, 'recoveryLimit'))) {
    return ['hold', R.get(rd.PHASES, stage, stage)]
  }
  if (!R.has(rd.PHASES, stage)) {
    return ['review', '阶段未知']
  }
  if (!R.nonempty(card) || !R.equal(R.at(card, 'number'), R.at(t, 'item'))) {
    return ['review', '缺少对应原生卡']
  }
  assigned = R.first(
    () => R.get(card, 'assignee'),
    () => ({}),
  )
  if (
    !R.equal(
      R.get(
        R.first(
          () => R.get(card, 'owner'),
          () => ({}),
        ),
        'botId',
      ),
      owner,
    ) ||
    !R.equal(R.get(assigned, 'botId'), owner) ||
    R.get(assigned, 'kind') !== 'bot'
  ) {
    return ['review', '卡片归属或指派不符']
  }
  dest = R.first(
    () => R.get(card, 'chat'),
    () => ({}),
  )
  if (
    !R.nonempty(chat) ||
    !R.has(live, chat) ||
    !R.equal(R.get(dest, 'id'), chat) ||
    R.nonempty(R.get(dest, 'gone'))
  ) {
    return ['review', '原协调会话未确认或已变更']
  }
  if (!R.nonempty(R.at(t, 'run'))) {
    return ['review', '未绑定 Run，先查已有记录']
  }
  if (!R.equal(R.get(card, 'title'), R.at(t, 'title'))) {
    return ['review', '原生标题变化']
  }
  if (R.nonempty(R.get(card, 'snoozedUntil')) && R.at(card, 'snoozedUntil') > R.time.time() * 1000) {
    return ['hold', '原生事项暂缓']
  }
  status = R.replace(R.get(card, 'status', ''), '_', '-')
  if (R.has(['needs-you', 'canceled', 'done'], status)) {
    return ['hold', '原生 ' + status]
  }
  if (status === 'planned' && (stage !== 'queued' || R.nonempty(R.get(t, 'startedNative')))) {
    return ['hold', '原生计划中，核实暂停']
  }
  if (status === 'waiting' && !R.nonempty(rd.waits(t)) && !R.nonempty(R.get(t, 'workspaceWait'))) {
    return ['hold', '等待外部条件']
  }
  if (!R.has(['in-progress', 'planned', 'waiting'], status)) {
    return ['review', '原生状态未知']
  }
  if (!R.isKind(R.get(card, 'version'), 'int') || R.at(card, 'version') < 1) {
    return ['review', '原生版本未知']
  }
  versions = Array.from(
    (function* (): Generator<any> {
      for (const x of [
        R.get(t, 'nativeVersion'),
        R.get(schedule.native(db, R.at(t, 'item')), 'nativeVersion'),
      ]) {
        if (!(x !== null)) continue
        yield x
      }
    })(),
  )
  if (
    R.any(
      (function* (): Generator<any> {
        for (const v of R.items(versions)) {
          yield v > R.at(card, 'version')
        }
      })(),
    )
  ) {
    return ['review', '原生版本过旧']
  }
  if (R.get(t, 'nativeVersion') !== null && !R.equal(R.at(card, 'version'), R.at(t, 'nativeVersion'))) {
    return ['review', '原生卡有未核实的更新，先比对活动与原单']
  }
  if (
    status === 'planned' &&
    (!R.nonempty(versions) || !R.equal(R.at(card, 'version'), R.get(t, 'nativeVersion')))
  ) {
    return ['review', '原生计划状态未同步，先辨明是否主动暂停']
  }
  if (
    R.nonempty(schedule.prerequisites(t, data)) &&
    !R.nonempty(R.at(t, 'jobs')) &&
    !R.nonempty(R.get(t, 'checkStop'))
  ) {
    return ['hold', '等待前置事项或版本确认']
  }
  return ['inspect', '仅通知原协调者核对在途、检查点和实际结果']
}

export function classify(db: any, t: any, card: any, owner: any, live: any, data: any): any {
  let n: any, reason: any, rec: any, result: any, status: any
  n = R.at(t, 'item')
  ;[status, reason] = disposition(db, t, card, owner, live, data)
  result = {
    item: n,
    stage: R.at(t, 'stage'),
    rev: R.at(t, 'rev'),
    status: status,
    reason: reason,
    jobs: R.len(R.at(t, 'jobs')),
    unattached: R.sum(
      (function* (): Generator<any> {
        for (const j of R.items(R.values(R.at(t, 'jobs')))) {
          yield !R.nonempty(R.get(j, 'ref'))
        }
      })(),
    ),
    checkStop: R.len(R.get(t, 'checkStop', {})),
  }
  const handoffs = health(t)
  if (handoffs.length) result.handoffs = handoffs
  const next = decision(t)
  if (next) result.decision = next
  rec = projects.get(db, R.plus(PREFIX, R.str(n)))
  if (R.nonempty(rec) && R.at(rec, 'status') !== 'resolved') {
    R.update(result, { notice: R.at(rec, 'notice'), noticeStatus: R.at(rec, 'status') })
    if (R.nonempty(R.get(rec, 'message'))) {
      result['message'] = R.at(rec, 'message')
    }
    if (R.nonempty(R.get(rec, 'outcome'))) {
      result['outcome'] = R.at(rec, 'outcome')
    }
    if (status === 'inspect') {
      if (
        R.has(['verify', 'notified'], R.at(rec, 'status')) &&
        (!R.equal(R.at(rec, 'signature'), signature(t)) ||
          !R.equal(R.at(rec, 'nativeVersion'), R.at(card, 'version')))
      ) {
        R.update(result, { status: 'review', reason: '原通知已过期，核实原消息后处理' })
      } else {
        R.update(result, { status: R.at(rec, 'status'), reason: '已有恢复记录，请核实原消息和回执' })
      }
    }
  }
  return result
}

export function discover(owner: any, cards: any, live: any): any {
  let a: any,
    bound: any,
    c: any,
    card: any,
    cleanup: any,
    closed: any,
    data: any,
    db: any,
    items: any,
    known: any,
    n: any,
    pending: any,
    raw: any,
    rec: any,
    starting: any,
    t: any,
    temporary: any
  {
    const _scope = R.scope(ledger())
    db = _scope.value
    let _success = true
    try {
      check_owner(db, owner)
      data = rd.rows(db)
      known = new Set<any>(
        (function* (): Generator<any> {
          for (const t of R.items(data)) {
            yield R.at(t, 'item')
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
      starting = []
      for ([raw] of R.items(db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"))) {
        a = R.json.loads(raw)
        if (!R.has(bound, R.at(a, 'intakeId'))) {
          starting.push(
            R.record(
              (function* (): Generator<any> {
                for (const k of ['intakeId', 'delivery', 'coordinatorChat', 'sentRef']) {
                  if (!R.has(a, k)) continue
                  yield [k, R.at(a, k)]
                }
              })(),
            ),
          )
        }
      }
      items = []
      closed = 0
      for (t of R.items(data)) {
        card = R.get(cards, R.at(t, 'item'))
        temporary = R.first(
          () => R.get(t, 'temporary'),
          () => R.get(t, 'workspace'),
          () => ({}),
        )
        cleanup = R.chain(
          () => R.get(temporary, 'kind') === 'temporary',
          () => !R.nonempty(R.get(temporary, 'removed')),
        )
        if (
          R.has(rd.CLOSED, R.at(t, 'stage')) &&
          !R.nonempty(cleanup) &&
          (!R.nonempty(card) || R.equal(R.get(card, 'status'), R.at(t, 'stage')))
        ) {
          rec = projects.get(db, R.plus(PREFIX, R.str(R.at(t, 'item'))), {})
          if (!R.has(['verify', 'notified', 'checking'], R.get(rec, 'status'))) {
            closed = closed + 1
            continue
          }
        }
        items.push(classify(db, t, card, owner, live, data))
      }
      for ([n, c] of R.items(R.entries(cards))) {
        if (!R.has(known, n) && !R.has(rd.CLOSED, R.get(c, 'status'))) {
          items.push({ item: n, status: 'review', reason: '仅原生事项，核实原聊天，不重复建单' })
        }
      }
      pending = []
      for ([raw] of R.items(db.execute('SELECT data FROM config WHERE name LIKE ?', [PREFIX + '%']))) {
        rec = R.json.loads(raw)
        if (R.at(rec, 'status') === 'reported' && !R.nonempty(R.get(rec, 'confirmed'))) {
          pending.push(
            R.record(
              (function* (): Generator<any> {
                for (const k of ['item', 'notice', 'message', 'outcome', 'updated']) {
                  yield [k, R.at(rec, k)]
                }
              })(),
            ),
          )
        }
      }
      return { items: items, starting: starting, closed: closed, pendingReports: pending }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return null
}

export function send(exe: any, n: any, record: any): any {
  let f: any, ids: any, path: any, receipt: any, text: any, token: any
  token = R.at(record, 'notice')
  text =
    '[RD-RECOVER] #' +
    R.str(n) +
    ' 恢复核对，notice=' +
    R.str(token) +
    '。只处理本单，不分流。先读 task-recovery 的全局恢复流程，使用本条原始消息 ID 执行 take。仅领取成功后核实原 Run、在途、检查点及副作用，按原授权补缺。结果不明不重放。finish 后按本条消息关联回复一次真实结论。'
  path = R.joinPath(R.Path(R.tempfile.gettempdir()), 'rd-recover-' + token + '.txt')
  {
    const _scope = R.scope(path.open('x', { encoding: 'utf8' }))
    f = _scope.value
    let _success = true
    try {
      f.write(text)
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  receipt = coord.cli(
    exe,
    'orchestration',
    'send',
    '--to',
    'bot:' + coord.MANAGER,
    '--chat',
    R.at(R.at(record, 'signature'), 0),
    '--type',
    'question',
    '--subject',
    '核对 #' + R.str(n) + ' 中断现场',
    '--body-file',
    path,
  )
  ids = R.set(R.re.findall('\\bmsg_[\\w-]+', R.json.dumps(receipt)))
  rd.need(R.len(ids) === 1, '发送结果待核对')
  path.unlink({ missing_ok: true })
  return R.pop(ids)
}

export function notify_one(exe: any, n: any, owner: any, home: any, listed: any, rev: any): any {
  let actor: any,
    card: any,
    current: any,
    data: any,
    db: any,
    key: any,
    live: any,
    message: any,
    rec: any,
    row: any,
    t: any
  ;[actor, live] = coord.identity(exe)
  rd.need(R.nonempty(R.at(actor, 'home')) && R.equal(R.at(actor, 'id'), home), '入口已变更')
  card = R.at(coord.cli(exe, 'bot', 'item', 'show', n), 'item')
  key = R.plus(PREFIX, R.str(n))
  {
    const _scope = R.scope(ledger(true))
    db = _scope.value
    let _success = true
    try {
      check_owner(db, owner)
      data = rd.rows(db)
      t = R.next(
        (function* (): Generator<any> {
          for (const t of R.items(data)) {
            if (!R.equal(R.at(t, 'item'), n)) continue
            yield t
          }
        })(),
        null,
      )
      rd.need(R.nonempty(t) && R.equal(R.at(t, 'rev'), rev), '扫描后台账已变化')
      row = classify(db, t, card, owner, R.subtract(live, new Set<any>([home])), data)
      if (R.at(row, 'status') !== 'inspect') {
        return row
      }
      rd.need(R.equal(R.at(card, 'version'), R.at(listed, 'version')), '扫描后原生版本已变化')
      rec = {
        item: n,
        status: 'verify',
        notice: R.uuid.uuid4().hex,
        signature: signature(t),
        owner: owner,
        nativeVersion: R.at(card, 'version'),
        at: rd.now(),
      }
      projects.put(db, key, rec)
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  try {
    message = send(exe, n, rec)
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    return {
      ...row,
      status: 'verify',
      notice: R.at(rec, 'notice'),
      reason: '投递结果未知，先核对原消息，禁止重发',
    }
  }
  {
    const _scope = R.scope(ledger(true))
    db = _scope.value
    let _success = true
    try {
      current = projects.get(db, key)
      rd.need(R.equal(R.at(current, 'notice'), R.at(rec, 'notice')), '恢复批次已变更')
      if (R.at(current, 'status') === 'verify') {
        R.update(current, { status: 'notified', message: message })
        projects.put(db, key, current)
      }
      if (R.nonempty(R.get(current, 'outcome'))) {
        row['outcome'] = R.at(current, 'outcome')
      }
      return {
        ...row,
        status: R.at(current, 'status'),
        notice: R.at(rec, 'notice'),
        message: message,
        reason: '原协调者回执为准',
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return null
}

export function inspect_all(exe: any, notify: any, item: any = null): any {
  let cards: any, chats: any, i: any, live: any, me: any, n: any, owner: any, result: any, row: any
  if (R.nonempty(notify)) {
    ;[me, live] = coord.identity(exe)
    rd.need(R.nonempty(R.at(me, 'home')), '仅研发总负责人 Home 可发起全局恢复')
    R.discard(live, R.at(me, 'id'))
  } else {
    chats = R.at(coord.cli(exe, 'bot', 'chats', '--bot', coord.MANAGER), 'chats')
    live = new Set<any>(
      (function* (): Generator<any> {
        for (const c of R.items(chats)) {
          if (!(!R.nonempty(R.get(c, 'closed')) && !R.nonempty(R.get(c, 'home')))) continue
          yield R.at(c, 'id')
        }
      })(),
    )
  }
  ;[owner, cards] = inventory(exe)
  result = discover(owner, cards, live)
  if (R.nonempty(notify)) {
    for ([i, row] of R.items(R.enumerate(R.at(result, 'items')))) {
      if (R.at(row, 'status') !== 'inspect' || (item !== null && !R.equal(item, R.at(row, 'item')))) {
        continue
      }
      n = R.at(row, 'item')
      try {
        R.at(result, 'items')[i] = notify_one(exe, n, owner, R.at(me, 'id'), R.at(cards, n), R.at(row, 'rev'))
      } catch (_caught: any) {
        if (_caught instanceof R.Exit) throw _caught
        R.update(row, { status: 'review', reason: '核对失败或记录变化，先 scan 查明投递状态' })
      }
    }
  }
  return {
    ...result,
    counts: {
      ...R.Counter(
        (function* (): Generator<any> {
          for (const r of R.items(R.at(result, 'items'))) {
            yield R.at(r, 'status')
          }
        })(),
      ),
    },
  }
}

export function transition(args: any): any {
  let card: any,
    db: any,
    info: any,
    key: any,
    live: any,
    me: any,
    n: any,
    prior: any,
    reason: any,
    rec: any,
    response: any,
    run: any,
    sig: any,
    state: any,
    states: any,
    t: any
  n = args.item
  key = R.plus(PREFIX, R.str(n))
  ;[me, live] = coord.identity(args.orca)
  {
    const _scope = R.scope(ledger())
    db = _scope.value
    let _success = true
    try {
      prior = projects.get(db, key)
      rd.need(R.nonempty(prior) && R.equal(R.at(prior, 'notice'), args.notice), '通知已失效或不存在')
      rd.need(
        R.nonempty(
          R.has(['resolve', 'confirm'], args.action)
            ? R.at(me, 'home')
            : R.chain(
                () => !R.nonempty(R.at(me, 'home')),
                () => R.equal(R.at(me, 'id'), R.at(R.at(prior, 'signature'), 0)),
              ),
        ),
        '非本次恢复所属聊天',
      )
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  if (args.action === 'take' || (args.action === 'resolve' && args.proof === 'stale')) {
    card = R.at(coord.cli(args.orca, 'bot', 'item', 'show', n), 'item')
  }
  if (args.action === 'take') {
    run = R.at(R.at(prior, 'signature'), 1)
    response = coord.cli(args.orca, 'orchestration', 'run-show', '--id', run)
    info = R.get(response, 'run', response)
    rd.need(
      R.equal(
        R.first(
          () => R.get(info, 'runId'),
          () => R.get(info, 'id'),
        ),
        run,
      ),
      '原 Run 不符',
    )
  }
  {
    const _scope = R.scope(ledger(true))
    db = _scope.value
    let _success = true
    try {
      rec = projects.get(db, key)
      rd.need(R.nonempty(rec) && R.equal(R.at(rec, 'notice'), args.notice), '通知已更新')
      check_owner(db, R.at(rec, 'owner'))
      t = R.at(projects.tickets(db), n)
      sig = signature(t)
      rd.need(
        R.equal(sig.slice(0, 3), R.at(rec, 'signature').slice(0, 3)) ||
          R.has(['resolve', 'confirm'], args.action),
        '原单、Run 或版本已变化',
      )
      if (args.action === 'take') {
        rd.need(R.has(['verify', 'notified'], R.at(rec, 'status')), '已领取或结案，不重复执行')
        rd.need(
          R.nonempty(R.re.fullmatch('msg_[\\w-]+', args.message)) &&
            R.equal(R.get(rec, 'message', args.message), args.message),
          '需使用本次真实消息 ID',
        )
        rd.need(
          R.equal(sig, R.at(rec, 'signature')) && R.equal(R.at(card, 'version'), R.at(rec, 'nativeVersion')),
          '投递后状态变化，重新核对',
        )
        ;[state, reason] = disposition(db, t, card, R.at(rec, 'owner'), live, rd.rows(db))
        rd.need(state === 'inspect', reason)
        R.update(rec, { status: 'checking', message: args.message })
      } else if (args.action === 'finish') {
        rd.need(R.at(rec, 'status') === 'checking', '未领取或已报告')
        rd.need(args.outcome !== 'done' || R.at(t, 'stage') === 'done', '尚未完成验收')
        rd.need(
          !R.has(['continued', 'running'], args.outcome) ||
            !R.has(R.union(rd.HOLD, rd.CLOSED), R.at(t, 'stage')),
          '暂停或已结，不能报告续跑',
        )
        if (args.outcome === 'running') {
          rd.need(
            R.any(
              (function* (): Generator<any> {
                for (const j of R.items(R.values(R.at(t, 'jobs')))) {
                  yield R.get(j, 'ref')
                }
              })(),
            ),
            '缺少在途执行引用',
          )
        }
        if (args.outcome === 'continued') {
          rd.need(
            !R.equal(sig, R.at(rec, 'signature')) &&
              !R.nonempty(R.get(t, 'checkStop')) &&
              R.all(
                (function* (): Generator<any> {
                  for (const j of R.items(R.values(R.at(t, 'jobs')))) {
                    yield R.get(j, 'ref')
                  }
                })(),
              ),
            '缺少续办进度或仍有待查派工',
          )
        }
        R.update(rec, { status: 'reported', outcome: args.outcome, signature: sig })
      } else if (args.action === 'confirm') {
        rd.need(
          R.at(rec, 'status') === 'reported' && R.equal(args.message, R.at(rec, 'message')),
          '原恢复回执不匹配',
        )
        rec['confirmed'] = true
      } else {
        states = {
          absent: new Set<any>(['verify']),
          stopped: new Set<any>(['verify', 'notified', 'checking']),
          settled: new Set<any>(['reported']),
          stale: new Set<any>(['verify', 'notified']),
        }
        rd.need(R.has(R.at(states, args.proof), R.at(rec, 'status')), '复核结论与原通知状态不符')
        if (args.proof === 'stopped' && R.at(rec, 'status') === 'verify') {
          rd.need(
            R.nonempty(
              R.re.fullmatch(
                'msg_[\\w-]+',
                R.first(
                  () => args.message,
                  () => '',
                ),
              ),
            ),
            '需补充核实过的原消息 ID',
          )
          rec['message'] = args.message
        }
        if (args.proof === 'settled') {
          rd.need(R.nonempty(R.get(rec, 'confirmed')), '先核实并确认上轮报告')
        }
        if (args.proof === 'stale') {
          rd.need(
            !R.equal(sig, R.at(rec, 'signature')) ||
              (R.equal(R.at(card, 'number'), n) &&
                !R.equal(R.at(card, 'version'), R.at(rec, 'nativeVersion'))),
            '通知未失效，请核实真实投递状态',
          )
        }
        R.update(rec, { status: 'resolved', proof: args.proof })
      }
      rec['updated'] = rd.now()
      projects.put(db, key, rec)
      return {
        item: n,
        status: R.at(rec, 'status'),
        ...R.record(
          (function* (): Generator<any> {
            for (const k of ['message', 'outcome']) {
              if (!R.has(rec, k)) continue
              yield [k, R.at(rec, k)]
            }
          })(),
        ),
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return null
}
