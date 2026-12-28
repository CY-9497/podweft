import * as R from './runtime'
import * as account_pool from './account_pool'
import * as coord from './coord'
import * as ledger from './ledger'
import * as projects from './projects'
import * as rd from './rd'

export function native(db: any, n: any): any {
  let row: any
  if (!R.nonempty(db.execute("SELECT 1 FROM sqlite_master WHERE name='native'").fetchone())) {
    return {}
  }
  row = db.execute('SELECT data,version FROM native WHERE id=?', [n]).fetchone()
  return R.nonempty(row) ? { ...R.json.loads(R.at(row, 0)), nativeVersion: R.at(row, 1) } : {}
}

export function allowed(db: any, t: any): any {
  let r: any
  r = native(db, R.at(t, 'item'))
  if (!R.nonempty(r)) {
    return true
  }
  if (
    R.nonempty(R.get(r, 'chat')) &&
    R.nonempty(R.get(t, 'coordinatorChat')) &&
    !R.equal(R.at(t, 'coordinatorChat'), R.at(r, 'chat'))
  ) {
    return false
  }
  if (
    !R.equal(R.at(r, 'title'), R.at(t, 'title')) ||
    R.has(['canceled', 'done', 'needs-you', 'paused'], R.at(r, 'status'))
  ) {
    return false
  }
  if (R.at(r, 'status') === 'planned' && R.nonempty(R.get(t, 'startedNative'))) {
    return false
  }
  if (
    R.at(r, 'status') === 'planned' &&
    R.get(t, 'nativeVersion', R.at(r, 'nativeVersion')) < R.at(r, 'nativeVersion')
  ) {
    return false
  }
  if (
    R.at(r, 'status') === 'waiting' &&
    !(
      R.nonempty(R.get(t, 'slotWait')) ||
      R.nonempty(R.get(t, 'accountWait')) ||
      R.nonempty(R.get(t, 'workspaceWait')) ||
      R.nonempty(R.get(t, 'waitingGrant'))
    )
  ) {
    return false
  }
  return true
}

export function prerequisites(t: any, data: any): any {
  let by_id: any
  by_id = R.record(
    (function* (): Generator<any> {
      for (const o of R.items(data)) {
        yield [R.at(o, 'item'), o]
      }
    })(),
  )
  return Array.from(
    (function* (): Generator<any> {
      for (const n of R.items(R.get(t, 'dependsOn', []))) {
        if (
          !(
            R.get(R.get(by_id, n, {}), 'stage') !== 'done' ||
            R.nonempty(R.get(R.at(by_id, n), 'reportedFailures')) ||
            R.nonempty(R.get(R.at(by_id, n), 'externalClosure')) ||
            !R.equal(R.get(R.get(t, 'dependencyVersions', {}), R.str(n)), R.at(R.at(by_id, n), 'version'))
          )
        )
          continue
        yield n
      }
    })(),
  )
}

export function depend(t: any, x: any, data: any): any {
  let by_id: any, i: any, pending: any, seen: any, targets: any
  targets = R.at(x, 'items')
  projects.require(
    R.isKind(targets, 'list') &&
      R.all(
        (function* (): Generator<any> {
          for (const i of R.items(targets)) {
            yield R.isKind(i, 'int')
          }
        })(),
      ) &&
      !R.nonempty(R.at(t, 'jobs')),
    '依赖使用事项编号数组，先结束在途工作',
  )
  by_id = R.record(
    (function* (): Generator<any> {
      for (const o of R.items(data)) {
        yield [R.at(o, 'item'), o]
      }
    })(),
  )
  pending = R.list(targets)
  seen = R.set()
  while (R.nonempty(pending)) {
    i = R.pop(pending)
    projects.require(R.has(by_id, i) && !R.equal(i, R.at(t, 'item')), '依赖不存在或形成循环')
    if (!R.has(seen, i)) {
      R.add(seen, i)
      R.extend(pending, R.get(R.at(by_id, i), 'dependsOn', []))
    }
  }
  t['dependsOn'] = R.sorted([R.set(targets)], {})
  t['dependencyVersions'] = R.record(
    (function* (): Generator<any> {
      for (const i of R.items(targets)) {
        yield [R.str(i), R.at(R.at(by_id, i), 'version')]
      }
    })(),
  )
  return null
}

export function fences(data: any): any {
  return Array.from(
    (function* (): Generator<any> {
      for (const t of R.items(data)) {
        for (const j of R.items(R.values(R.get(t, 'checkStop', {})))) {
          yield Array.from(
            (function* (): Generator<any> {
              for (const a of R.items(R.at(j, 'resources'))) {
                if (!!R.nonempty(R.startswith(a, ['slot:', 'account:']))) continue
                yield a
              }
            })(),
          )
        }
      }
    })(),
  )
}

export function policy(db: any): any {
  return R.union(
    { maxExecutors: 3, offerSeconds: 180, agingMinutes: 30 },
    R.get(projects.config(db), 'policy', {}),
  )
}

export function rank(t: any, w: any, p: any, ts: any): any {
  let age: any
  age = R.max([0, R.subtract(ts, R.get(w, 'since', ts))], {})
  return [
    R.max(
      [
        0,
        R.subtract(
          R.int(R.at(R.at(t, 'priority'), 1)),
          R.int(Math.floor(age / (60 * R.at(p, 'agingMinutes')))),
        ),
      ],
      {},
    ),
    R.get(w, 'since', 0),
    R.at(t, 'item'),
  ]
}

export function plan(db: any, data: any, extra: any = null): any {
  let account: any,
    blocked: any,
    busy: any,
    candidates: any,
    free: any,
    job: any,
    p: any,
    r: any,
    running: any,
    selected: any,
    slots: any,
    t: any,
    ts: any,
    w: any,
    waits: any

  p = policy(db)
  ts = R.time.time()
  running = Array.from(
    (function* (): Generator<any> {
      for (const t of R.items(data)) {
        for (const j of R.items(R.values(R.at(t, 'jobs')))) {
          yield R.at(j, 'resources')
        }
      }
    })(),
  )
  slots = R.subtract(R.at(p, 'maxExecutors'), R.len(running))
  busy = R.plus(
    R.plus(running, fences(data)),
    Array.from(
      (function* (): Generator<any> {
        for (const t of R.items(data)) {
          if (!R.nonempty(R.get(t, 'opsRunning'))) continue
          yield R.at(R.at(t, 'opsRunning'), 'resources')
        }
      })(),
    ),
  )
  blocked = account_pool.holds(db)
  candidates = []
  for (t of R.items(data)) {
    if (
      R.has(R.union(rd.HOLD, rd.CLOSED), R.at(t, 'stage')) ||
      R.nonempty(R.get(t, 'checkStop')) ||
      R.nonempty(R.get(t, 'recoveryLimit')) ||
      R.nonempty(prerequisites(t, data))
    ) {
      continue
    }
    waits = rd.waits(t)
    if (R.nonempty(extra) && R.equal(R.at(extra, 0), R.at(t, 'item')) && !R.has(waits, R.at(extra, 1))) {
      waits[R.at(extra, 1)] = R.at(extra, 2)
    }
    if (!R.nonempty(waits) || !R.nonempty(allowed(db, t))) {
      continue
    }
    for ([job, w] of R.items(R.entries(waits))) {
      candidates.push([rank(t, w, p, ts), job, t, w])
    }
  }
  selected = []
  for ([, job, t, w] of R.items(
    R.sorted([candidates], {
      key: (a: any) => [R.bool(R.get(R.at(a, 3), 'deferred')), R.at(a, 0), R.at(a, 1)],
    }),
  )) {
    if (slots <= 0) {
      break
    }
    r = R.list(R.at(w, 'resources'))
    account = null
    if (R.nonempty(R.get(w, 'pool'))) {
      try {
        free = R.get(account_pool.inventory(db), R.at(w, 'pool'), [])
      } catch (_caught: any) {
        if (_caught instanceof R.Exit) throw _caught
        continue
      }
      account = R.next(
        (function* (): Generator<any> {
          for (const a of R.items(free)) {
            if (
              !(
                !R.has(blocked, a) &&
                !R.any(
                  (function* (): Generator<any> {
                    for (const b of R.items(busy)) {
                      yield R.has(b, a)
                    }
                  })(),
                )
              )
            )
              continue
            yield a
          }
        })(),
        null,
      )
      if (!R.nonempty(account)) {
        continue
      }
      r.push(account)
    }
    if (
      R.any(
        (function* (): Generator<any> {
          for (const a of R.items(r)) {
            for (const bag of R.items(busy)) {
              for (const b of R.items(bag)) {
                yield rd.overlap(a, b)
              }
            }
          }
        })(),
      )
    ) {
      continue
    }
    selected.push([
      {
        item: R.at(t, 'item'),
        job: job,
        version: R.at(t, 'version'),
        coordinatorChat: R.get(t, 'coordinatorChat'),
      },
      account,
    ])
    busy.push(r)
    slots = slots - 1
  }
  return selected
}

export function request(db: any, data: any, t: any, x: any, job: any, role: any, resources: any): any {
  let a: any,
    choice: any,
    host: any,
    i: any,
    k: any,
    kind: any,
    old: any,
    part: any,
    sep: any,
    tail: any,
    w: any

  old = R.get(rd.waits(t), job, {})
  for ([i, a] of R.items(R.enumerate(resources))) {
    ;[kind, part] = R.split(a, ':', 1)
    ;[host, sep, tail] = R.partition(part, '/')
    if (
      R.has(['service', 'service-read'], kind) &&
      R.has(R.get(policy(db), 'localHosts', []), host) &&
      R.nonempty(sep)
    ) {
      resources[i] = R.plus(kind + ':localhost/', tail)
    }
  }
  w = {
    role: role,
    resources: R.list(resources),
    note: rd.val(x, 'note'),
    since: R.get(old, 'since', R.time.time()),
  }
  for (k of [
    'jointCheck',
    'sharedLogic',
    'environmentMode',
    'chat',
    'replacementReason',
    'parentRef',
    'dataMode',
    'testData',
    'buildTool',
    'scope',
    'include',
  ]) {
    if (R.has(x, k)) {
      w[k] = R.at(x, k)
    }
  }
  if (R.has(x, 'accountPool')) {
    w['pool'] = R.at(x, 'accountPool')
    projects.require(
      !R.any(
        (function* (): Generator<any> {
          for (const a of R.items(resources)) {
            yield R.startswith(a, 'account:')
          }
        })(),
      ),
      '不能重复指定身份',
    )
    account_pool.allocate(db, data, R.at(w, 'pool'))
  }
  choice = R.next(
    (function* (): Generator<any> {
      for (const v of R.items(plan(db, data, [R.at(t, 'item'), job, w]))) {
        if (!(R.equal(R.at(R.at(v, 0), 'item'), R.at(t, 'item')) && R.equal(R.at(R.at(v, 0), 'job'), job)))
          continue
        yield v
      }
    })(),
    null,
  )
  if (!R.nonempty(choice)) {
    R.setdefault(t, R.has(w, 'pool') ? 'accountWait' : 'slotWait', {})[job] = w
    t['next'] = R.nonempty(prerequisites(t, data))
      ? '等待前置事项 ' + R.str(prerequisites(t, data))
      : '等待执行名额或共享资源，释放后按原任务续派'
    return [false, null]
  }
  if (R.nonempty(old)) {
    t['waitingGrant'] = true
  }
  return [true, R.at(choice, 1)]
}

export function pending(db: any): any {
  return Array.from(
    (function* (): Generator<any> {
      for (const row of R.items(db.execute("SELECT data FROM config WHERE name LIKE 'wake:%'"))) {
        yield R.json.loads(R.at(row, 0))
      }
    })(),
  )
}

// Unknown send outcomes stay visible and are never automatically replayed.
export function notifications(db: any, before: any, after: any, local: any = null): any {
  let dest: any, existing: any, record: any, wake: any

  wake = []
  existing = pending(db)
  for (record of R.items(existing)) {
    if (!R.has(after, R.at(record, 'target'))) {
      db.execute('DELETE FROM config WHERE name=?', ['wake:' + R.at(record, 'id')])
    }
  }
  for (dest of R.items(after)) {
    if (
      R.has(before, dest) ||
      !R.nonempty(R.at(dest, 'coordinatorChat')) ||
      R.equal(R.at(dest, 'item'), local)
    ) {
      continue
    }
    if (
      R.any(
        (function* (): Generator<any> {
          for (const r of R.items(existing)) {
            yield R.equal(R.at(r, 'target'), dest)
          }
        })(),
      )
    ) {
      continue
    }
    record = { id: R.uuid.uuid4().hex, target: dest, status: 'pending', since: R.time.time() }
    projects.put(db, 'wake:' + R.at(record, 'id'), record)
    wake.push(dest)
  }
  return wake
}

export function deliver(home: any, exe: any, dest: any): any {
  let answer: any, db: any, key: any, r: any

  {
    const _scope = R.scope(ledger.transaction(home))
    db = _scope.value
    let _success = true
    try {
      r = R.next(
        (function* (): Generator<any> {
          for (const r of R.items(pending(db))) {
            if (!(R.equal(R.at(r, 'target'), dest) && R.at(r, 'status') === 'pending')) continue
            yield r
          }
        })(),
        null,
      )
      if (!R.nonempty(r)) {
        return '已由其他事件处理'
      }
      r['status'] = 'verify'
      key = 'wake:' + R.at(r, 'id')
      projects.put(db, key, r)
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  answer = coord.signal(exe, dest)
  {
    const _scope = R.scope(ledger.transaction(home))
    db = _scope.value
    let _success = true
    try {
      if (R.nonempty(projects.get(db, key))) {
        r['status'] = 'sent'
        projects.put(db, key, r)
      }
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return answer
}

// Called only by real manager turns. Expire stale offers, not live jobs.
export function reconcile(db: any): any {
  let before: any, data: any, dst: any, r: any, t: any, w: any

  data = rd.rows(db)
  before = rd.available(db, data)
  for (r of R.items(pending(db))) {
    if (
      R.at(r, 'status') !== 'sent' ||
      R.subtract(R.time.time(), R.at(r, 'since')) < R.at(policy(db), 'offerSeconds')
    ) {
      continue
    }
    dst = R.at(r, 'target')
    t = R.next(
      (function* (): Generator<any> {
        for (const t of R.items(data)) {
          if (!R.equal(R.at(t, 'item'), R.at(dst, 'item'))) continue
          yield t
        }
      })(),
      null,
    )
    if (!R.nonempty(t)) {
      continue
    }
    w = R.get(rd.waits(t), R.at(dst, 'job'))
    if (R.nonempty(w) && !R.nonempty(R.get(w, 'deferred'))) {
      R.update(w, { since: R.time.time(), deferred: true })
      db.execute('UPDATE tickets SET data=? WHERE id=?', [rd.dump(t), R.at(t, 'item')])
      r['status'] = 'verify'
      projects.put(db, 'wake:' + R.at(r, 'id'), r)
    }
  }
  notifications(db, before, rd.available(db, data))
  return pending(db)
}
