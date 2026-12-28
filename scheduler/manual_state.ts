import * as R from './runtime'
import * as coord from './coord'
import * as delivery from './delivery'
import * as ledger from './ledger'
import * as projects from './projects'
import * as rd from './rd'
import * as schedule from './schedule'

export function source(): any {
  return R.joinPath(
    R.Path(R.get(R.os.environ, 'APPDATA', R.joinPath(R.Path.home(), 'AppData/Roaming'))),
    'Orca',
  )
}

function reader(path: any) {
  return R.sqlite3.connect(path, { readOnly: true })
}
export function get_card(db: any, owner: any, t: any): any {
  let actor: any,
    at: any,
    chat: any,
    event: any,
    row: any,
    status: any,
    target: any,
    title: any,
    updated: any,
    version: any
  row = db
    .execute(
      "SELECT i.status,i.version,i.updated_at,i.title,i.chat_id,e.id,e.created_at,\n                        json_extract(e.actor,'$.kind'),json_extract(e.data,'$.to')\n                 FROM items i JOIN item_events e ON e.id=(\n                     SELECT max(id) FROM item_events WHERE item_uid=i.uid AND kind='status')\n                 WHERE i.owner_bot_id=? AND i.number=?",
      [owner, R.at(t, 'item')],
    )
    .fetchall()
  if (R.len(row) !== 1) {
    return null
  }
  ;[status, version, updated, title, chat, event, at, actor, target] = R.at(row, 0)
  if (!R.nonempty(chat) || !R.equal(chat, R.get(t, 'coordinatorChat')) || !R.equal(title, R.at(t, 'title'))) {
    return null
  }
  return {
    status: status,
    version: version,
    updatedAt: updated,
    title: title,
    chat: { id: chat },
    owner: { botId: owner },
    number: R.at(t, 'item'),
    event: event,
    at: at,
    manual: R.chain(
      () => actor === 'owner',
      () => R.equal(status, target),
    ),
  }
}

export function idle(root: any, t: any): any {
  let chat: any, chats: any, row: any, sessions: any
  chats = R.union(
    R.union(R.set(R.get(t, 'usedChats', [])), R.set(R.values(R.get(t, 'chats', {})))),
    new Set<any>([R.at(t, 'coordinatorChat')]),
  )
  {
    const _scope = R.scope(reader(R.joinPath(root, 'agent-session-domain.db')))
    sessions = _scope.value
    let _success = true
    try {
      for (chat of R.items(chats)) {
        row = sessions
          .execute(
            "SELECT json_extract(record_json,'$.lastTurn.state') FROM agent_session_records WHERE session_id=?",
            [chat],
          )
          .fetchone()
        if (!R.nonempty(row) || R.at(row, 0) !== 'settled') {
          return false
        }
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return true
}

// Only the previously protected files can be dirty. Never reset, stage, stash or check out.
export function baseline(db: any, t: any): any {
  let actual: any, files: any, head: any, key: any, old: any, root: any, w: any

  w = R.at(t, 'workspace')
  root = R.Path(R.at(projects.bound(db, t), 'root')).resolve({ strict: true })
  if (!R.equal(R.Path(R.at(w, 'path')).resolve({ strict: true }), root)) {
    throw new R.ValueError('workspace')
  }
  head = delivery.verify_root(root, R.at(w, 'branch'), R.joinPath(root, '.git').resolve({ strict: true }))
  if (!R.equal(head, R.at(w, 'head')) || R.nonempty(delivery.git(root, 'diff', '--cached', '--name-only'))) {
    throw new R.ValueError('head or index changed')
  }
  old = R.get(w, 'preserved', {})
  files = delivery.changed_files(root, head)
  if (!R.equal(files, R.set(old))) {
    throw new R.ValueError('unaccounted edits')
  }
  actual = delivery.file_states(root, files)
  key = R.hashlib
    .sha256(R.encode(R.json.dumps([R.at(t, 'item'), R.at(t, 'rev'), head, actual], { sort_keys: true })))
    .hexdigest()
  return [R.equal(actual, old), key]
}

export function metadata_ok(t: any, card: any, mirror: any): any {
  if (
    !R.nonempty(card) ||
    !R.nonempty(R.at(card, 'manual')) ||
    !R.has(['done', 'canceled', 'planned', 'paused'], R.at(card, 'status'))
  ) {
    return false
  }
  if (
    R.has(['planned', 'paused'], R.at(card, 'status')) &&
    (R.at(t, 'stage') === 'paused' || !R.nonempty(R.get(t, 'startedNative')))
  ) {
    return false
  }
  if (R.at(card, 'version') < R.max([R.get(t, 'nativeVersion', 0), R.get(mirror, 'nativeVersion', 0)], {})) {
    return false
  }
  return R.chain(
    () => R.equal(R.get(mirror, 'title'), R.at(t, 'title')),
    () => R.equal(R.get(mirror, 'chat'), R.at(t, 'coordinatorChat')),
    () => R.at(card, 'at') >= R.dt.datetime.fromisoformat(R.at(t, 'created')).timestamp() * 1000,
  )
}

export function eligible(t: any): any {
  let w: any
  w = R.first(
    () => R.get(t, 'workspace'),
    () => ({}),
  )
  return R.chain(
    () => R.get(w, 'kind') === 'primary',
    () => R.has(['write', 'read'], R.get(w, 'mode')),
    () => !R.nonempty(R.get(w, 'removed')),
    () => R.get(t, 'coordinatorChat'),
    () => !R.has(['done', 'canceled'], R.get(t, 'stage')),
    () => !R.nonempty(R.get(t, 'externalClosure')),
  )
}

export function safe(db: any, t: any, root: any, review: any): any {
  let stamp: any, unchanged: any
  if (
    R.any(
      (function* (): Generator<any> {
        for (const k of [
          'jobs',
          'checkStop',
          'handoffs',
          'opsRunning',
          'opsGrant',
          'opsApproval',
          'integrationOwner',
          'temporary',
          'recoveryLimit',
          'approval',
          'changeDraft',
        ]) {
          yield R.get(t, k)
        }
      })(),
    )
  ) {
    return false
  }
  if (!R.nonempty(idle(root, t))) {
    return false
  }
  ;[unchanged, stamp] = baseline(db, t)
  return R.first(
    () => unchanged,
    () => R.equal(review, stamp),
  )
}

// Process exact native owner events. Re-read state after acquiring the scheduler lock.
export function sync(
  home: any,
  root: any = null,
  only: any = null,
  project: any = null,
  review: any = null,
  local: any = null,
): any {
  let after: any,
    allowed: any,
    audit: any,
    before: any,
    candidates: any,
    card: any,
    cards: any,
    db: any,
    expected: any,
    key: any,
    n: any,
    owner: any,
    pause: any,
    record: any,
    result: any,
    status: any,
    t: any,
    token: any

  root = R.first(
    () => root,
    () => source(),
  )
  result = { released: [], held: [], wake: [] }
  if (
    !R.nonempty(R.joinPath(root, 'bot-items.sqlite').is_file()) ||
    !R.nonempty(R.joinPath(home, 'state.sqlite').is_file())
  ) {
    return result
  }
  {
    const _scope = R.scope(reader(R.joinPath(home, 'state.sqlite')))
    db = _scope.value
    let _success = true
    try {
      {
        const _scope = R.scope(reader(R.joinPath(root, 'bot-items.sqlite')))
        cards = _scope.value
        let _success = true
        try {
          owner = db.execute("SELECT data FROM config WHERE name='bot'").fetchone()
          if (!R.nonempty(owner)) {
            return result
          }
          owner = R.at(owner, 0)
          candidates = []
          for (t of R.items(rd.rows(db))) {
            if (
              !R.nonempty(eligible(t)) ||
              (R.nonempty(only) && !R.equal(R.at(t, 'item'), only)) ||
              (R.nonempty(project) && !R.equal(R.get(t, 'projectId'), project))
            ) {
              continue
            }
            card = get_card(cards, owner, t)
            if (!R.nonempty(metadata_ok(t, card, schedule.native(db, R.at(t, 'item'))))) {
              continue
            }
            candidates.push([t, card])
          }
          if (!R.nonempty(candidates)) {
            return result
          }
        } catch (error) {
          _success = false
          throw error
        } finally {
          _scope.finish(_success)
        }
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  {
    const _scope = R.scope(ledger.transaction(home))
    db = _scope.value
    let _success = true
    try {
      {
        const _scope = R.scope(reader(R.joinPath(root, 'bot-items.sqlite')))
        cards = _scope.value
        let _success = true
        try {
          if (!R.equal(R.at(db.execute("SELECT data FROM config WHERE name='bot'").fetchone(), 0), owner)) {
            return result
          }
          before = rd.available(db, rd.rows(db))
          for ([expected, record] of R.items(candidates)) {
            n = R.at(expected, 'item')
            t = R.get(projects.tickets(db), n)
            if (!R.nonempty(t) || !R.equal(t, expected)) {
              continue
            }
            card = get_card(cards, owner, t)
            if (!R.equal(card, record) || !R.nonempty(metadata_ok(t, card, schedule.native(db, n)))) {
              continue
            }
            try {
              allowed = safe(db, t, root, R.equal(only, n) ? review : null)
            } catch (_caught: any) {
              if (_caught instanceof R.Exit) throw _caught
              allowed = false
            }
            if (!R.nonempty(allowed)) {
              R.at(result, 'held').push(n)
              if (R.get(schedule.native(db, n), 'nativeVersion', 0) < R.at(card, 'version')) {
                rd.import_native(db, { botId: owner, items: [card] })
              }
              continue
            }
            if (!R.equal(get_card(cards, owner, t), card)) {
              continue
            }
            status = R.at(card, 'status')
            pause = R.has(['planned', 'paused'], status)
            token = 'manual-state-' + R.str(n) + '-' + R.str(R.at(card, 'event'))
            if (R.nonempty(db.execute('SELECT 1 FROM events WHERE token=?', [token]).fetchone())) {
              continue
            }
            rd.import_native(db, { botId: owner, items: [card] })
            audit = {
              op: 'manual-state',
              event: token,
              item: n,
              version: R.at(t, 'version'),
              rev: R.at(t, 'rev'),
              nativeVersion: R.at(card, 'version'),
              nativeEvent: R.at(card, 'event'),
              prior: R.at(t, 'stage'),
              status: status,
              source: 'owner',
              head: R.at(R.at(t, 'workspace'), 'head'),
              reviewed: R.bool(
                R.chain(
                  () => R.equal(only, n),
                  () => review,
                ),
              ),
            }
            for (key of ['slotWait', 'accountWait', 'waitingGrant', 'workspaceWait']) {
              R.pop(t, key, null)
            }
            if (R.nonempty(pause)) {
              t['pausedWorkspace'] = R.pop(t, 'workspace')
              R.update(t, {
                stage: 'paused',
                previous: 'plan',
                next: '用户已暂停，恢复后重新核对基线并申请工作区',
              })
            } else {
              R.update(t, {
                stage: status,
                externalClosure: true,
                next: '原生事项由用户结束，保留代码与历史，未判验收通过',
              })
              audit['externalClosure'] = status
            }
            R.update(t, {
              updated: R.dt.datetime
                .fromtimestamp(Number(R.at(card, 'updatedAt')) / 1000, R.dt.timezone.utc)
                .isoformat(),
              nativeVersion: R.at(card, 'version'),
              rev: R.at(t, 'rev') + 1,
              owner: '研发总负责人',
            })
            t['synced'] = R.at(t, 'rev')
            db.execute('UPDATE tickets SET data=? WHERE id=?', [rd.dump(t), n])
            db.execute('INSERT INTO events VALUES(?,?,?,?)', [token, n, rd.now(), rd.dump(audit)])
            R.at(result, 'released').push(n)
          }
          if (R.nonempty(R.at(result, 'released'))) {
            after = rd.available(db, rd.rows(db))
            result['wake'] = schedule.notifications(db, before, after, local)
          }
        } catch (error) {
          _success = false
          throw error
        } finally {
          _scope.finish(_success)
        }
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return result
}

export function check(
  home: any,
  root: any = null,
  only: any = null,
  project: any = null,
  review: any = null,
  local: any = null,
): any {
  try {
    return sync(home, root, only, project, review, local)
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    return { held: [], released: [], wake: [], unavailable: true }
  }
  return null
}

export function ready_text(t: any): any {
  let branch: any, branch_hint: any, req: any
  req = R.at(t, 'workspaceWait')
  branch = R.get(req, 'branch')
  branch_hint = R.nonempty(branch)
    ? '沿用本单已确认的分支并传 branch 和 reviewed=true。'
    : '沿用本单已确认分支。'
  return (
    '[RD-READY] #' +
    R.str(R.at(t, 'item')) +
    ' v' +
    R.str(R.at(t, 'version')) +
    ' 主工作区已可重新申请。仅续办原事项和原 Run。按 next 核实原授权和当前基线；指南变化时先按需核对并登记 guides。在原会话按 mode=' +
    R.str(R.at(req, 'mode')) +
    ' 重试 workspace，' +
    R.str(branch_hint) +
    '保留全部既有修改，不另开工作树。成功后按原计划继续，已接手或状态改变则忽略。无需回复通知方。'
  )
}

// Only notify the verified, waiting child chat. Claim the existing wake once.
export function notify(home: any, exe: any, dest: any, root: any = null, extra: any = ''): any {
  let card: any,
    cards: any,
    chat: any,
    db: any,
    key: any,
    listing: any,
    out: any,
    owner: any,
    receipt: any,
    record: any,
    t: any,
    text: any

  if (R.get(dest, 'step') !== 'workspace') {
    return 'skip'
  }
  root = R.first(
    () => root,
    () => source(),
  )
  chat = R.at(dest, 'coordinatorChat')
  listing = coord.cli(exe, 'bot', 'chats', '--bot', coord.MANAGER)
  if (
    !R.equal(R.get(listing, 'bot'), coord.MANAGER) ||
    !R.any(
      (function* (): Generator<any> {
        for (const c of R.items(R.at(listing, 'chats'))) {
          yield R.chain(
            () => R.equal(R.at(c, 'id'), chat),
            () => !R.nonempty(R.get(c, 'closed')),
            () => !R.nonempty(R.get(c, 'home')),
          )
        }
      })(),
    )
  ) {
    return 'unavailable'
  }
  {
    const _scope = R.scope(ledger.transaction(home))
    db = _scope.value
    let _success = true
    try {
      record = R.next(
        (function* (): Generator<any> {
          for (const r of R.items(schedule.pending(db))) {
            if (!(R.equal(R.at(r, 'target'), dest) && R.at(r, 'status') === 'pending')) continue
            yield r
          }
        })(),
        null,
      )
      if (!R.nonempty(record) || !R.has(rd.available(db, rd.rows(db)), dest)) {
        return 'stale'
      }
      owner = R.at(db.execute("SELECT data FROM config WHERE name='bot'").fetchone(), 0)
      t = R.at(projects.tickets(db), R.at(dest, 'item'))
      {
        const _scope = R.scope(reader(R.joinPath(root, 'bot-items.sqlite')))
        cards = _scope.value
        let _success = true
        try {
          card = get_card(cards, owner, t)
        } catch (error) {
          _success = false
          throw error
        } finally {
          _scope.finish(_success)
        }
      }
      if (
        !R.nonempty(card) ||
        !R.has(['working', 'waiting', 'in_progress', 'in-progress'], R.at(card, 'status')) ||
        R.nonempty(R.at(t, 'jobs')) ||
        R.nonempty(R.get(t, 'checkStop')) ||
        R.nonempty(R.get(t, 'approval'))
      ) {
        return 'blocked'
      }
      if (!R.nonempty(idle(root, t))) {
        return 'busy'
      }
      text = R.plus(ready_text(t), extra)
      record['status'] = 'verify'
      key = 'wake:' + R.at(record, 'id')
      projects.put(db, key, record)
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  out = coord.cli(exe, 'agent', 'send', 'orca_session_id:' + chat, '--text', text)
  receipt = R.first(
    () => R.get(out, 'receipt'),
    () => ({}),
  )
  if (
    R.get(out, 'status') !== 'accepted' ||
    !R.equal(R.get(receipt, 'orcaSessionId'), chat) ||
    !R.nonempty(R.get(receipt, 'requestId'))
  ) {
    return 'verify'
  }
  {
    const _scope = R.scope(ledger.transaction(home))
    db = _scope.value
    let _success = true
    try {
      if (R.nonempty(projects.get(db, key))) {
        projects.put(db, key, { ...record, status: 'sent', requestId: R.at(receipt, 'requestId') })
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return 'sent'
}

export function event(home: any, exe: any): any {
  let result: any, w: any
  result = check(home)
  result['notified'] = []
  for (w of R.items(R.pop(result, 'wake'))) {
    if (R.get(w, 'step') === 'workspace') {
      R.at(result, 'notified').push(notify(home, exe, w))
    }
  }
  return result
}
