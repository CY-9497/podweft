import { matchesSmoke } from './case_changes'
import * as R from './runtime'
import * as delivery from './delivery'
import * as projects from './projects'
import * as rd from './rd'
import * as routing_policy from './routing_policy'
import * as task_graph from './task_graph'

export const FRONT: any = '前端工程师'
export const BACK: any = '后端工程师'
export const ROLES: any = new Set<any>([FRONT, BACK])
export function eligible(t: any): any {
  return R.chain(
    () => R.get(t, 'mode') === 'delivery',
    () => R.get(R.get(t, 'workspace', {}), 'mode') === 'write',
    () => R.has(['build', 'fix'], R.get(t, 'stage')),
    () => !R.nonempty(R.get(t, 'verification')),
    () => !R.has(['verify', 'research', 'maintenance'], R.get(R.get(t, 'strategy', {}), 'workType')),
  )
}

export function configure(t: any, x: any): any {
  let kind: any
  if (!R.has(x, 'integration')) {
    return null
  }
  kind = R.at(x, 'integration')
  projects.require(
    R.has(['ui', 'api', 'source'], kind) &&
      R.get(R.get(t, 'workspace', {}), 'mode') === 'write' &&
      R.get(x, 'verification', 'independent') === 'independent',
    'integration 仅用于独立验收前的代码任务，填 ui、api 或 source',
  )
  projects.require(
    kind !== 'api' ||
      !R.any(
        (function* (): Generator<any> {
          for (const c of R.items(R.values(R.get(t, 'cases', {})))) {
            yield R.at(c, 'via') === 'ui'
          }
        })(),
      ),
    '有页面用例时由前端牵头',
  )
  if (kind === 'source') {
    t['sourceReason'] = routing_policy.safe(R.get(x, 'sourceReason'))
    projects.require(
      !R.any(
        (function* (): Generator<any> {
          for (const c of R.items(R.values(R.get(t, 'cases', {})))) {
            yield R.has(['ui', 'api'], R.at(c, 'via'))
          }
        })(),
      ),
      '真实页面或接口用例不能降为纯源码验证',
    )
  }
  t['integration'] = kind
  return null
}

export function kind(t: any): any {
  let via: any
  via = new Set<any>(
    (function* (): Generator<any> {
      for (const c of R.items(R.values(R.get(t, 'cases', {})))) {
        yield R.at(c, 'via')
      }
    })(),
  )
  if (R.has(via, 'ui')) {
    return 'ui'
  }
  if (R.has(via, 'api')) {
    return R.get(t, 'integration') === 'ui' ? 'ui' : 'api'
  }
  if (R.nonempty(R.get(t, 'integration'))) {
    return R.at(t, 'integration')
  }
  if (R.equal(via, new Set<any>(['source']))) {
    return 'source'
  }
  return R.has(R.get(t, 'developers', {}), FRONT) ? 'ui' : 'api'
}

export function owner(t: any): any {
  return kind(t) === 'ui' ? FRONT : BACK
}

export function current(t: any): any {
  let w: any
  w = R.at(t, 'workspace')
  return {
    head: R.at(w, 'head'),
    version: R.at(t, 'version'),
    path: R.get(w, 'path'),
    environment: R.at(t, 'environment'),
    rounds: R.at(t, 'rounds'),
    criteria: R.list(R.at(t, 'criteria')),
    cases: R.sorted([R.get(t, 'cases', {})], {}),
  }
}

export function fresh(t: any, check_artifacts: any = true): any {
  let c: any, p: any, values: any

  p = R.get(t, 'smoke', {})
  if (!R.nonempty(p) || !matchesSmoke(t) || !R.equal(R.at(p, 'via'), kind(t))) {
    return false
  }
  values = R.get(R.at(p, 'observed'), 'components', [R.at(p, 'observed')])
  try {
    const stamps = R.processStamps(values.filter((v: any) => Object.hasOwn(v, 'pid')).map((v: any) => v.pid))
    for (c of R.items(values)) {
      if (R.has(c, 'pid') && !R.equal(stamps.get(R.at(c, 'pid')), R.get(c, 'stamp'))) {
        return false
      }
      if (
        R.nonempty(check_artifacts) &&
        R.has(c, 'artifact') &&
        !R.equal(projects.digest([R.Path(R.at(c, 'artifact'))]), R.at(c, 'digest'))
      ) {
        return false
      }
    }
    return true
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    return false
  }
  return null
}

export function changed(t: any): any {
  let w: any
  w = R.get(t, 'workspace', {})
  return R.bool(
    R.first(
      () => R.get(t, 'developers'),
      () =>
        R.chain(
          () => R.get(w, 'base'),
          () => !R.equal(R.get(w, 'head'), R.get(t, 'batchBase', R.at(w, 'base'))),
        ),
    ),
  )
}

// If the task becomes independent, keep only a proven runtime check, never a QA verdict.
export function transfer_self(t: any): any {
  let code: any, o: any, path: any, proof: any, results: any, role: any, v: any, w: any

  v = R.get(t, 'verification', {})
  if (R.get(v, 'kind') !== 'self') {
    return null
  }
  role = R.at(v, 'role')
  proof = R.get(t, 'inlineProof', {})
  if (!R.nonempty(proof)) {
    return null
  }
  R.setdefault(t, 'developers', {})[role] = {
    ref: R.at(proof, 'ref'),
    scope: R.at(t, 'criteria'),
    summary: R.at(proof, 'evidence'),
  }
  o = R.at(proof, 'observed')
  if (
    R.at(v, 'validation') !== 'runtime' ||
    !R.equal(role, owner(t)) ||
    !R.equal(R.at(proof, 'rounds'), R.at(t, 'rounds')) ||
    !R.equal(R.at(proof, 'version'), R.at(t, 'version')) ||
    R.nonempty(unfinished(t))
  ) {
    return null
  }
  results = R.get(R.get(t, 'caseReport', {}), 'results', {})
  if (
    R.any(
      (function* (): Generator<any> {
        for (const v of R.items(R.values(results))) {
          yield R.at(v, 'status') !== 'PASS'
        }
      })(),
    )
  ) {
    return null
  }
  if (
    R.any(
      (function* (): Generator<any> {
        for (const [k, _case] of R.items(R.entries(R.get(t, 'cases', {})))) {
          yield R.first(
            () => !R.has(results, k),
            () => R.at(R.at(results, k), 'status') !== 'PASS',
            () => !R.equal(R.at(R.at(results, k), 'via'), R.at(_case, 'via')),
          )
        }
      })(),
    )
  ) {
    return null
  }
  w = R.at(t, 'workspace')
  path = R.Path(R.at(w, 'path'))
  code = R.at(o, 'code')
  if (
    !R.equal(
      R.subtract(delivery.changed_files(path, R.at(code, 'base')), R.set(R.get(w, 'preserved', {}))),
      R.set(R.at(code, 'files')),
    ) ||
    !R.equal(delivery.file_states(path, R.at(code, 'files')), R.at(code, 'files'))
  ) {
    return null
  }
  t['smoke'] = {
    baseline: current(t),
    ref: R.at(proof, 'ref'),
    role: role,
    via: kind(t),
    observed: R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(o))) {
          if (!(k !== 'code')) continue
          yield [k, v]
        }
      })(),
    ),
    evidence: R.at(proof, 'evidence'),
  }
  t['lastSmoke'] = {
    status: '同版自测',
    role: role,
    evidence: R.at(proof, 'evidence'),
    ref: R.at(proof, 'ref'),
  }
  return null
}

export function pending(t: any): any {
  return R.chain(
    () => eligible(t),
    () => changed(t),
    () => kind(t) !== 'source',
    () => !R.nonempty(fresh(t)),
  )
}

export function suggest(t: any): any {
  let gaps: any, ready: any, role: any
  if (
    R.nonempty(R.at(t, 'jobs')) ||
    !R.nonempty(pending(t)) ||
    R.nonempty(R.get(t, 'checkStop')) ||
    R.nonempty(R.get(t, 'handoffs')) ||
    R.nonempty(R.get(t, 'slotWait')) ||
    R.nonempty(R.get(t, 'accountWait')) ||
    R.nonempty(R.get(t, 'workspaceWait')) ||
    (R.at(t, 'stage') === 'fix' &&
      R.nonempty(R.get(t, 'repair')) &&
      !R.nonempty(R.get(R.at(t, 'repair'), 'fixRef')))
  ) {
    return null
  }
  role = owner(t)
  gaps = unfinished(t)
  if (R.nonempty(gaps)) {
    return { action: 'dispatch', gaps: gaps, note: '交原岗修复或补证，同名场景回传更正结果' }
  }
  if (R.has(['FAIL', 'BLOCKED'], R.get(R.get(t, 'lastSmoke', {}), 'status'))) {
    return {
      action: '先修复或恢复环境',
      role: role,
      note: '按失败层退原岗。条件变化后再 joint，附 correction。',
    }
  }
  if (R.nonempty(R.get(t, 'graph'))) {
    ready = R.get(R.get(task_graph.preview(t), 'graph', {}), 'ready', [])
    if (R.nonempty(ready)) {
      return { action: '核对就绪产物，开发齐备后 joint', ready: ready, role: role }
    }
  }
  return {
    role: role,
    chat: R.get(R.get(t, 'chats', {}), role, 'new'),
    via: kind(t),
    head: R.at(R.at(t, 'workspace'), 'head'),
    action: 'joint',
    note: '确认本轮开发交付齐备、服务就绪，再由原岗联调。缺陷先退原岗，不能冒充独立验收。',
  }
}

export function prepare(t: any, x: any, prior: any): any {
  if (R.has(x, 'sharedLogic')) {
    projects.require(
      R.has(ROLES, R.at(x, 'role')) &&
        R.isKind(R.at(x, 'sharedLogic'), 'bool') &&
        R.has(['build', 'fix'], R.at(t, 'stage')),
      'sharedLogic 仅用于前后端开发',
    )
  }
  if (!R.nonempty(R.get(x, 'jointCheck'))) {
    return null
  }
  projects.require(R.nonempty(changed(t)), '先核对本次开发交付，纯测试请按 verify 办理')

  projects.require(
    R.at(x, 'jointCheck') === true &&
      R.nonempty(eligible(t)) &&
      R.nonempty(pending(t)) &&
      R.equal(R.at(x, 'role'), owner(t)) &&
      R.nonempty(R.get(t, 'coordinatorChat')) &&
      !R.nonempty(R.at(t, 'jobs')) &&
      !R.nonempty(R.get(t, 'checkStop')) &&
      !R.nonempty(R.subtract(R.set(rd.waits(t)), new Set<any>([R.at(x, 'job')]))) &&
      !R.nonempty(R.get(x, 'parentRef')) &&
      !R.nonempty(R.get(x, 'system')) &&
      !R.nonempty(R.get(x, 'buildTool')) &&
      !R.nonempty(R.get(x, 'sharedLogic')),
    '联调须待开发交付后由对应原岗单独实测，不改代码或构建',
  )
  projects.require(
    !R.nonempty(R.get(t, 'repair')) ||
      R.at(t, 'stage') !== 'fix' ||
      R.nonempty(R.get(R.at(t, 'repair'), 'fixRef')),
    '先取得本轮修复回执',
  )
  projects.require(!R.nonempty(unfinished(t)), '公共逻辑回归未通过，请先交原岗处理')
  if (R.has(['FAIL', 'BLOCKED'], R.get(R.get(t, 'lastSmoke', {}), 'status')) && !R.nonempty(prior)) {
    projects.require(R.nonempty(R.get(x, 'correction')), '上轮未通过，先说明修复或环境变化 correction')
    routing_policy.safe(R.at(x, 'correction'))
  }
  projects.require(R.get(x, 'environmentMode', 'exclusive') === 'exclusive', '联调需独占已就绪的本地环境')
  projects.require(R.has([null, 'read', 'write', 'create'], R.get(x, 'dataMode')), '核实联调数据范围')
  if (!R.nonempty(prior)) {
    projects.require(
      R.equal(
        R.get(x, 'chat', R.get(R.get(t, 'chats', {}), R.at(x, 'role'), 'new')),
        R.get(R.get(t, 'chats', {}), R.at(x, 'role'), 'new'),
      ),
      '联调复用原岗聊天，技术中断走接管',
    )
    projects.require(
      R.all(
        (function* (): Generator<any> {
          for (const key of R.items(R.get(x, 'resources', []))) {
            yield R.startswith(rd.key(key), ['data:', 'slot:', 'account:'])
          }
        })(),
      ),
      '联调不分配文件、构建或契约写入',
    )
  }
  x['environmentMode'] = 'exclusive'
  return null
}

export function record(t: any, j: any, x: any): any {
  let evidence: any, field: any, merged: any, prev: any, r: any, role: any, rows: any, status: any
  role = R.at(j, 'role')
  if (R.get(x, 'navigation') !== null) {
    projects.require(
      role === '架构师' && R.nonempty(R.get(j, 'ref')) && R.nonempty(R.get(x, 'completed')),
      '改动导航只接收架构师的交付',
    )
    t['navigation'] = routing_policy.safe(R.at(x, 'navigation'), 3000)
  }
  if (
    R.nonempty(R.get(x, 'services')) &&
    R.any(
      (function* (): Generator<any> {
        for (const v of R.items(R.values(R.at(x, 'services')))) {
          if (!R.isKind(v, 'dict')) continue
          yield R.first(
            () => R.has(['started', 'restarted', 'hot', 'failed', 'stopped'], R.get(v, 'action')),
            () => R.has(['down', 'degraded'], R.get(v, 'state')),
          )
        }
      })(),
    )
  ) {
    R.pop(t, 'smoke', null)
  }
  if (!R.nonempty(R.get(x, 'completed')) || !R.nonempty(R.get(j, 'ref'))) {
    return null
  }
  if (R.get(x, 'smokeStatus') !== null) {
    projects.require(R.nonempty(R.get(j, 'jointCheck')), '只接收本次联调派工的状态')
  }
  if (R.nonempty(R.get(j, 'jointCheck'))) {
    projects.require(
      !R.any(
        (function* (): Generator<any> {
          for (const k of ['usage', 'regression', 'results', 'sharedLogic']) {
            yield R.has(x, k)
          }
        })(),
      ),
      '联调回执仅传 smokeStatus 和 evidence，不计独立结果',
    )
    projects.require(
      R.has(['PASS', 'FAIL', 'BLOCKED'], R.get(x, 'smokeStatus')),
      '联调填 smokeStatus 和 evidence，未证实用 BLOCKED',
    )
    status = R.at(x, 'smokeStatus')
    evidence = routing_policy.safe(R.get(x, 'evidence'), 500)
    if (status === 'PASS') {
      projects.require(
        !R.any(
          (function* (): Generator<any> {
            for (const r of R.items(
              R.values(
                R.first(
                  () => R.get(x, 'services'),
                  () => ({}),
                ),
              ),
            )) {
              yield R.first(
                () => !R.isKind(r, 'dict'),
                () => R.has(['down', 'degraded'], R.get(r, 'state')),
                () => R.get(r, 'action') === 'failed',
              )
            }
          })(),
        ),
        '本轮所需服务不可用时请按实际情况填 BLOCKED 或 FAIL',
      )
      projects.require(
        R.nonempty(R.get(j, 'after')) &&
          R.equal(R.at(j, 'after'), R.get(j, 'before')) &&
          R.equal(R.get(j, 'smokeBaseline'), current(t)) &&
          R.equal(role, owner(t)),
        '缺少同一提交、环境及进程的联调前后观测',
      )
      t['smoke'] = {
        baseline: current(t),
        ref: R.at(j, 'ref'),
        role: role,
        via: kind(t),
        observed: R.at(j, 'after'),
        evidence: evidence,
      }
    } else {
      R.pop(t, 'smoke', null)
    }
    t['lastSmoke'] = { status: status, role: role, evidence: evidence, ref: R.at(j, 'ref') }
    return null
  }
  if (
    !R.has(ROLES, role) ||
    !R.has(['build', 'fix'], R.at(t, 'stage')) ||
    R.get(R.get(t, 'workspace', {}), 'mode') !== 'write'
  ) {
    return null
  }
  if (R.nonempty(R.get(j, 'sharedLogic')) || R.nonempty(R.get(x, 'sharedLogic')) || R.has(x, 'regression')) {
    rows = R.get(x, 'regression')
    projects.require(
      R.isKind(rows, 'list') && R.len(rows) >= 2,
      '公共逻辑需列本次行为和至少一种相邻调用或原有行为',
    )
    for (r of R.items(rows)) {
      projects.require(
        R.isKind(r, 'dict') &&
          R.equal(R.set(r), new Set<any>(['scenario', 'expect', 'actual', 'status'])) &&
          R.has(['PASS', 'FAIL', 'BLOCKED'], R.at(r, 'status')),
        '逐项填 scenario、expect、actual、status',
      )
      for (field of ['scenario', 'expect', 'actual']) {
        routing_policy.safe(R.at(r, field), 400)
      }
    }
    projects.require(
      R.equal(
        R.len(
          new Set<any>(
            (function* (): Generator<any> {
              for (const r of R.items(rows)) {
                yield R.strip(R.at(r, 'scenario'))
              }
            })(),
          ),
        ),
        R.len(rows),
      ),
      '各行要代表不同业务意图',
    )
    prev = R.get(R.setdefault(t, 'regressions', {}), role, [])
    merged = R.record(
      (function* (): Generator<any> {
        for (const r of R.items(R.plus(prev, rows))) {
          yield [R.strip(R.at(r, 'scenario')), r]
        }
      })(),
    )
    R.at(t, 'regressions')[role] = R.list(R.values(merged))
  }
  if (R.nonempty(unfinished(t))) {
    R.pop(t, 'inlineProof', null)
  }
  if (R.nonempty(eligible(t))) {
    R.pop(t, 'smoke', null)
    R.pop(t, 'lastSmoke', null)
    R.setdefault(t, 'developers', {})[role] = {
      ref: R.at(j, 'ref'),
      summary: routing_policy.safe(
        R.first(
          () => R.get(x, 'evidence'),
          () => R.at(x, 'note'),
        ),
        1000,
      ),
      commits: R.get(j, 'commits', []),
      scope: R.first(
        () => R.get(j, 'scope'),
        () => R.at(t, 'criteria'),
      ),
    }
  }
  return null
}

export function unfinished(t: any): any {
  return Array.from(
    (function* (): Generator<any> {
      for (const rows of R.items(R.values(R.get(t, 'regressions', {})))) {
        for (const r of R.items(rows)) {
          if (!(R.at(r, 'status') !== 'PASS')) continue
          yield R.at(r, 'scenario')
        }
      }
    })(),
  )
}

export function candidate(t: any, x: any): any {
  let explicit: any, planned: any, via: any
  projects.require(!R.nonempty(unfinished(t)), '公共逻辑回归尚未通过：' + R.join('、', unfinished(t)))
  explicit = R.has(['ui', 'api'], R.get(t, 'integration'))
  planned = R.chain(
    () => R.get(t, 'intakeId'),
    () =>
      R.any(
        (function* (): Generator<any> {
          for (const c of R.items(R.values(R.get(t, 'cases', {})))) {
            yield R.has(['ui', 'api'], R.at(c, 'via'))
          }
        })(),
      ),
  )
  if (R.nonempty(eligible(t)) && (R.nonempty(explicit) || R.nonempty(planned))) {
    projects.require(R.nonempty(changed(t)), '先完成本次开发交付。纯验收请走 verify 任务')
  }
  if (R.nonempty(eligible(t)) && R.nonempty(changed(t))) {
    via = kind(t)
    if (via === 'source') {
      projects.require(R.get(x, 'validation', 'runtime') === 'source', '纯源码任务需明确 source')
    } else if (
      R.get(x, 'validation', 'runtime') === 'runtime' ||
      R.nonempty(R.get(t, 'integration')) ||
      R.any(
        (function* (): Generator<any> {
          for (const c of R.items(R.values(R.get(t, 'cases', {})))) {
            yield R.has(['ui', 'api'], R.at(c, 'via'))
          }
        })(),
      )
    ) {
      projects.require(
        R.get(x, 'validation', 'runtime') === 'runtime' && R.nonempty(fresh(t)),
        '先用 act joint 派' + owner(t) + '完成当前版本真实联调，再独立验收',
      )
    }
  }
  return null
}

export function brief(t: any, j: any, result: any): any {
  let failed: any, role: any
  role = R.at(j, 'role')
  if (role === '架构师') {
    result['navigationHint'] =
      '跨端设计按需在原稿列入口、调用链、既有能力、责任边界、相邻回归、未决点，回执附 navigation。'
  }
  if (!R.has(ROLES, role)) {
    return null
  }
  if (R.nonempty(R.get(t, 'navigation'))) {
    result['navigation'] = R.at(t, 'navigation')
  }
  if (R.nonempty(R.get(j, 'jointCheck'))) {
    R.pop(result, 'commit', null)
    R.pop(result, 'local', null)
    result['jointCheck'] = {
      via: kind(t),
      baseline: R.at(j, 'smokeBaseline'),
      handoff: R.get(t, 'developers', {}),
      usage: R.record(
        (function* (): Generator<any> {
          for (const [k, v] of R.items(R.entries(R.get(t, 'usage', {})))) {
            yield [k, R.at(v, 'text')]
          }
        })(),
      ),
    }
    result['goal'] =
      '先核服务与提交一致，再实测最短主路径。使用本次 ref 登记 observe before/after，回传 smokeStatus 与 evidence。不得改代码、重启或替代 QA。'
  } else if (R.has(['build', 'fix'], R.at(t, 'stage'))) {
    result['validationHint'] =
      '先定向验证，交付按项目门禁补齐。公共逻辑变更按业务意图列 regression，单个缺陷不能代替相邻回归。'
    failed = Array.from(
      (function* (): Generator<any> {
        for (const r of R.items(R.get(R.get(t, 'regressions', {}), role, []))) {
          if (!(R.at(r, 'status') !== 'PASS')) continue
          yield R.at(r, 'scenario')
        }
      })(),
    )
    if (R.nonempty(failed)) {
      result['regressionGaps'] = failed
    }
    if (R.nonempty(R.get(j, 'sharedLogic')) || R.nonempty(failed)) {
      result['regressionRequired'] = true
    }
  }
  return null
}
