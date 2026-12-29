import * as R from './runtime'
import * as approval from './approval'
import * as devcheck from './devcheck'
import * as handoff from './handoff'
import * as projects from './projects'

export const FIELDS: any = ['materials', 'workType', 'exposure']
export const DOCUMENTS: any = [
  'requirements',
  'prototype',
  'sql',
  'contract',
  'architecture',
  'plan',
  'baseline',
]
export const ENTRIES: any = {
  scope: '澄清目标与验收范围',
  gap: '核对已有需求与缺口',
  prototype: '核对原型和交互',
  mapping: '核对字段与接口映射',
  plan: '补齐代码实施计划',
  implement: '核对现有计划后实施',
  diagnose: '复现和定位',
  measure: '测量基线与瓶颈',
  verify: '直接核实候选并实测',
  maintenance: '本地 Git 维护，直接派一名开发岗',
  research: '先做只读方案比较',
  amend: '只核对原单差异',
}
export const VIEWS: any = {
  需求分析师: ['requirements', 'prototype', 'baseline'],
  前端工程师: ['requirements', 'prototype', 'contract', 'plan', 'baseline'],
  后端工程师: ['requirements', 'sql', 'contract', 'plan', 'baseline'],
  测试工程师: ['requirements', 'prototype', 'sql', 'contract', 'baseline'],
  文档工程师: ['requirements', 'prototype', 'contract', 'baseline'],
}
export const OUTPUT: any = {
  前端工程师: '交互与布局、实际请求和可见结果',
  后端工程师: '契约、数据和必要边界的实测结果',
  需求分析师: '范围、可观察验收项和剩余问题',
  架构师: '依据、取舍、落点、验证与回退',
  文档工程师: '与已验版本一致的交付位置',
  测试工程师: '同版逐项预期与实际，合并所有已知阻塞点',
}
export const safe = R.safeText
export function options(x: any): any {
  let fields: any
  fields = R.plus(FIELDS, R.get(x, 'workType') === 'maintenance' ? ['operation', 'branch', 'newBranch'] : [])
  return R.record(
    (function* (): Generator<any> {
      for (const k of R.items(fields)) {
        if (!R.has(x, k)) continue
        yield [k, R.at(x, k)]
      }
    })(),
  )
}

export function route(x: any): any {
  let docs: any, entry: any, kind: any, result: any, risk: any
  docs = R.get(x, 'materials', {})
  projects.require(R.isKind(docs, 'dict') && R.within(R.set(docs), R.set(DOCUMENTS)), '材料类型不在支持范围')
  docs = R.record(
    (function* (): Generator<any> {
      for (const [k, v] of R.items(R.entries(docs))) {
        yield [k, safe(v, 480)]
      }
    })(),
  )
  kind = R.get(x, 'workType', 'delivery')
  risk = R.get(x, 'exposure', 'normal')
  projects.require(
    R.has(['delivery', 'diagnose', 'measure', 'verify', 'research', 'amend', 'maintenance'], kind) &&
      R.has(['low', 'normal', 'high'], risk),
    '核实工作类型及影响范围',
  )
  if (kind === 'maintenance') {
    projects.require(
      R.has(['history', 'createBranch', 'inspect'], R.get(x, 'operation')) &&
        !R.nonempty(R.get(x, 'smallBatch')) &&
        risk !== 'high' &&
        !R.nonempty(R.get(x, 'independentRequired')),
      '维护仅支持本地历史整理、从当前 HEAD 新建分支或核查',
    )
    result = {
      workType: kind,
      entry: kind,
      label: R.at(ENTRIES, kind),
      materials: {},
      exposure: risk,
      operation: R.at(x, 'operation'),
      branch: safe(R.get(x, 'branch'), 150),
    }
    if (R.at(x, 'operation') === 'createBranch') {
      result['newBranch'] = safe(R.get(x, 'newBranch'), 150)
    }
    return result
  }
  entry =
    kind !== 'delivery'
      ? kind
      : R.next(
          (function* (): Generator<any> {
            for (const [k, entry] of [
              ['plan', 'implement'],
              ['architecture', 'plan'],
              ['contract', 'mapping'],
              ['sql', 'mapping'],
              ['prototype', 'prototype'],
              ['requirements', 'gap'],
            ]) {
              if (!R.has(docs, k)) continue
              yield entry
            }
          })(),
          'scope',
        )
  return { workType: kind, exposure: risk, materials: docs, entry: entry, label: R.at(ENTRIES, entry) }
}

export function preview(x: any): any {
  let design: any, gates: any, independent: any, r: any, result: any, size: any

  r = route(x)
  gates = approval.policy(x)
  size = R.at(gates, 'size')
  design = R.chain(
    () => R.at(r, 'workType') === 'research',
    () => R.get(x, 'documentOnly') === true,
    () => R.at(r, 'exposure') !== 'high',
    () => !R.nonempty(R.get(x, 'independentRequired')),
    () => !R.nonempty(R.get(x, 'smallBatch')),
    () => R.get(x, 'risk') !== 'high',
  )
  independent = R.chain(
    () => !R.nonempty(design),
    () =>
      R.first(
        () => R.at(r, 'exposure') === 'high',
        () => R.has(['L', 'XL'], size),
        () => R.bool(R.get(x, 'independentRequired')),
      ),
  )
  result = {
    ...r,
    size: size,
    steps: R.at(gates, 'steps'),
    independent: independent,
    reuse: R.list(R.at(r, 'materials')),
  }
  if (R.nonempty(design)) {
    R.update(result, { verification: 'design', role: '架构师', validation: 'source' })
  }
  return result
}

export function plan(t: any, x: any): any {
  configure(t, x)
  handoff.define(t, x)
  reasons(t, x)
  if (R.nonempty(R.get(x, 'trial'))) {
    t['comparison'] = compare(R.at(x, 'trial'))
  }
  return null
}

export function reasons(t: any, x: any): any {
  let reasons: any
  if (R.has(x, 'jointReasons')) {
    reasons = R.at(x, 'jointReasons')
    projects.require(R.isKind(reasons, 'list') && R.nonempty(reasons), '关联验证填写实际影响点')
    t['jointReasons'] = R.sorted(
      [
        R.union(
          R.set(R.get(t, 'jointReasons', [])),
          new Set<any>(
            (function* (): Generator<any> {
              for (const k of R.items(reasons)) {
                yield safe(k, 120)
              }
            })(),
          ),
        ),
      ],
      {},
    )
  }
  return null
}

export function configure(t: any, x: any, criteria: any = null): any {
  let ac: any, current: any, key: any, lst: any, values: any
  criteria = R.first(
    () => criteria,
    () => R.at(t, 'criteria'),
  )
  for (key of ['checks', 'touches']) {
    values = R.get(x, key, {})
    projects.require(
      R.isKind(values, 'dict') && R.within(R.set(values), R.set(criteria)),
      '按本次验收编号登记 ' + key,
    )
    for ([ac, lst] of R.items(R.entries(values))) {
      projects.require(
        R.isKind(lst, 'list') &&
          R.nonempty(lst) &&
          R.all(
            (function* (): Generator<any> {
              for (const i of R.items(lst)) {
                yield R.isKind(i, 'str')
              }
            })(),
          ),
        '验收维度或影响点需要非空数组',
      )
      if (key === 'checks') {
        projects.require(
          R.within(R.set(lst), new Set<any>(['logic', 'layout', 'flow', 'result'])),
          '可用 logic、layout、flow 或 result',
        )
      }
      current = R.get(R.setdefault(t, key, {}), ac, [])
      if (key === 'checks' && R.equal(current, ['result'])) {
        current = []
      }
      R.at(t, key)[ac] = R.list(
        R.unique([
          ...R.items(current),
          ...(function* (): Generator<any> {
            for (const k of R.items(lst)) {
              yield safe(k, 100)
            }
          })(),
        ]),
      )
    }
  }
  if (R.has(t, 'checks')) {
    for (ac of R.items(criteria)) {
      R.setdefault(R.at(t, 'checks'), ac, ['result'])
    }
  }
  return null
}

export function begin(t: any, x: any): any {
  t['strategy'] = route(x)
  projects.require(
    !(R.nonempty(R.get(x, 'smallBatch')) && R.at(R.at(t, 'strategy'), 'exposure') === 'high'),
    '高风险事项不加入小改合批',
  )
  if (R.nonempty(R.get(x, 'intakeId')) || R.has(x, 'checks')) {
    t['checks'] = {}
  }
  configure(t, x)
  return null
}

export function reset(t: any, x: any, next_batch: any = false): any {
  let field: any, follow: any, key: any, name: any
  R.pop(t, 'caseReport', null)
  R.pop(t, 'casePlan', null)
  R.pop(t, 'caseSource', null)
  R.pop(t, 'usage', null)
  for (field of [
    'integration',
    'sourceReason',
    'developers',
    'smoke',
    'caseRestoration',
    'lastSmoke',
    'regressions',
    'navigation',
  ]) {
    R.pop(t, field, null)
  }
  if (R.nonempty(next_batch)) {
    R.pop(t, 'cases', null)
  } else if (R.has(t, 'cases')) {
    t['cases'] = R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(R.at(t, 'cases')))) {
          if (!(R.has(R.at(t, 'criteria'), R.at(v, 'ac')) && !R.has(R.get(x, 'affected', []), R.at(v, 'ac'))))
            continue
          yield [k, v]
        }
      })(),
    )
  }
  for (name of R.items(
    R.nonempty(next_batch)
      ? ['assessment', 'sourceImpact', 'jointReasons', 'comparison']
      : ['assessment', 'comparison'],
  )) {
    R.pop(t, name, null)
  }
  if (R.nonempty(next_batch)) {
    for (name of ['touches', 'checks']) {
      R.pop(t, name, null)
    }
    follow = R.pop(t, 'nextPolicy', {})
    t['strategy'] = route(follow)
    if (R.has(follow, 'checks')) {
      t['checks'] = {}
    }
    configure(t, follow, R.at(t, 'nextBatch'))
  } else {
    if (R.has(t, 'sourceImpact')) {
      t['sourceImpact'] = R.record(
        (function* (): Generator<any> {
          for (const [k, ids] of R.items(R.entries(R.at(t, 'sourceImpact')))) {
            yield [
              k,
              Array.from(
                (function* (): Generator<any> {
                  for (const a of R.items(ids)) {
                    if (!R.has(R.at(t, 'criteria'), a)) continue
                    yield a
                  }
                })(),
              ),
            ]
          }
        })(),
      )
    }
    for (key of ['touches', 'checks']) {
      if (R.has(t, key)) {
        t[key] = R.record(
          (function* (): Generator<any> {
            for (const [k, v] of R.items(R.entries(R.at(t, key)))) {
              if (!R.has(R.at(t, 'criteria'), k)) continue
              yield [k, v]
            }
          })(),
        )
      }
    }
    configure(t, x)
  }
  return null
}

export function extend(t: any, x: any, queued: any): any {
  let ac: any, target: any
  target = R.nonempty(queued)
    ? R.setdefault(t, 'nextPolicy', R.nonempty(R.get(t, 'intakeId')) ? { checks: {} } : {})
    : t
  configure(target, x, R.at(x, 'criteria'))
  if (R.has(target, 'checks')) {
    for (ac of R.items(R.nonempty(queued) ? R.at(t, 'nextBatch') : R.at(t, 'criteria'))) {
      R.setdefault(R.at(target, 'checks'), ac, ['result'])
    }
  }
  return null
}

export function track_scope(t: any, j: any): any {
  let f: any, ids: any
  if (
    R.nonempty(R.get(j, 'jointCheck')) ||
    !R.nonempty(R.get(t, 'smallBatch')) ||
    !R.has(['build', 'fix'], R.at(t, 'stage')) ||
    !R.nonempty(R.get(j, 'scope'))
  ) {
    return null
  }
  for (f of R.items(R.at(j, 'resources'))) {
    if (R.nonempty(R.startswith(f, 'file:'))) {
      ids = R.setdefault(R.setdefault(t, 'sourceImpact', {}), f, [])
      R.extend(
        ids,
        (function* (): Generator<any> {
          for (const i of R.items(R.at(j, 'scope'))) {
            if (!!R.has(ids, i)) continue
            yield i
          }
        })(),
      )
    }
  }
  return null
}

export function joint(t: any): any {
  let ac: any, area: any, areas: any, groups: any, ids: any, k: any, path: any, result: any
  groups = {}
  if (R.nonempty(R.get(t, 'smallBatch'))) {
    for ([ac, areas] of R.items(R.entries(R.get(t, 'touches', {})))) {
      for (area of R.items(areas)) {
        R.setdefault(groups, area, []).push(ac)
      }
    }
    for ([path, ids] of R.items(R.entries(R.get(t, 'sourceImpact', {})))) {
      if (R.len(ids) > 1) {
        R.extend(R.setdefault(groups, '共同文件 · ' + R.rsplit(path, '/', 1).at(-1), []), ids)
      }
    }
  }
  result = R.record(
    (function* (): Generator<any> {
      for (const [k, v] of R.items(R.entries(groups))) {
        if (!(R.len(R.set(v)) > 1)) continue
        yield [k, R.list(R.unique(v))]
      }
    })(),
  )
  for (k of R.items(R.get(t, 'jointReasons', []))) {
    result[k] = R.list(R.at(t, 'criteria'))
  }
  return result
}

export function engine(t: any, role: any, config: any): any {
  let args: any, deep: any, model: any, size: any, tier: any
  size = R.get(R.get(t, 'review', {}), 'size')
  deep = R.first(
    () => R.has(['diagnose', 'escalate'], R.at(t, 'stage')),
    () => R.get(t, 'rounds', 0) >= 2,
    () => role === '架构师',
    () => R.get(R.get(t, 'strategy', {}), 'workType') === 'diagnose',
    () => R.get(R.get(t, 'strategy', {}), 'exposure') === 'high',
    () =>
      R.chain(
        () => R.has(['L', 'XL'], size),
        () => R.at(t, 'stage') === 'plan',
      ),
  )
  tier = R.nonempty(deep) ? 'deep' : size === 'S' || role === '文档工程师' ? 'light' : 'standard'
  args = []
  model = R.first(
    () => R.get(R.get(config, 'profiles', {}), tier),
    () => ({}),
  )
  if (role === 'Worker' && R.nonempty(R.get(model, 'model'))) {
    projects.require(
      R.nonempty(R.re.fullmatch('[a-zA-Z0-9][\\w.:/-]{0,120}', R.at(model, 'model'))),
      '核对模型配置',
    )
    args = ['--model', R.at(model, 'model')]
    if (R.nonempty(R.get(model, 'effort'))) {
      projects.require(
        R.nonempty(R.re.fullmatch('[a-zA-Z0-9_-]{1,30}', R.str(R.at(model, 'effort')))),
        '核对推理级别',
      )
      args = R.plus(args, ['--effort', safe(R.at(model, 'effort'), 32)])
    }
  }
  return { tier: tier, args: args, source: R.nonempty(args) ? 'configured' : 'inherit' }
}

export function scope(t: any, x: any, role: any): any {
  let ids: any
  ids = R.get(x, 'scope', R.at(t, 'criteria'))
  projects.require(
    R.isKind(ids, 'list') &&
      R.nonempty(ids) &&
      R.all(
        (function* (): Generator<any> {
          for (const k of R.items(ids)) {
            yield R.has(R.at(t, 'criteria'), k)
          }
        })(),
      ) &&
      R.equal(R.len(ids), R.len(R.set(ids))),
    '派工范围超出本批验收项',
  )
  if (
    (R.at(t, 'stage') === 'test' && R.equal(role, R.get(t, 'tester'))) ||
    (R.nonempty(R.get(t, 'verification')) && R.equal(role, R.at(R.at(t, 'verification'), 'role')))
  ) {
    projects.require(R.equal(R.set(ids), R.set(R.at(t, 'criteria'))), '实测和自测须覆盖当前完整验收范围')
  }
  return R.nonempty(R.get(x, 'scope')) ? R.list(ids) : null
}

export function limit_worker(x: any, parent: any): any {
  let ids: any, selected: any
  ids = R.get(parent, 'scope')
  if (R.nonempty(ids)) {
    projects.require(R.within(R.set(R.setdefault(x, 'scope', ids)), R.set(ids)), '辅助步骤超出主岗验收范围')
  }
  selected = R.get(parent, 'include', R.get(VIEWS, R.at(parent, 'role'), DOCUMENTS))
  projects.require(R.within(R.set(R.get(x, 'include', [])), R.set(selected)), '辅助步骤超出主岗材料范围')
  return null
}

export function brief(t: any, j: any): any {
  let awaiting: any,
    docs: any,
    failed: any,
    groups: any,
    ids: any,
    result: any,
    review: any,
    role: any,
    selected: any,
    strategy: any,
    usage: any
  ids = R.first(
    () => R.get(j, 'scope'),
    () => R.at(t, 'criteria'),
  )
  strategy = R.get(t, 'strategy', {})
  role = R.at(j, 'role')
  selected = R.get(j, 'include', R.get(VIEWS, role, DOCUMENTS))
  if (role === 'Worker' && !R.has(j, 'include')) {
    selected = []
  }
  docs = R.record(
    (function* (): Generator<any> {
      for (const [k, v] of R.items(R.entries(R.get(strategy, 'materials', {})))) {
        if (!R.has(selected, k)) continue
        yield [k, v]
      }
    })(),
  )
  result = {
    criteria: ids,
    materials: docs,
    goal: R.get(OUTPUT, role, '本次子步骤的事实与证据'),
    engine: R.get(j, 'engine', {}),
    stage: R.at(t, 'stage'),
    operations: 'Jenkins/K8s 只读。需更新先交本单负责人逐次询问用户。',
  }
  if (R.get(strategy, 'workType') === 'maintenance') {
    R.update(result, {
      goal: '原生 Git 仅按授权维护，保留索引与本地修改，不改业务、不推送、不切分支。回传实际 HEAD、提交清单及一致性证据。',
      maintenance: R.record(
        (function* (): Generator<any> {
          for (const [k, v] of R.items(R.entries(R.at(t, 'maintenance')))) {
            if (!(k !== 'index')) continue
            yield [k, v]
          }
        })(),
      ),
    })
    return result
  }
  if (
    R.has(['前端工程师', '后端工程师'], role) &&
    R.has(['build', 'fix'], R.at(t, 'stage')) &&
    R.get(R.get(t, 'workspace', {}), 'mode') === 'write'
  ) {
    result['commit'] =
      '有提交授权时由本岗在 release 前用 rd.cjs commit <ref> 按功能分批本地提交，限定本岗文件。单岗自测先完成前后观测。'
    result['local'] =
      '本机项目更新无需另问。按派工独占环境后按需启停，回传版本、主路径实测和未验项。联调复用本单原岗。'
  }

  if (R.equal(role, handoff.OPS)) {
    result['goal'] = j.restartFor
      ? '仅执行本机重启验证，按 localRestart 核实后重启同一产物，保留原始参数并反馈 services。'
      : '本机组件先核版本、进程、健康和现有回执，只更新有差异的组件。按 context-manager 回传 services。远程只读。'
    result['materials'] = {}
  }
  if (R.nonempty(R.get(t, 'services'))) {
    result['services'] = handoff.services(t)
  }
  if (R.nonempty(R.get(t, 'cases')) && !R.equal(role, handoff.OPS)) {
    result['cases'] = R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(R.at(t, 'cases')))) {
          if (!R.has(ids, R.at(v, 'ac'))) continue
          yield [k, v]
        }
      })(),
    )
  }
  if (R.nonempty(R.get(j, 'accountPool'))) {
    result['loginRule'] =
      '仅在内存使用本次已分配身份，禁止输出账号池、登录参数和表单值。无法安全填充则报告阻塞。'
  }
  if (role === '测试工程师' && R.at(t, 'stage') === 'test') {
    usage = R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(R.get(t, 'usage', {})))) {
          if (!R.nonempty(R.intersection(R.set(ids), R.at(v, 'ac')))) continue
          yield [k, R.at(v, 'text')]
        }
      })(),
    )
    if (R.nonempty(usage)) {
      result['usage'] = usage
    } else if (R.nonempty(R.get(R.get(t, 'caseSource', {}), 'usage'))) {
      result['usage'] = R.at(R.at(t, 'caseSource'), 'usage')
    }
    result['goal'] =
      '按用例先走真实主路径，回传操作、预期、实际和证据。默认黑盒，阻塞先反馈，源码定位交开发岗。页面必验动作缺证不得报通过。'
  }
  if (R.has(['前端工程师', '测试工程师'], role)) {
    result['browser'] =
      '涉及网页才用。遵守项目指定工具和账号池。普通页面优先 Orca 内置浏览器，固定 --page，按需独立 Profile，用完回收。不重建浏览器框架。'
  }
  review = R.get(t, 'review', {})
  awaiting = R.next(
    (function* (): Generator<any> {
      for (const s of R.items(R.get(review, 'steps', []))) {
        if (!!R.has(R.get(review, 'accepted', {}), s)) continue
        yield s
      }
    })(),
    null,
  )
  if (
    R.at(t, 'stage') === 'plan' &&
    role === '前端工程师' &&
    (R.has(['prototype', 'experience'], awaiting) ||
      (!R.nonempty(R.get(review, 'steps')) &&
        R.has(['delivery', 'amend'], R.get(strategy, 'workType', 'delivery')) &&
        (R.has(docs, 'prototype') || R.nonempty(R.get(review, 'hasUI')))))
  ) {
    result['prototype'] = {
      runner: '原型自检优先 Orca 原生命令，项目指定工具优先。',
      steps:
        '如需制作原型，实际点击主路径，核对关键结果、明显错位和控制台后直接交用户确认。按明确要求补查，不写测试套件、不派测试。',
      guide: '~/.agents/skills/prototype-design/SKILL.md',
    }
    if (!R.has(j, 'include') && R.has(R.get(strategy, 'materials', {}), 'architecture')) {
      R.at(result, 'materials')['architecture'] = R.at(R.at(strategy, 'materials'), 'architecture')
    }
  }
  if (R.nonempty(R.get(t, 'checks'))) {
    result['checks'] = R.record(
      (function* (): Generator<any> {
        for (const k of R.items(ids)) {
          yield [k, R.get(R.at(t, 'checks'), k, ['result'])]
        }
      })(),
    )
  }
  if (R.has(['test', 'fix', 'diagnose'], R.at(t, 'stage')) && R.nonempty(R.get(t, 'repair'))) {
    failed = R.at(R.at(t, 'repair'), 'failed')
    result['focus'] = Array.from(
      (function* (): Generator<any> {
        for (const k of R.items(ids)) {
          if (
            !(
              R.has(failed, k) ||
              R.any(
                (function* (): Generator<any> {
                  for (const g of R.items(R.values(joint(t)))) {
                    yield R.chain(
                      () => R.has(g, k),
                      () => R.intersect(R.set(g), R.set(failed)),
                    )
                  }
                })(),
              )
            )
          )
            continue
          yield k
        }
      })(),
    )
  }
  if (R.has(['test', 'fix'], R.at(t, 'stage')) || R.nonempty(R.get(t, 'verification'))) {
    groups = R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(joint(t)))) {
          if (!R.nonempty(R.intersect(R.set(v), R.set(ids)))) continue
          yield [k, v]
        }
      })(),
    )
    if (R.nonempty(groups)) {
      result['joint'] = groups
    }
  }

  devcheck.brief(t, j, result)
  return result
}

export function compact(t: any, j: any, out: any): any {
  R.update(out, brief(t, j))
  if (R.has(out, 'workspace')) {
    out['workspace'] = R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(R.at(out, 'workspace')))) {
          if (!R.has(['kind', 'path', 'mode', 'branch', 'head', 'base'], k)) continue
          yield [k, v]
        }
      })(),
    )
  }
  if (R.has(out, 'skillVersion')) {
    out['skillVersion'] = R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(R.at(out, 'skillVersion')))) {
          if (!(k !== 'files')) continue
          yield [k, v]
        }
      })(),
    )
  }
  out['instruction'] = R.first(
    () => R.get(j, 'instruction'),
    () => R.get(R.get(j, 'checkpoint', {}), 'next', ''),
  )
  return out
}

export function assess(t: any, x: any): any {
  let actual: any,
    checks: any,
    entries: any,
    failed: any,
    groups: any,
    key: any,
    needed: any,
    outcome: any,
    passed: any,
    required: any,
    union: any,
    v: any
  outcome = R.at(x, 'result')
  actual = R.get(x, 'observations', {})
  union = R.get(x, 'jointEvidence', {})
  projects.require(R.isKind(actual, 'dict') && R.isKind(union, 'dict'), '按验收编号和关联点提供证据')
  needed = R.get(t, 'checks', {})
  groups = joint(t)
  projects.require(
    R.within(R.set(actual), R.set(R.at(t, 'criteria'))) && R.within(R.set(union), R.set(groups)),
    '证据不属于本轮验收范围',
  )
  for ([key, entries] of R.items(R.entries(actual))) {
    projects.require(
      R.isKind(entries, 'dict') &&
        R.nonempty(entries) &&
        R.within(R.set(entries), new Set<any>(['logic', 'layout', 'flow', 'result'])),
      '验收维度不正确',
    )
    for (v of R.items(R.values(entries))) {
      safe(v, 500)
    }
  }
  for (v of R.items(R.values(union))) {
    safe(v, 500)
  }
  if (outcome === 'PASS') {
    for ([key, checks] of R.items(R.entries(needed))) {
      required = R.subtract(R.set(checks), new Set<any>(['result']))
      projects.require(
        R.within(required, R.set(R.get(actual, key, {}))),
        R.str(key) +
          ' 尚缺 ' +
          R.join(',', R.sorted([R.subtract(required, R.set(R.get(actual, key, {})))], {})),
      )
      if (R.len(needed) > 1 && !R.nonempty(required)) {
        projects.require(R.has(actual, key), R.str(key) + ' 缺可核实结果')
      }
    }
    projects.require(
      R.equal(R.set(groups), R.set(union)),
      '待补本轮关联验证 · ' + R.join('、', R.subtract(R.set(groups), R.set(union))),
    )
  }
  ;[passed, failed] = [R.get(x, 'passed', []), R.get(x, 'failed', [])]
  projects.require(
    R.isKind(passed, 'list') &&
      R.isKind(failed, 'list') &&
      R.within(R.set(R.plus(passed, failed)), R.set(R.at(t, 'criteria'))),
    '核对本批验收编号',
  )
  projects.require(!R.nonempty(R.intersect(R.set(passed), R.set(failed))), '同一项不能同时通过和失败')
  t['assessment'] = {
    result: outcome,
    candidate: R.at(t, 'candidate'),
    version: R.at(t, 'version'),
    testRef: R.get(t, 'testRef'),
    observations: actual,
    jointEvidence: union,
    failed: R.get(x, 'failed', []),
    passed: R.get(x, 'passed', []),
  }
  return null
}

export function compare(x: any): any {
  let metrics: any, option: any, opts: any, s: any, scores: any, weights: any
  ;[metrics, opts] = [R.get(x, 'metrics'), R.get(x, 'options')]
  projects.require(
    R.isKind(metrics, 'list') &&
      1 <= R.len(metrics) &&
      R.len(metrics) <= 6 &&
      R.isKind(opts, 'list') &&
      R.len(opts) === 2,
    '小试只比较两个可行方案和 1 至 6 个可测维度',
  )
  weights = Array.from(
    (function* (): Generator<any> {
      for (const m of R.items(metrics)) {
        yield R.at(m, 'weight')
      }
    })(),
  )
  projects.require(
    R.all(
      (function* (): Generator<any> {
        for (const w of R.items(weights)) {
          yield R.chain(
            () => R.isKind(w, 'int'),
            () => 0 < w && w <= 100,
          )
        }
      })(),
    ) &&
      R.equal(
        R.len(
          new Set<any>(
            (function* (): Generator<any> {
              for (const m of R.items(metrics)) {
                yield safe(R.at(m, 'name'))
              }
            })(),
          ),
        ),
        R.len(metrics),
      ),
    '维度名称须唯一、权重为 1 至 100 整数',
  )
  scores = {}
  for (option of R.items(opts)) {
    s = R.at(option, 'scores')
    projects.require(
      R.isKind(s, 'list') &&
        R.equal(R.len(s), R.len(weights)) &&
        R.all(
          (function* (): Generator<any> {
            for (const v of R.items(s)) {
              yield R.chain(
                () => R.isKind(v, 'int'),
                () => 1 <= v && v <= 5,
              )
            }
          })(),
        ),
      '按相同量表打分 1 至 5',
    )
    safe(R.at(option, 'proof'))
    scores[safe(R.at(option, 'name'), 64)] = R.sum(
      (function* (): Generator<any> {
        for (const [a, b] of R.items(R.zip(s, weights))) {
          yield a * b
        }
      })(),
    )
  }
  projects.require(R.len(scores) === 2, '请给两个不同的方案')
  return {
    scores: scores,
    preferred:
      R.len(R.set(R.values(scores))) > 1 ? R.max([scores], { key: (key: any) => R.get(scores, key) }) : null,
  }
}
