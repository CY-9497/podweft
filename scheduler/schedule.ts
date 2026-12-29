import { Store } from '../engine/store'
import { mirror, queueSnapshot } from '../engine/queue'
import type { QueueTicket, Request } from '../engine/model'
import { permits, unmet, planQueue } from '../engine/queue-policy'
export { fences } from '../engine/queue-policy'
import * as R from './runtime'
import * as account_pool from './account_pool'
import * as coord from './coord'
import * as ledger from './ledger'
import * as projects from './projects'
import * as rd from './rd'

export const native = (db: R.Connection, n: number) => mirror(new Store(db.db), n) ?? {}
export const allowed = (db: R.Connection, t: QueueTicket) => permits(t, native(db, t.item))
export const prerequisites = (t: QueueTicket, data: readonly QueueTicket[]) =>
  unmet(t, new Map(data.map((d) => [d.item, d])))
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

export function policy(db: any): any {
  return R.union(
    { maxExecutors: 3, offerSeconds: 180, agingMinutes: 30 },
    R.get(projects.config(db), 'policy', {}),
  )
}

function snapshot(db: R.Connection, tickets: readonly QueueTicket[], request?: Request) {
  const { native, needsPool } = queueSnapshot(new Store(db.db), tickets, request)
  let inventory = new Map<string, string[]>()
  if (needsPool) {
    try {
      inventory = new Map(Object.entries<string[]>(account_pool.inventory(db)))
    } catch (error) {
      // A broken pool must not lock the user out of unrelated non-account work.
      if (!(error instanceof R.ValueError)) throw error
    }
  }
  return planQueue({
    tickets,
    native,
    request,
    inventory,
    projects: projects.config(db),
    held: account_pool.holds(db),
    now: R.time.time(),
  })
}
export const plan = (db: R.Connection, tickets: readonly QueueTicket[], request?: Request) =>
  snapshot(db, tickets, request).grants
export const available = (db: R.Connection, tickets: readonly QueueTicket[]) => snapshot(db, tickets).ready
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
    'accountCount',
    'restartCase',
    'restartFor',
    'fullRetest',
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
    if (w.accountCount === 2)
      projects.require(
        new Set(account_pool.inventory(db)[w.pool]).size >= 2,
        '该站点未登记足够的独立测试身份，请保留跨身份缺口，不轮换试用',
      )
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
