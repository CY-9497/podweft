import * as R from './runtime'

export const PART: any = R.re.compile('[a-z0-9][a-z0-9_.-]{0,63}')
export function label(s: any, n: any): any {
  if (
    !R.isKind(s, 'str') ||
    !R.equal(R.len(R.split(s, '/')), n) ||
    !R.all(
      (function* (): Generator<any> {
        for (const q of R.items(R.split(s, '/'))) {
          yield PART.fullmatch(q)
        }
      })(),
    )
  ) {
    throw new R.ValueError('账号池只接受规范化的小写代号，不接受登录资料')
  }
  return s
}

export function canonical(name: any): any {
  let _default: any, host: any, port: any, url: any
  if (!R.isKind(name, 'str')) {
    throw new R.ValueError('账号池名称无效')
  }
  if (!R.has(name, '://')) {
    return label(name, 5)
  }
  try {
    url = R.urlsplit(name)
    host = R.first(
      () => url.hostname,
      () => '',
    )
    port = url.port
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    throw new R.ValueError('账号池网址格式不正确')
  }
  if (
    !R.has(['https', 'http'], url.scheme) ||
    !R.has(['', '/'], url.path) ||
    url.username !== null ||
    !R.nonempty(R.re.fullmatch('[a-z0-9.-]+', host)) ||
    R.has(name, '?') ||
    R.has(name, '#') ||
    port === 0 ||
    R.any(
      (function* (): Generator<any> {
        for (const c of R.items(name)) {
          yield R.isspace(c)
        }
      })(),
    ) ||
    R.has(name, '\\')
  ) {
    throw new R.ValueError('账号池请使用完整站点根地址，不含用户、路径、查询参数或片段')
  }
  _default = url.scheme === 'https' ? 443 : 80
  return R.plus(
    R.plus(url.scheme + '://', host),
    R.nonempty(port) && !R.equal(port, _default) ? ':' + R.str(port) : '',
  )
}

export function unique(entries: any): any {
  let result: any
  result = { ...entries }
  if (!R.equal(R.len(result), R.len(entries))) {
    throw new R.ValueError('账号配置包含重复分组')
  }
  return result
}

export function load(db: any, requested: any = null): any {
  let alias: any,
    aliases: any,
    cfg: any,
    code: any,
    domain: any,
    ids: any,
    name: any,
    pair: any,
    path: any,
    pools: any,
    pwd: any,
    raw: any,
    selected: any,
    sep: any,
    shared: any,
    user: any
  path = R.joinPath(
    R.Path(R.at(db.execute('PRAGMA database_list').fetchone(), 2)).parent,
    'account-pools.json',
  )
  if (!R.nonempty(path.exists())) {
    return [{}, null]
  }
  try {
    cfg = R.readUnique(path.read_text({ encoding: 'utf-8-sig' }))
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    throw new R.ValueError('请核对 account-pools.json 格式和可读性')
  }
  if (
    !R.isKind(cfg, 'dict') ||
    R.nonempty(R.subtract(R.set(cfg), new Set<any>(['pools', 'authDomain']))) ||
    !R.isKind(R.get(cfg, 'pools'), 'dict')
  ) {
    throw new R.ValueError('请检查 pools 或 authDomain 配置')
  }
  shared = R.has(cfg, 'authDomain') ? label(R.at(cfg, 'authDomain'), 1) : null
  pools = {}
  selected = null
  for ([raw, aliases] of R.items(R.entries(R.at(cfg, 'pools')))) {
    name = canonical(raw)
    if (R.has(pools, name)) {
      throw new R.ValueError('站点或分组重复')
    }
    if (!R.isKind(aliases, 'list')) {
      throw new R.ValueError('账号代号需为数组')
    }
    if (R.has(name, '://')) {
      if (!R.nonempty(shared)) {
        throw new R.ValueError('网址分组需声明 authDomain')
      }
      ids = []
      for (pair of R.items(aliases)) {
        if (!R.isKind(pair, 'str')) {
          throw new R.ValueError('站点账号需为字符串')
        }
        ;[user, sep, pwd] = R.partition(pair, '/')
        if (
          !R.nonempty(sep) ||
          !R.nonempty(pwd) ||
          !R.nonempty(R.strip(user)) ||
          !R.equal(user, R.strip(user)) ||
          R.any(
            (function* (): Generator<any> {
              for (const c of R.items(pair)) {
                yield R.ord(c) < 32
              }
            })(),
          )
        ) {
          throw new R.ValueError('站点登录资料格式无效，请检查分隔符和空值')
        }
        code = R.hashlib
          .sha256(R.encode(R.plus(shared + '\u0000', R.casefold(user))))
          .hexdigest()
          .slice(0, 24)
        alias = R.plus('account:' + shared + '/id-', code)
        ids.push(alias)
        if (R.equal(requested, [name, alias])) {
          selected = { origin: name, user: user, password: pwd }
        }
      }
    } else {
      domain = R.at(R.split(name, '/'), 0)
      if (R.equal(domain, shared)) {
        throw new R.ValueError('旧代号池与网址池不能混用同一认证域')
      }
      ids = Array.from(
        (function* (): Generator<any> {
          for (const a of R.items(aliases)) {
            yield R.plus('account:' + domain + '/', label(a, 1))
          }
        })(),
      )
    }
    if (!R.equal(R.len(ids), R.len(R.set(ids)))) {
      throw new R.ValueError('同一池中不能重复登记账号')
    }
    pools[name] = ids
  }
  return [pools, selected]
}

export function inventory(db: any): any {
  return R.at(load(db), 0)
}

export function assigned_login(db: any, job: any): any {
  let selected: any, site: any
  site = R.get(job, 'accountPool', '')
  if (!R.has(site, '://')) {
    return null
  }
  ;[, selected] = load(db, [site, R.at(job, 'account')])
  if (!R.nonempty(selected)) {
    throw new R.ValueError('已分配账号发生变更，请重新核对派工')
  }
  return selected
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

export function ready(db: any, data: any): any {
  let a: any, free: any, pools: any, result: any, t: any, unavailable: any, w: any
  if (
    !R.any(
      (function* (): Generator<any> {
        for (const t of R.items(data)) {
          yield R.get(t, 'accountWait')
        }
      })(),
    )
  ) {
    return []
  }
  try {
    pools = inventory(db)
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    return []
  }
  unavailable = R.union(R.set(busy(data)), R.set(holds(db)))
  free = R.subtract(
    3,
    R.sum(
      (function* (): Generator<any> {
        for (const t of R.items(data)) {
          yield R.len(R.at(t, 'jobs'))
        }
      })(),
    ),
  )
  result = []
  for (t of R.items(data)) {
    if (free <= 0) {
      break
    }
    if (!R.has(new Set<any>(['plan', 'build', 'test', 'fix', 'diagnose']), R.at(t, 'stage'))) {
      continue
    }
    for (w of R.items(R.values(R.get(t, 'accountWait', {})))) {
      a = R.next(
        (function* (): Generator<any> {
          for (const a of R.items(R.get(pools, R.at(w, 'pool'), []))) {
            if (!!R.has(unavailable, a)) continue
            yield a
          }
        })(),
        null,
      )
      if (R.nonempty(a)) {
        result.push(R.at(t, 'item'))
        R.add(unavailable, a)
        free = free - 1
        break
      }
    }
  }
  return result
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
