import type { QueueTicket } from '../engine/model'
import { canonical as canonicalSite, inventory as validateInventory, Invalid } from '../engine/config'
import { plan } from './schedule'
import * as R from './runtime'

export function canonical(name: string) {
  try {
    return canonicalSite(name)
  } catch (e) {
    throw new R.ValueError(e instanceof Invalid ? e.message : '账号池名称无效')
  }
}
type Login = { origin: string; user: string; password: string }
export function load(
  db: R.Connection,
  requested?: readonly [string, string],
): [Record<string, string[]>, Login | null] {
  const path = R.joinPath(
    R.Path(db.execute('PRAGMA database_list').fetchone()[2]).parent,
    'account-pools.json',
  )
  if (!path.exists()) return [{}, null]
  try {
    const doc = R.readUnique(path.read_text({ encoding: 'utf-8-sig' }))
    if (!doc || !R.isKind(doc.pools, 'dict')) throw new Invalid('请检查 pools 或 authDomain 配置')
    const sites = validateInventory(doc)
    let selected: Login | null = null
    if (requested) {
      const [site, alias] = requested
      const index = sites.get(site)?.indexOf(alias) ?? -1
      if (index !== -1 && site.includes('://')) {
        const key = Object.keys(doc.pools).find((k) => canonicalSite(k) === site)!
        const pair: string = doc.pools[key][index]
        const split = pair.indexOf('/')
        selected = { origin: site, user: pair.slice(0, split), password: pair.slice(split + 1) }
      }
    }
    return [Object.fromEntries(sites), selected]
  } catch (e) {
    throw new R.ValueError(e instanceof Invalid ? e.message : '请核对 account-pools.json 格式和可读性')
  }
}
export const inventory = (db: R.Connection) => load(db)[0]
export function assigned_login(db: R.Connection, job: { accountPool?: string; account?: string }) {
  if (!job.accountPool?.includes('://')) return null
  const [, login] = load(db, [job.accountPool, job.account ?? ''])
  if (!login) throw new R.ValueError('已分配账号发生变更，请重新核对派工')
  return login
}

export function holds(db: any): any {
  return R.record(
    (function* (): Generator<any> {
      for (const [k, v] of R.items(
        db.execute("SELECT name,data FROM config WHERE name GLOB 'hold:account:*'"),
      )) {
        yield [R.removeprefix(k, 'hold:'), R.json.loads(v)]
      }
    })(),
  )
}

export function clear(db: any, account: any, event: any): any {
  if (!R.nonempty(R.startswith(account, 'account:'))) {
    throw new R.ValueError('需给出原账号资源键')
  }
  if (!R.nonempty(event) || !R.equal(R.get(R.get(holds(db), account, {}), 'event'), event)) {
    throw new R.ValueError('待核实记录已变更，请重新核实')
  }
  db.execute('DELETE FROM config WHERE name=?', ['hold:' + account])
  return null
}

export function busy(data: any): any {
  return R.record(
    (function* (): Generator<any> {
      for (const t of R.items(data)) {
        for (const [k, j] of R.items(R.entries(R.at(t, 'jobs')))) {
          for (const a of R.items(R.at(j, 'resources'))) {
            if (!R.nonempty(R.startswith(a, 'account:'))) continue
            yield [a, { item: R.at(t, 'item'), job: k }]
          }
        }
      }
    })(),
  )
}

export function direct(db: any, resources: any): any {
  let a: any, blocked: any, domains: any, keys: any, managed: any, pools: any
  keys = Array.from(
    (function* (): Generator<any> {
      for (const a of R.items(resources)) {
        if (!R.nonempty(R.startswith(a, 'account:'))) continue
        yield a
      }
    })(),
  )
  if (!R.nonempty(keys)) {
    return null
  }
  blocked = holds(db)
  pools = inventory(db)
  managed = new Set<any>(
    (function* (): Generator<any> {
      for (const ids of R.items(R.values(pools))) {
        for (const a of R.items(ids)) {
          yield a
        }
      }
    })(),
  )
  domains = new Set<any>(
    (function* (): Generator<any> {
      for (const [k, ids] of R.items(R.entries(pools))) {
        if (!R.has(k, '://')) continue
        for (const a of R.items(ids)) {
          yield R.at(R.split(a, '/'), 0)
        }
      }
    })(),
  )
  for (a of R.items(keys)) {
    if (R.has(blocked, a)) {
      throw new R.ValueError('账号待核实，不可直接使用')
    }
    if (R.has(managed, a) || R.has(domains, R.at(R.split(a, '/'), 0))) {
      throw new R.ValueError('池内身份请按权限范围使用 accountPool 申请')
    }
  }
  return null
}

export function allocate(db: any, data: any, name: any): any {
  let pools: any, unavailable: any
  pools = inventory(db)
  if (!R.nonempty(R.get(pools, name))) {
    throw new R.ValueError('没有该范围的专用账号，请核实配置与权限，不改用其他身份')
  }
  unavailable = R.union(R.set(busy(data)), R.set(holds(db)))
  return R.next(
    (function* (): Generator<any> {
      for (const a of R.items(R.at(pools, name))) {
        if (!!R.has(unavailable, a)) continue
        yield a
      }
    })(),
    null,
  )
}

export function release(db: any, t: any, job: any, x: any): any {
  let a: any, keys: any, status: any
  keys = Array.from(
    (function* (): Generator<any> {
      for (const a of R.items(R.at(job, 'resources'))) {
        if (!R.nonempty(R.startswith(a, 'account:'))) continue
        yield a
      }
    })(),
  )
  if (!R.nonempty(keys)) {
    return null
  }
  status = R.get(x, 'accountStatus', R.nonempty(R.at(job, 'ref')) ? 'unknown' : 'unused')
  if (!R.has(['unused', 'logged-out', 'online', 'unknown'], status)) {
    throw new R.ValueError('需说明本次账号退出情况')
  }
  if (status === 'online' && (R.nonempty(R.get(x, 'completed')) || !R.nonempty(R.get(job, 'ref')))) {
    throw new R.ValueError('登录冲突不能当成交付')
  }
  if (R.has(['unknown', 'online'], status)) {
    for (a of R.items(keys)) {
      db.execute('INSERT OR REPLACE INTO config VALUES(?,?)', [
        'hold:' + a,
        R.json.dumps({ event: R.at(x, 'event'), item: R.at(t, 'item'), reason: status }),
      ])
    }
  }
  if (status === 'online' && R.nonempty(R.get(job, 'accountPool'))) {
    wait(
      t,
      R.strip(R.at(x, 'job')),
      R.at(job, 'accountPool'),
      R.at(job, 'role'),
      Array.from(
        (function* (): Generator<any> {
          for (const a of R.items(R.at(job, 'resources'))) {
            if (!!R.has(keys, a)) continue
            yield a
          }
        })(),
      ),
    )
  }
  return null
}

export function wait(t: any, job: any, pool: any, role: any, resources: any): any {
  R.setdefault(t, 'accountWait', {})[job] = { pool: pool, role: role, resources: resources }
  t['next'] = '等待匹配的测试账号，释放或核实后重查'
  return null
}

export function clear_wait(t: any, job: any): any {
  R.pop(R.get(t, 'accountWait', {}), job, null)
  if (!R.nonempty(R.get(t, 'accountWait'))) {
    R.pop(t, 'accountWait', null)
  }
  return null
}

// A patrol hint must match the next grant, including double-account jobs,
// other resource waits and the project's configured executor budget.
export function ready(db: R.Connection, data: readonly QueueTicket[]) {
  if (!data.some((t) => t.accountWait && Object.keys(t.accountWait).length)) return []
  const byId = new Map(data.map((t) => [t.item, t]))
  return [
    ...new Set(
      plan(db, data)
        .filter(([dest]) => byId.get(dest.item)?.accountWait?.[dest.job])
        .map(([dest]) => dest.item),
    ),
  ]
}

export function status(db: any, data: any): any {
  let a: any, accounts: any, keys: any, pending: any, pools: any, taken: any
  pools = inventory(db)
  pending = holds(db)
  taken = busy(data)
  keys = R.union(
    R.union(R.set(pending), R.set(taken)),
    new Set<any>(
      (function* (): Generator<any> {
        for (const ids of R.items(R.values(pools))) {
          for (const a of R.items(ids)) {
            yield a
          }
        }
      })(),
    ),
  )
  accounts = {}
  for (a of R.items(R.sorted([keys], {}))) {
    accounts[a] = R.has(taken, a)
      ? { state: 'busy', ...R.at(taken, a) }
      : R.has(pending, a)
        ? { state: 'verify', hold: R.at(pending, a) }
        : { state: 'free' }
  }
  return {
    pools: pools,
    accounts: accounts,
    ready: ready(db, data),
    waiting: Array.from(
      (function* (): Generator<any> {
        for (const t of R.items(data)) {
          if (!R.nonempty(R.get(t, 'accountWait'))) continue
          yield R.at(t, 'item')
        }
      })(),
    ),
  }
}
