import * as R from './runtime'
import * as coord from './coord'
import * as ledger from './ledger'
import * as projects from './projects'
import * as rd from './rd'
import * as schedule from './schedule'

export function readonly(t: any, j: any): any {
  let resources: any
  resources = R.get(j, 'resources', [])
  return R.chain(
    () => R.get(R.get(t, 'workspace', {}), 'mode') === 'read',
    () => resources,
    () =>
      R.all(
        (function* (): Generator<any> {
          for (const r of R.items(resources)) {
            yield R.startswith(r, ['slot:', 'service-read:'])
          }
        })(),
      ),
    () =>
      !R.any(
        (function* (): Generator<any> {
          for (const k of ['accountPool', 'account', 'parentRef', 'taskId', 'buildTool', 'before', 'after']) {
            yield R.get(j, k)
          }
        })(),
      ),
    () => R.has([null, 'read'], R.get(j, 'environmentMode')),
    () => R.has([null, 'read'], R.get(j, 'dataMode')),
  )
}

// Match the platform no-answer response to the original question, not a subject or keyword.
export function receipt(t: any, j: any, mail: any): any {
  let dest: any, r: any, replies: any, role: any, run: any, sent: any, source: any

  source = 'orca_session_id:' + R.at(t, 'coordinatorChat')
  dest = 'orca_session_id:' + R.at(j, 'chat')
  run = R.at(t, 'run')
  sent = Array.from(
    (function* (): Generator<any> {
      for (const m of R.items(mail)) {
        if (
          !(
            R.equal(R.get(m, 'id'), R.at(j, 'ref')) &&
            R.equal(R.get(m, 'run_id'), run) &&
            R.get(m, 'type') === 'question' &&
            R.equal(R.get(m, 'from_handle'), source) &&
            R.equal(R.get(m, 'to_handle'), dest)
          )
        )
          continue
        yield m
      }
    })(),
  )
  replies = Array.from(
    (function* (): Generator<any> {
      for (const m of R.items(mail)) {
        if (!R.equal(R.get(m, 'thread_id'), R.at(j, 'ref'))) continue
        yield m
      }
    })(),
  )
  if (R.len(sent) !== 1 || R.len(replies) !== 1) {
    return null
  }
  r = R.at(replies, 0)
  role = R.at(j, 'role')
  if (
    R.equal(R.get(r, 'run_id'), run) &&
    R.get(r, 'type') === 'status' &&
    R.equal(R.get(r, 'from_handle'), dest) &&
    R.has([source, 'run:' + run], R.get(r, 'to_handle')) &&
    R.nonempty(R.get(r, 'delivered_at')) &&
    !R.nonempty(R.get(r, 'payload')) &&
    R.get(r, 'sequence', 0) > R.at(R.at(sent, 0), 'sequence') &&
    R.equal(
      R.get(r, 'body'),
      R.str(role) +
        ' ended its turn without answering your question, so do it yourself or tell your owner that ' +
        R.str(role) +
        " couldn't take it.",
    )
  ) {
    return R.get(r, 'id')
  }
  return null
}

export function probe(exe: any, t: any, j: any): any {
  let box: any, call: any, card: any, page: any, reply: any

  call = (...a: any[]) => coord.cli(exe, ...R.items(a))
  box = call('orchestration', 'inbox', '--run', R.at(t, 'run'), '--full', '--limit', 100)
  reply = receipt(t, j, R.at(box, 'messages'))
  if (!R.nonempty(reply)) {
    return null
  }
  if (!R.nonempty(readonly(t, j))) {
    return { inspect: '有写入或身份等资源，保留占用' }
  }
  page = call('bot', 'chats', '--bot', R.at(j, 'role'), '--all')
  if (!R.equal(R.get(page, 'bot'), R.at(j, 'role')) || R.nonempty(R.get(page, 'truncated'))) {
    return null
  }
  if (
    R.any(
      (function* (): Generator<any> {
        for (const x of R.items(R.at(page, 'chats'))) {
          yield R.chain(
            () => R.equal(R.at(x, 'id'), R.at(j, 'chat')),
            () => !R.nonempty(R.get(x, 'closed')),
          )
        }
      })(),
    )
  ) {
    return { inspect: '聊天仍可用，核实后由原协调者处理' }
  }
  try {
    call('agent', 'show', 'orca_session_id:' + R.at(j, 'chat'))
    return { inspect: '仍能定位会话，请核查执行状态' }
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    if (!(_caught instanceof R.CliError)) throw _caught
    const e = _caught
    if (e.code !== 'agent_unknown') {
      throw _caught
    }
  }
  card = coord.manager_item(exe, t, true)
  if (R.equal(R.at(card, 'title'), R.at(t, 'title'))) {
    return { card: card, reply: reply }
  }
  return null
}

export function retire(db: any, expected: any, key: any, proof: any): any {
  let before: any, card: any, closed: any, ev: any, j: any, note: any, t: any, ts: any

  t = R.get(projects.tickets(db), R.at(expected, 'item'))
  if (
    !R.equal(t, expected) ||
    R.has(R.union(rd.CLOSED, rd.HOLD), R.at(t, 'stage')) ||
    R.nonempty(R.get(t, 'approval'))
  ) {
    return false
  }
  j = R.at(R.at(t, 'jobs'), key)
  if (!R.nonempty(readonly(t, j)) || !R.nonempty(R.get(j, 'chat')) || !R.nonempty(R.get(j, 'ref'))) {
    return false
  }
  if (
    R.any(
      (function* (): Generator<any> {
        for (const group of [
          R.at(t, 'jobs'),
          rd.waits(t),
          R.get(t, 'handoffs', {}),
          R.get(t, 'checkStop', {}),
        ]) {
          for (const x of R.items(R.values(group))) {
            yield R.equal(R.get(x, 'parentRef'), R.at(j, 'ref'))
          }
        }
      })(),
    )
  ) {
    return false
  }
  card = R.at(proof, 'card')
  if (R.at(card, 'version') < R.get(schedule.native(db, R.at(t, 'item')), 'nativeVersion', 0)) {
    return false
  }
  closed = R.has(rd.CLOSED, R.at(card, 'status'))
  if (
    R.nonempty(closed) &&
    (R.len(R.at(t, 'jobs')) > 1 ||
      R.nonempty(rd.waits(t)) ||
      R.nonempty(R.get(t, 'checkStop')) ||
      R.nonempty(R.get(t, 'handoffs')))
  ) {
    return false
  }
  before = rd.available(db, rd.rows(db))
  rd.import_native(db, { botId: R.at(R.at(card, 'owner'), 'botId'), items: [card] })
  note = '原岗位本轮无答复且会话已失效。只读名额已释放，未交付。'
  ts = rd.now()
  ev = {
    op: 'release',
    job: key,
    item: R.at(t, 'item'),
    rev: R.at(t, 'rev'),
    version: R.at(t, 'version'),
    ref: R.at(j, 'ref'),
    event: 'orphan-' + R.at(proof, 'reply'),
    confirmed: true,
    completed: false,
    note: note,
    source: 'scheduler',
    replyRef: R.at(proof, 'reply'),
  }
  rd.apply(t, ev, rd.rows(db), db)
  t['rev'] = R.at(t, 'rev') + 1
  R.update(t, { updated: ts, nativeVersion: R.at(card, 'version') })
  if (R.nonempty(closed)) {
    R.pop(t, 'checkStop', null)
    R.update(t, {
      stage: R.at(card, 'status'),
      synced: R.at(t, 'rev'),
      owner: '研发总负责人',
      externalClosure: true,
      next: '原生事项已结束。本轮缺少交付证据，未判通过。',
    })
    ev['externalClosure'] = R.at(card, 'status')
  } else {
    t['next'] = note + '原负责人核实检查点后按 checked 接续。'
  }
  db.execute('UPDATE tickets SET data=? WHERE id=?', [rd.dump(t), R.at(t, 'item')])
  db.execute('INSERT INTO events VALUES(?,?,?,?)', [R.at(ev, 'event'), R.at(t, 'item'), ts, rd.dump(ev)])
  schedule.notifications(db, before, rd.available(db, rd.rows(db)))
  return true
}

// Orca I/O happens outside SQLite write transactions. Unknowns never free a slot.
export function inspect(
  home: any,
  exe: any = null,
  apply: any = false,
  only: any = null,
  pressure: any = false,
): any {
  let db: any, info: any, j: any, key: any, out: any, proof: any, rows: any, t: any

  out = []
  {
    const _scope = R.scope(
      R.closing(R.sqlite3.connect(R.joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true })),
    )
    db = _scope.value
    let _success = true
    try {
      rows = projects.tickets(db)
      if (
        R.nonempty(pressure) &&
        R.sum(
          (function* (): Generator<any> {
            for (const t of R.items(R.values(rows))) {
              yield R.len(R.at(t, 'jobs'))
            }
          })(),
        ) < R.at(schedule.policy(db), 'maxExecutors')
      ) {
        return []
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  for (t of R.items(R.values(rows))) {
    if (R.nonempty(only) && !R.equal(only, R.at(t, 'item'))) {
      continue
    }
    for ([key, j] of R.items(R.entries(R.at(t, 'jobs')))) {
      if (
        !R.nonempty(R.get(j, 'ref')) ||
        !R.nonempty(R.get(j, 'chat')) ||
        !R.nonempty(R.get(t, 'coordinatorChat'))
      ) {
        continue
      }
      info = { item: R.at(t, 'item'), job: key }
      try {
        if (
          R.nonempty(pressure) &&
          R.total_seconds(
            R.subtract(
              R.datetime.datetime.now(R.datetime.timezone.utc),
              R.datetime.datetime.fromisoformat(
                R.first(
                  () => R.get(j, 'progressAt'),
                  () => R.at(j, 'since'),
                ),
              ),
            ),
          ) < 300
        ) {
          continue
        }
        proof = probe(exe, t, j)
        if (!R.nonempty(proof)) {
          continue
        }
        if (R.nonempty(R.get(proof, 'inspect'))) {
          info['inspect'] = R.at(proof, 'inspect')
        } else if (R.nonempty(apply)) {
          {
            const _scope = R.scope(ledger.transaction(home))
            db = _scope.value
            let _success = true
            try {
              info['released'] = retire(db, t, key, proof)
            } catch (error) {
              _success = false
              throw error
            } finally {
              _scope.finish(_success)
            }
          }
        } else {
          R.update(info, { eligible: true, native: R.at(R.at(proof, 'card'), 'status') })
        }
      } catch (_caught: any) {
        if (_caught instanceof R.Exit) throw _caught
        info['inspect'] = '证据不足，保留原占用'
      }
      out.push(info)
    }
  }
  return out
}
