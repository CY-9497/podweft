import * as R from './runtime'
import * as projects from './projects'
import * as rd from './rd'
import * as routing_policy from './routing_policy'

export function reset(t: any, nodes: any): any {
  let after: any,
    changed: any,
    graph: any,
    job: any,
    k: any,
    minutes: any,
    node: any,
    old: any,
    order: any,
    prev: any

  projects.require(
    R.at(t, 'stage') === 'build' &&
      !R.nonempty(R.get(t, 'verification')) &&
      !R.nonempty(R.get(t, 'smallBatch')) &&
      !R.nonempty(R.at(t, 'jobs')) &&
      !R.nonempty(rd.waits(t)) &&
      !R.nonempty(R.get(t, 'checkStop')) &&
      !R.nonempty(R.get(t, 'handoffs')) &&
      !R.nonempty(R.get(t, 'changeDraft')),
    '仅在常规实施阶段的安全点调整依赖，保留当前在途工作',
  )
  projects.require(R.isKind(nodes, 'list'), '节点应为数组，空数组停用建议')
  if (!R.nonempty(nodes)) {
    R.pop(t, 'graph', null)
    return null
  }
  graph = {}
  for (node of R.items(nodes)) {
    projects.require(
      R.isKind(node, 'dict') &&
        R.within(R.set(node), new Set<any>(['job', 'role', 'artifact', 'after', 'minutes'])),
      '只接收产物依赖，不接收操作指令',
    )
    job = routing_policy.safe(R.get(node, 'job'), 72)
    projects.require(!R.has(graph, job) && R.has(rd.SPECIALISTS, R.get(node, 'role')), '节点重复或岗位无效')
    after = R.nonempty(R.get(node, 'after')) ? rd.names(node, 'after') : []
    projects.require(R.isKind(R.get(node, 'after', []), 'list'), '前置任务使用数组')
    minutes = R.get(node, 'minutes', 1)
    projects.require(R.isKind(minutes, 'int') && minutes > 0, '耗时估计使用正整数')
    graph[job] = {
      role: R.at(node, 'role'),
      after: after,
      artifact: routing_policy.safe(R.get(node, 'artifact'), 140),
      minutes: minutes,
    }
  }
  projects.require(
    R.all(
      (function* (): Generator<any> {
        for (const n of R.items(R.values(graph))) {
          for (const a of R.items(R.at(n, 'after'))) {
            yield R.has(graph, a)
          }
        }
      })(),
    ),
    '找不到前置任务',
  )
  try {
    order = R.list(
      R.TopologicalSorter(
        R.record(
          (function* (): Generator<any> {
            for (const [k, n] of R.items(R.entries(graph))) {
              yield [k, R.at(n, 'after')]
            }
          })(),
        ),
      ).static_order(),
    )
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    throw new R.ValueError('任务之间存在循环依赖')
  }
  old = R.get(t, 'graph', {})
  changed = R.set()
  if (R.equal(R.get(old, 'version'), R.at(t, 'version'))) {
    for (k of R.items(order)) {
      node = R.at(graph, k)
      prev = R.get(R.at(old, 'nodes'), k, {})
      if (
        R.any(
          (function* (): Generator<any> {
            for (const a of R.items(R.at(node, 'after'))) {
              yield R.has(changed, a)
            }
          })(),
        ) ||
        R.any(
          (function* (): Generator<any> {
            for (const f of ['artifact', 'after', 'role']) {
              yield !R.equal(R.get(prev, f), R.at(node, f))
            }
          })(),
        )
      ) {
        R.add(changed, k)
      } else if (R.nonempty(R.get(prev, 'proof'))) {
        node['proof'] = R.at(prev, 'proof')
      }
    }
  }
  for (k of R.items(R.reversed(order))) {
    R.at(graph, k)['remaining'] = R.plus(
      R.at(R.at(graph, k), 'minutes'),
      R.max(
        [
          (function* (): Generator<any> {
            for (const n of R.items(R.values(graph))) {
              if (!R.has(R.at(n, 'after'), k)) continue
              yield R.at(n, 'remaining')
            }
          })(),
        ],
        { default: 0 },
      ),
    )
  }
  t['graph'] = { nodes: graph, order: order, version: R.at(t, 'version') }
  return null
}

export function record(t: any, x: any, active: any): any {
  let g: any, key: any, node: any, nodes: any
  g = R.get(t, 'graph')
  if (!R.nonempty(g)) {
    return null
  }
  if (
    !R.equal(R.at(g, 'version'), R.at(t, 'version')) ||
    R.has(['done', 'canceled', 'test', 'fix', 'integrate'], R.at(t, 'stage'))
  ) {
    R.pop(t, 'graph', null)
    return null
  }
  if (R.at(t, 'stage') !== 'build' || !R.has(['release', 'checked'], R.at(x, 'op')) || !R.nonempty(active)) {
    return null
  }
  nodes = R.at(g, 'nodes')
  key = R.strip(R.at(x, 'job'))
  node = R.get(nodes, key)
  if (
    !R.nonempty(node) ||
    !R.equal(R.at(node, 'role'), R.get(active, 'role')) ||
    !R.nonempty(R.get(x, 'completed'))
  ) {
    return null
  }
  if (R.nonempty(R.get(active, 'jointCheck')) && R.get(x, 'smokeStatus') !== 'PASS') {
    return null
  }
  if (
    R.any(
      (function* (): Generator<any> {
        for (const row of R.items(R.get(R.get(t, 'regressions', {}), R.at(active, 'role'), []))) {
          yield R.at(row, 'status') !== 'PASS'
        }
      })(),
    )
  ) {
    return null
  }
  if (
    !R.nonempty(R.get(active, 'graphReady')) ||
    !R.all(
      (function* (): Generator<any> {
        for (const k of R.items(R.at(node, 'after'))) {
          yield R.get(R.at(nodes, k), 'proof')
        }
      })(),
    )
  ) {
    return null
  }
  if (R.isKind(R.get(x, 'evidence'), 'str') && R.nonempty(R.strip(R.at(x, 'evidence')))) {
    node['proof'] = R.at(x, 'event')
    R.pop(node, 'needsProof', null)
  } else {
    node['needsProof'] = true
  }
  return null
}

export function preview(t: any): any {
  let blocked: any,
    done: any,
    g: any,
    held: any,
    k: any,
    missing: any,
    need: any,
    node: any,
    nodes: any,
    ready: any,
    role: any,
    roles: any,
    selected: any,
    waiting: any

  g = R.get(t, 'graph')
  if (!R.nonempty(g) || !R.equal(R.at(g, 'version'), R.at(t, 'version')) || R.at(t, 'stage') !== 'build') {
    return {}
  }
  nodes = R.at(g, 'nodes')
  held = R.union(rd.waits(t), R.at(t, 'jobs'))
  blocked = R.bool(
    R.first(
      () => R.get(t, 'opsRunning'),
      () => R.get(t, 'opsGrant'),
      () => R.get(t, 'changeDraft'),
      () => R.get(t, 'checkStop'),
      () => R.get(t, 'recoveryLimit'),
      () => R.get(t, 'handoffs'),
      () => R.get(t, 'workspaceWait'),
    ),
  )
  ;[ready, done, missing, waiting] = [[], [], [], {}]
  roles = R.set(
    (function* (): Generator<any> {
      for (const v of R.items(R.values(held))) {
        yield R.at(v, 'role')
      }
    })(),
  )
  for (k of R.items(R.at(g, 'order'))) {
    node = R.at(nodes, k)
    if (R.nonempty(R.get(node, 'proof'))) {
      done.push(k)
    } else if (R.nonempty(R.get(node, 'needsProof'))) {
      missing.push(k)
    } else if (!R.has(held, k)) {
      need = Array.from(
        (function* (): Generator<any> {
          for (const dep of R.items(R.at(node, 'after'))) {
            if (!!R.nonempty(R.get(R.at(nodes, dep), 'proof'))) continue
            yield dep
          }
        })(),
      )
      if (R.nonempty(need)) {
        waiting[k] = need
      } else if (!R.nonempty(blocked) && !R.has(roles, R.at(node, 'role'))) {
        ready.push(k)
      }
    }
  }
  R.sort(ready, { key: (k: any) => -R.at(R.at(nodes, k), 'remaining') })
  selected = []
  for (k of R.items(ready)) {
    role = R.at(R.at(nodes, k), 'role')
    if (R.has(roles, role)) {
      continue
    }
    R.add(roles, role)
    selected.push(k)
  }
  return {
    graph: {
      advisory: true,
      ready: selected,
      done: done,
      waiting: waiting,
      needsProof: missing,
      active: Array.from(
        (function* (): Generator<any> {
          for (const k of R.items(held)) {
            if (!R.has(nodes, k)) continue
            yield k
          }
        })(),
      ),
    },
  }
}
