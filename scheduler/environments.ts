import * as R from './runtime'
import * as ops_guard from './ops_guard'
import * as projects from './projects'

export function origin(value: any): any {
  let u: any
  u = R.urlsplit(value)
  projects.require(
    R.has(['https', 'http'], u.scheme) &&
      R.nonempty(u.hostname) &&
      u.username === null &&
      u.password === null,
    '请输入明确的 HTTP(S) 站点',
  )
  return R.plus(u.scheme + '://', R.lower(u.netloc))
}

export function select(db: any, pid: any, name: any = null): any {
  let cfg: any, _default: any, e: any, rows: any
  _default = R.at(R.at(R.at(projects.config(db), 'projects'), pid), 'environment')
  cfg = projects.config(db, 'environments')
  name = R.first(
    () => name,
    () => _default,
  )
  rows = R.get(cfg, 'environments', {})
  projects.require(
    R.has(rows, name) &&
      (!R.nonempty(R.get(R.at(rows, name), 'projects')) || R.has(R.at(R.at(rows, name), 'projects'), pid)) &&
      (R.equal(name, _default) || R.has(R.get(R.at(rows, name), 'projects', []), pid)),
    '环境未登记或与项目不符',
  )
  e = R.at(rows, name)
  projects.require(
    R.get(e, 'mode') === 'single' && R.nonempty(R.get(e, 'services')),
    '环境必须有可协调的服务',
  )
  return e
}

export function lookup(db: any, x: any): any {
  let base: any,
    cfg: any,
    _default: any,
    e: any,
    ids: any,
    item: any,
    k: any,
    key: any,
    matches: any,
    name: any,
    pid: any,
    prop: any,
    result: any,
    source: any,
    system: any
  pid = projects.match(db, R.at(x, 'projectId'))
  cfg = projects.config(db, 'environments')
  _default = R.at(R.at(R.at(projects.config(db), 'projects'), pid), 'environment')
  ids = Array.from(
    (function* (): Generator<any> {
      for (const [k, v] of R.items(R.entries(R.at(cfg, 'environments')))) {
        if (!(R.equal(k, _default) || R.has(R.get(v, 'projects', []), pid))) continue
        yield k
      }
    })(),
  )
  name = R.get(x, 'environment')
  if (R.has(x, 'entry')) {
    matches = Array.from(
      (function* (): Generator<any> {
        for (const k of R.items(ids)) {
          if (!R.equal(origin(R.at(select(db, pid, k), 'entry')), origin(R.at(x, 'entry')))) continue
          yield k
        }
      })(),
    )
    projects.require(
      R.len(matches) === 1 && (!R.nonempty(name) || R.equal(name, R.at(matches, 0))),
      '入口不唯一或与环境不符，先核对项目及实际运行站点',
    )
    name = R.at(matches, 0)
  }
  if (!R.nonempty(name)) {
    return {
      projectId: pid,
      default: _default,
      choices: Array.from(
        (function* (): Generator<any> {
          for (const k of R.items(ids)) {
            yield { environment: k, entry: origin(R.at(select(db, pid, k), 'entry')) }
          }
        })(),
      ),
    }
  }
  e = select(db, pid, name)
  result = {
    projectId: pid,
    environment: name,
    entry: origin(R.at(e, 'entry')),
    services: R.at(e, 'services'),
  }
  if (R.has(R.get(cfg, 'upstreams', {}), name)) {
    result['upstream'] = R.at(R.at(cfg, 'upstreams'), name)
  }
  for (k of ['localAI', 'nginx', 'fallback', 'note']) {
    if (R.has(e, k)) {
      result[k] = R.at(e, k)
    }
  }
  for ([key, source] of R.items(R.entries(R.get(e, 'systems', {})))) {
    if (R.nonempty(R.get(x, 'system')) && !R.equal(key, R.at(x, 'system'))) {
      continue
    }
    system = R.at(R.at(cfg, 'systems'), R.at(source, 'site'))
    base = origin(R.at(system, 'url'))
    item = { entry: base }
    if (R.has(['jenkins', 'k8s'], key)) {
      item['policy'] = ops_guard.POLICY
      item['access'] = R.get(system, 'access', 'read-only')
      item['mutation'] = R.get(system, 'mutation', 'ask-each-time')
      for (k of ['cluster', 'workspace']) {
        if (R.has(system, k)) {
          item[k] = R.at(system, k)
        }
      }
      if (key === 'jenkins') {
        for (k of ['branchParameter', 'release']) {
          if (R.has(source, k)) {
            item[k] = R.at(source, k)
          }
        }
      }
    }
    if (R.nonempty(R.get(system, 'poolRef'))) {
      item['accountPool'] = origin(R.at(system, 'poolRef'))
    }
    for (prop of [
      'namespace',
      'group',
      'dataIds',
      'jobs',
      'workloads',
      'logHint',
      'note',
      'webRoot',
      'routes',
      'project',
    ]) {
      if (R.has(source, prop)) {
        item[prop] = R.at(source, prop)
      }
    }
    R.setdefault(result, 'systems', {})[key] = item
  }
  if (R.nonempty(R.get(x, 'system'))) {
    projects.require(R.nonempty(R.get(result, 'systems')), '此环境未登记该系统，核实后再查')
  }
  return result
}
