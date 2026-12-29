import * as R from './runtime'
import * as retry from './followup'
import * as delivery from './delivery'
import * as devcheck from './devcheck'
import * as projects from './projects'
import * as rd from './rd'
import * as routing_policy from './routing_policy'

export const OPS: any = '实施运维工程师'
export const CHANNELS: any = new Set<any>(['ui', 'api', 'data', 'manual', 'source', 'mock', 'ops'])
export function define(t: any, x: any): any {
  let ac: any, c: any, cases: any, checks: any, key: any
  if (!R.has(x, 'cases')) {
    return null
  }
  cases = R.at(x, 'cases')
  projects.require(R.isKind(cases, 'dict') && R.nonempty(cases), '用例按稳定编号提供')
  for ([key, c] of R.items(R.entries(cases))) {
    routing_policy.safe(key, 64)
    projects.require(
      R.isKind(c, 'dict') &&
        R.equal(R.set(c), new Set<any>(['ac', 'via', 'action', 'expect'])) &&
        R.has(R.at(t, 'criteria'), R.at(c, 'ac')),
      '用例需要 ac、via、action、expect 并关联本批验收项',
    )
    projects.require(
      R.has(CHANNELS, R.at(c, 'via')),
      R.plus(key + ' 的 via 可选 ', R.join(', ', R.sorted([CHANNELS], {}))),
    )
    routing_policy.safe(R.at(c, 'action'))
    routing_policy.safe(R.at(c, 'expect'))
    if (R.has(R.get(t, 'cases', {}), key)) {
      projects.require(R.equal(R.at(R.at(t, 'cases'), key), c), '已冻结的用例变更走需求变更')
    }
  }
  R.update(R.setdefault(t, 'cases', {}), cases)
  for ([ac, checks] of R.items(R.entries(R.get(t, 'checks', {})))) {
    if (
      R.has(checks, 'flow') &&
      R.nonempty(R.get(R.get(t, 'review', {}), 'hasUI')) &&
      R.any(
        (function* (): Generator<any> {
          for (const c of R.items(R.values(R.at(t, 'cases')))) {
            yield R.equal(R.at(c, 'ac'), ac)
          }
        })(),
      )
    ) {
      projects.require(
        R.any(
          (function* (): Generator<any> {
            for (const c of R.items(R.values(R.at(t, 'cases')))) {
              yield R.chain(
                () => R.equal(R.at(c, 'ac'), ac),
                () => R.at(c, 'via') === 'ui',
              )
            }
          })(),
        ),
        ac + ' 缺少页面操作用例',
      )
    }
  }
  return null
}

export function prepare(t: any, x: any): any {
  let c: any, key: any, via: any
  define(t, x)
  if (!R.has(x, 'channels')) {
    return null
  }
  projects.require(
    !R.nonempty(R.get(t, 'history')) &&
      !R.nonempty(R.get(t, 'caseReport')) &&
      !R.nonempty(R.get(t, 'verification')) &&
      R.at(t, 'stage') === 'build' &&
      R.get(R.get(t, 'strategy', {}), 'workType') === 'verify',
    '仅首次只读核查候选前可更正结果项渠道',
  )
  routing_policy.safe(R.get(x, 'channelReason'))
  for ([key, via] of R.items(R.entries(R.at(x, 'channels')))) {
    c = R.get(R.get(t, 'cases', {}), key)
    projects.require(
      R.nonempty(c) &&
        R.equal(R.get(R.get(t, 'checks', {}), R.at(c, 'ac')), ['result']) &&
        R.has(['ops', 'manual'], via),
      '仅更正运维或人工核查的结果项，不能替代页面、逻辑或布局实测',
    )
    c['via'] = via
  }
  return null
}

export function usage_text(value: any): any {
  projects.require(R.isKind(value, 'str'), 'usage 需要脱敏操作说明文本')
  return routing_policy.safe(value, R.len(value))
}

export function record(t: any, j: any, x: any): any {
  let component: any,
    data: any,
    ended: any,
    key: any,
    old: any,
    pid: any,
    prefix: any,
    prev: any,
    r: any,
    results: any,
    retried: any,
    row: any,
    stamp: any,
    state: any,
    updates: any

  if (R.has(x, 'usage')) {
    projects.require(
      R.has(rd.ENGINEERS, R.at(j, 'role')) &&
        R.has(['build', 'fix'], R.at(t, 'stage')) &&
        R.nonempty(R.get(j, 'ref')) &&
        R.nonempty(R.get(x, 'completed')),
      '操作提示仅随已完成的开发回执传递',
    )
    R.setdefault(t, 'usage', {})[R.at(j, 'role')] = {
      text: usage_text(R.at(x, 'usage')),
      ac: R.first(
        () => R.get(j, 'scope'),
        () => R.at(t, 'criteria'),
      ),
    }
  }
  results = R.get(x, 'results')
  if (results !== null) {
    projects.require(
      R.equal(R.at(j, 'role'), rd.assignment(t)) &&
        (R.at(t, 'stage') === 'test' || R.nonempty(R.get(t, 'verification'))) &&
        R.nonempty(R.get(x, 'completed')) &&
        R.nonempty(R.get(j, 'ref')),
      '仅本轮实际验收回执可登记用例',
    )
    projects.require(
      R.isKind(results, 'dict') &&
        R.nonempty(results) &&
        R.within(R.set(results), R.set(R.get(t, 'cases', {}))),
      '用例编号不属于本轮',
    )
    for ([key, row] of R.items(R.entries(results))) {
      projects.require(
        R.isKind(row, 'dict') &&
          R.equal(R.set(row), new Set<any>(['via', 'status', 'actual', 'evidence'])) &&
          R.has(CHANNELS, R.at(row, 'via')) &&
          R.has(['PASS', 'FAIL', 'BLOCKED', 'UNTESTED'], R.at(row, 'status')),
        key + ' 需带 via、status、actual、evidence',
      )
      routing_policy.safe(R.at(row, 'actual'), 500)
      routing_policy.safe(R.at(row, 'evidence'), 500)
    }
    old = R.get(t, 'caseReport', {})
    prev = {}
    if (t.stage === 'test' && t.build?.caseDesign && !t.verification) retry.validateResults(t, j, results)
    if (retry.inherits(t, j)) {
      prev = R.record(
        (function* (): Generator<any> {
          for (const [k, v] of R.items(R.entries(R.at(old, 'results')))) {
            if (
              !(
                R.at(v, 'status') === 'PASS' &&
                old.refs?.[k] &&
                R.has(R.at(t, 'cases'), k) &&
                R.equal(R.at(v, 'via'), R.at(R.at(R.at(t, 'cases'), k), 'via'))
              )
            )
              continue
            yield [k, v]
          }
        })(),
      )
    }
    retried = {}
    if (
      R.equal(R.get(old, 'candidate'), R.get(t, 'candidate')) &&
      R.equal(R.get(old, 'version'), R.at(t, 'version'))
    ) {
      retried = {
        ...R.get(old, 'retested', {}),
        ...R.record(
          (function* (): Generator<any> {
            for (const k of R.items(results)) {
              if (!R.has(R.get(old, 'results', {}), k)) continue
              yield [k, R.at(R.at(R.at(old, 'results'), k), 'status')]
            }
          })(),
        ),
      }
    }
    t['caseReport'] = {
      retested: retried,
      scopeHash: retry.signature(t),
      ...(j.restartObserved ? { restart: { case: j.restartCase, from: j.before, to: j.after } } : {}),
      ref: R.at(j, 'ref'),
      version: R.at(t, 'version'),
      candidate: R.get(t, 'candidate'),
      role: R.at(j, 'role'),
      observed: R.get(j, 'after'),
      results: { ...prev, ...results },
      refs: R.record(
        (function* (): Generator<any> {
          for (const k of R.items(R.union(R.set(prev), R.set(results)))) {
            yield [k, R.has(results, k) ? R.at(j, 'ref') : R.at(R.at(old, 'refs'), k)]
          }
        })(),
      ),
    }
  }
  if (R.has(x, 'fixture')) {
    data = R.at(x, 'fixture')
    prefix = R.get(R.get(j, 'testData', {}), 'prefix')
    projects.require(
      R.nonempty(results) &&
        R.nonempty(prefix) &&
        R.isKind(data, 'dict') &&
        R.equal(R.set(data), new Set<any>(['name', 'method', 'retained', 'note'])) &&
        R.has(['copy', 'new'], R.at(data, 'method')) &&
        R.isKind(R.at(data, 'retained'), 'bool') &&
        R.nonempty(R.startswith(routing_policy.safe(R.at(data, 'name'), 180), prefix + '-')),
      '只登记本轮前缀的副本或独立新建对象，填写 name、method、retained 和 note',
    )
    routing_policy.safe(R.at(data, 'note'), 400)
    projects.require(
      R.at(data, 'method') !== 'copy' || R.nonempty(R.get(R.at(j, 'testData'), 'copyFrom')),
      '未指定复制来源',
    )
    R.at(t, 'caseReport')['fixture'] = data
  }

  updates = R.get(x, 'services')
  if (updates !== null) {
    projects.require(R.isKind(updates, 'dict') && R.nonempty(updates), 'services 按组件填写')
  }
  devcheck.record(t, j, x)
  if (updates === null) {
    projects.require(
      !(
        R.equal(R.get(j, 'role'), OPS) &&
        R.get(j, 'environmentMode') === 'exclusive' &&
        R.nonempty(R.get(x, 'completed'))
      ),
      '实施岗更新或复用后请附 services 回执。若阻塞请按实际停止状态登记',
    )
    return null
  }
  projects.require(
    R.has(R.union(rd.ENGINEERS, new Set<any>([OPS])), R.at(j, 'role')) &&
      (R.has(['build', 'fix'], R.at(t, 'stage')) || (t.stage === 'test' && !!j.restartFor)) &&
      R.has(['read', 'exclusive'], R.get(j, 'environmentMode')) &&
      R.nonempty(R.get(j, 'ref')) &&
      R.nonempty(R.get(x, 'completed')) &&
      R.nonempty(R.get(t, 'projectId')),
    '仅本项目已绑定环境的开发或实施岗可登记已核实的本机运行版本',
  )
  for ([component, r] of R.items(R.entries(updates))) {
    routing_policy.safe(component, 70)
    projects.require(
      R.isKind(r, 'dict') &&
        R.within(R.set(r), new Set<any>(['action', 'head', 'version', 'pid', 'health', 'state'])) &&
        R.has(['started', 'restarted', 'hot', 'reused', 'stopped', 'failed', 'observed'], R.get(r, 'action')),
      component + ' 需 action、pid、health、state 和实际 head 或独立 version',
    )
    if (R.at(j, 'environmentMode') === 'read' || R.nonempty(R.get(j, 'jointCheck'))) {
      projects.require(R.has(['observed', 'reused', 'failed'], R.at(r, 'action')), '只读诊断不能登记服务更新')
    }
    state = R.get(r, 'state', 'unknown')
    projects.require(
      R.has(['ready', 'degraded', 'down', 'unknown'], state),
      component + ' state 需 ready/degraded/down/unknown',
    )
    ended = R.has(['stopped', 'failed'], R.at(r, 'action'))
    if (R.nonempty(ended)) {
      projects.require(state !== 'ready', '停止或失败不能标就绪')
    }
    if (R.has(r, 'head')) {
      projects.require(
        R.equal(R.at(r, 'head'), R.at(R.at(t, 'workspace'), 'head')),
        component + ' 版本不符，记录实际 version 并报告差异',
      )
    }
    if (R.has(r, 'version')) {
      routing_policy.safe(R.at(r, 'version'), 180)
    }
    projects.require(
      R.nonempty(ended) || R.nonempty(R.get(r, 'head')) || R.nonempty(R.get(r, 'version')),
      component + ' 需要实际版本依据',
    )
    routing_policy.safe(R.get(r, 'health'), 500)
    pid = R.get(r, 'pid')
    projects.require(
      (R.nonempty(ended) && pid === null) || (R.isKind(pid, 'int') && 0 < pid && pid < 2 ** 32),
      component + ' 需要实际 pid',
    )
    stamp = R.nonempty(ended) ? null : delivery.process_stamp(pid)
    projects.require(R.nonempty(stamp) || R.nonempty(ended), '进程已退出，先核实运行结果')
    R.setdefault(t, 'services', {})[component] = {
      ...r,
      state: state,
      stamp: stamp,
      ref: R.at(j, 'ref'),
      environment: R.at(t, 'environment'),
      at: rd.now(),
    }
  }
  return null
}

export function services(t: any): any {
  let advice: any, k: any, live: any, out: any, r: any, state: any
  out = {}
  for ([k, r] of R.items(R.entries(R.get(t, 'services', {})))) {
    live = false
    if (
      R.nonempty(R.at(r, 'stamp')) &&
      R.equal(R.at(r, 'environment'), R.get(t, 'environment')) &&
      (!R.nonempty(R.get(r, 'head')) || R.equal(R.at(r, 'head'), R.get(R.get(t, 'workspace', {}), 'head')))
    ) {
      try {
        live = R.equal(delivery.process_stamp(R.at(r, 'pid')), R.at(r, 'stamp'))
      } catch (_caught: any) {
        if (_caught instanceof R.Exit) throw _caught
      }
    }
    state = R.get(r, 'state', 'unknown')
    if (R.nonempty(R.re.search('(?i)\\b(?:DOWN|503|OUT_OF_SERVICE)\\b', R.at(r, 'health')))) {
      state = 'down'
    }
    advice = '先核对版本、健康和影响范围，禁止直接重启'
    if (R.nonempty(live) && state === 'ready') {
      advice = '核对当前就绪及实际产物一致后复用'
    }
    out[k] = { ...r, state: state, advice: advice }
  }
  return out
}

export function gaps(t: any): any {
  let c: any, key: any, missing: any, r: any, ref: any, report: any, results: any
  report = R.get(t, 'caseReport', {})
  ref = R.at(t, 'stage') === 'test' ? R.get(t, 'testRef') : R.get(R.get(t, 'inlineProof', {}), 'ref')
  results =
    R.nonempty(ref) &&
    R.equal(R.get(report, 'ref'), ref) &&
    R.equal(R.get(report, 'version'), R.at(t, 'version'))
      ? R.get(report, 'results', {})
      : {}
  missing = {}
  for ([key, c] of R.items(R.entries(R.get(t, 'cases', {})))) {
    r = R.get(results, key, {})
    if (R.get(r, 'status') !== 'PASS') {
      missing[key] = R.get(r, 'status', '缺结果')
    } else if (!R.equal(R.at(r, 'via'), R.at(c, 'via'))) {
      missing[key] = R.plus('需 ' + R.at(c, 'via') + '，实测 ', R.at(r, 'via'))
    }
  }
  return missing
}
