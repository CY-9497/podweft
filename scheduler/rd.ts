import * as R from './runtime'
import * as restart from './restart'
import { overlap, slotCost } from '../engine/resource-policy'
import * as retry from './followup'
import * as account_pool from './account_pool'
import * as action_errors from './action_errors'
import * as approval from './approval'
import * as case_changes from './case_changes'
import * as casebook from './casebook'
import * as coord from './coord'
import * as delivery from './delivery'
import * as devcheck from './devcheck'
import * as efficiency from './efficiency'
import * as environments from './environments'
import * as evolution from './evolution'
import * as maintenance from './git_maintenance'
import * as manual_state from './manual_state'
import * as ops_guard from './ops_guard'
import * as policy from './routing_policy'
import * as projects from './projects'
import * as recovery from './recovery'
import * as schedule from './schedule'
import * as task_graph from './task_graph'
import * as turn_cleanup from './turn_cleanup'
import * as work_receipt from './handoff'

export const ROOT: any = R.at(R.Path(R.entryFile).resolve().parents, 1)
export const PHASES: any = {
  integrate: '待集成',
  queued: '排队',
  plan: '方案',
  build: '开发',
  test: '验收',
  fix: '返工',
  diagnose: '定位',
  escalate: '负责人裁决',
  blocked: '阻塞',
  paused: '暂停',
  decision: '待决策',
  done: '完成',
  canceled: '取消',
}
export const HOLD: any = new Set<any>(['blocked', 'paused', 'decision'])
export const CLOSED: any = new Set<any>(['done', 'canceled'])
export const ENGINEERS: any = new Set<any>(['前端工程师', '后端工程师'])
export const QA: any = '测试工程师'
export const SPECIALISTS: any = R.union(
  ENGINEERS,
  new Set<any>([QA, work_receipt.OPS, '需求分析师', '架构师', '文档工程师']),
)
export const need = R.ensure
export function val(x: any, k: any, n: any = 200): any {
  let v: any
  if (k === 'note' && n === 200) {
    n = 1000
  }
  v = R.get(x, k)
  need(
    R.isKind(v, 'str') && 0 < R.len(R.strip(v)) && R.within(R.len(R.strip(v)), n),
    R.str(k) + ' 必填，最多 ' + R.str(n) + ' 字',
  )
  return R.strip(v)
}

export function names(x: any, k: any): any {
  let entries: any, out: any
  entries = R.get(x, k)
  need(
    R.isKind(entries, 'list') &&
      R.nonempty(entries) &&
      R.all(
        (function* (): Generator<any> {
          for (const a of R.items(entries)) {
            yield R.chain(
              () => R.isKind(a, 'str'),
              () => R.strip(a),
            )
          }
        })(),
      ),
    R.str(k) + ' 需要非空字符串数组',
  )
  out = Array.from(
    (function* (): Generator<any> {
      for (const a of R.items(entries)) {
        yield R.strip(a)
      }
    })(),
  )
  need(R.equal(R.len(R.set(out)), R.len(out)), R.str(k) + ' 存在重复项')
  return out
}

export function now(): any {
  return R.dt.datetime.now(R.dt.timezone.utc).isoformat({ timespec: 'seconds' })
}

export function dump(x: any): any {
  return R.json.dumps(x, { ensure_ascii: false, sort_keys: true })
}

export function key(k: any): any {
  let host: any, kind: any, part: any, path: any, port: any, s: any
  s = R.casefold(R.rstrip(R.replace(R.strip(k), '\\', '/'), '/'))
  need(
    R.has(s, ':') && !R.has(R.split(s, '/'), '..') && R.nonempty(R.strip(R.at(R.split(s, ':', 1), 1))),
    '资源须含类型和稳定标识',
  )
  if (R.nonempty(R.startswith(s, ['service:', 'service-read:']))) {
    ;[kind, part] = R.split(s, ':', 1)
    ;[host, , port] = R.partition(part, '/')
    if (R.has(['localhost', '127.0.0.1', '[::1]', '::1'], host)) {
      s = R.plus(kind + ':localhost/', port)
    }
  }
  if (R.nonempty(R.startswith(s, 'account:'))) {
    need(
      R.len(R.split(s.slice(8), '/')) === 2 &&
        R.all(
          (function* (): Generator<any> {
            for (const z of R.items(R.split(s.slice(8), '/'))) {
              yield R.strip(z)
            }
          })(),
        ),
      '请使用认证域和稳定账号代号',
    )
  }
  if (R.nonempty(R.startswith(s, 'file:'))) {
    path = R.Path(s.slice(5))
    need(R.nonempty(path.is_absolute()), 'file 资源请用实际绝对路径，不能用相对名称或临时别名')
    s = 'file:' + R.casefold(R.rstrip(path.resolve().as_posix(), '/'))
  }
  return s
}

export { overlap }

export function check_chat(t: any, role: any, chat: any, allrows: any, current: any): any {
  chat = R.str(R.UUID(R.removeprefix(chat, 'orca_session_id:')))
  need(
    !R.any(
      (function* (): Generator<any> {
        for (const o of R.items(allrows)) {
          yield R.has([R.get(o, 'coordinatorChat'), R.get(o, 'parentChat'), R.get(o, 'entryChat')], chat)
        }
      })(),
    ),
    '负责人聊天不能用作专业执行聊天',
  )
  need(
    !R.any(
      (function* (): Generator<any> {
        for (const o of R.items(allrows)) {
          if (!!R.equal(R.at(o, 'item'), R.at(t, 'item'))) continue
          yield R.has(R.get(o, 'usedChats', []), chat)
        }
      })(),
    ),
    '其他需求已使用此聊天，核实收件人，禁止继续派发',
  )
  need(
    !R.any(
      (function* (): Generator<any> {
        for (const o of R.items(allrows)) {
          for (const j of R.items(R.values(R.at(o, 'jobs')))) {
            if (!(j !== current)) continue
            yield R.first(
              () => R.equal(R.get(j, 'chat'), chat),
              () => R.equal(R.get(j, 'target'), chat),
            )
          }
        }
      })(),
    ),
    '此聊天仍有在途派工',
  )
  need(
    !R.any(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(R.get(t, 'chats', {})))) {
          yield R.chain(
            () => !R.equal(k, role),
            () => R.equal(v, chat),
          )
        }
      })(),
    ),
    '不同角色不能共用聊天',
  )
  return chat
}

export function card(t: any): any {
  let label: any, people: any, phase: any, state: any, status: any
  state = R.at(t, 'stage')
  status = R.get(
    {
      queued: 'planned',
      paused: 'planned',
      blocked: 'waiting',
      decision: 'needs-you',
      done: 'done',
      canceled: 'canceled',
    },
    state,
    'in-progress',
  )
  people = R.first(
    () =>
      R.join(
        '、',
        (function* (): Generator<any> {
          for (const j of R.items(R.values(R.at(t, 'jobs')))) {
            yield R.at(j, 'role')
          }
        })(),
      ),
    () => R.at(t, 'owner'),
  )
  phase =
    state === 'done' && R.nonempty(R.get(t, 'reportedFailures'))
      ? '报告完成，产品未通过'
      : R.at(PHASES, state)
  if (R.nonempty(maintenance.active(t)) && state === 'plan') {
    phase = '本地 Git 维护'
  }
  if (R.nonempty(R.get(t, 'externalClosure'))) {
    phase = '原生结束 · 未判通过'
  }
  if (R.nonempty(R.get(t, 'smallBatch'))) {
    phase =
      phase +
      (' · 本批 ' +
        R.str(R.len(R.at(t, 'criteria'))) +
        ' 项 · 后续 ' +
        R.str(R.len(R.get(t, 'nextBatch', []))) +
        ' 项')
  }
  if (R.has(['build', 'fix', 'test', 'done'], state) && !R.nonempty(R.get(t, 'externalClosure'))) {
    phase = R.plus(phase, ' · ' + R.get(R.get(t, 'verification', {}), 'label', '独立测试'))
  }
  if (
    (R.nonempty(waits(t)) || R.nonempty(R.get(t, 'workspaceWait'))) &&
    !R.nonempty(R.at(t, 'jobs')) &&
    !R.has(HOLD, state)
  ) {
    status = 'waiting'
  }
  label =
    R.str(R.at(t, 'priority')) +
    ' · ' +
    R.str(phase) +
    ' · ' +
    R.str(people) +
    ' · 需求 v' +
    R.str(R.at(t, 'version')) +
    ' · 返工 ' +
    R.str(R.at(t, 'rounds'))
  return {
    status: status,
    summary: label,
    title: R.at(t, 'title'),
    next: R.at(t, 'next'),
    item: R.at(t, 'item'),
  }
}

export function fresh(x: any, ts: any): any {
  let criteria: any, mode: any, reason: any
  criteria = names(x, 'criteria')
  mode = R.get(x, 'mode', 'delivery')
  need(R.has(new Set<any>(['delivery', 'report']), mode), 'mode 为 delivery 或 report')
  reason = mode === 'report' ? val(x, 'scopeReason') : ''
  return {
    item: R.at(x, 'item'),
    title: val(x, 'title', 120),
    project: val(x, 'project'),
    priority: R.get(x, 'priority', 'P2'),
    mode: mode,
    scopeReason: reason,
    criteria: criteria,
    stage: 'queued',
    version: 1,
    rev: 0,
    owner: '研发总负责人',
    jobs: {},
    rounds: 0,
    causes: {},
    candidate: '',
    run: '',
    evidence: '',
    next: '需求分析',
    created: ts,
    updated: ts,
    synced: 0,
  }
}

export function assignment(t: any): any {
  let r: any, step: any
  step = R.at(t, 'stage')
  r = R.get(t, 'repair', {})
  if (step === 'test') {
    return R.get(t, 'tester', R.get(r, 'tester', '测试工程师'))
  }
  if (step === 'fix') {
    return R.get(r, 'owner')
  }
  if (step === 'diagnose') {
    return '架构师'
  }
  if (step === 'build') {
    return R.get(R.get(t, 'verification', {}), 'role')
  }
  return null
}

export function next_step(t: any): any {
  let attention: any, check: any, h: any, name: any, proof: any, r: any, review: any, role: any, step: any
  step = R.at(t, 'stage')
  r = R.get(t, 'repair', {})
  role = assignment(t)
  if (R.nonempty(R.get(t, 'checkStop')) && !R.has(R.union(HOLD, CLOSED), step)) {
    return { awaiting: 'check-stop' }
  }
  if (R.nonempty(delivery.pending_tree(t))) {
    return { nextAction: 'cleanup' }
  }
  if (!R.has(CLOSED, step)) {
    review = approval.intent(t)
    if (R.nonempty(review)) {
      return review
    }
  }
  if (R.has(R.union(HOLD, CLOSED), step)) {
    return {}
  }
  if (R.nonempty(R.get(t, 'workspaceWait'))) {
    return { awaiting: 'workspace' }
  }
  attention = Array.from(
    (function* (): Generator<any> {
      for (const [k, j] of R.items(R.entries(R.at(t, 'jobs')))) {
        if (!R.nonempty(R.get(j, 'attention'))) continue
        yield k
      }
    })(),
  )
  if (R.nonempty(attention)) {
    return { awaiting: 'inspect-worker', inspect: attention }
  }
  if (R.nonempty(R.get(t, 'recoveryLimit'))) {
    return { awaiting: 'decision' }
  }
  if (R.nonempty(ops_guard.busy(t))) {
    return {
      awaiting: R.nonempty(R.get(t, 'opsRunning')) ? 'ops-result' : 'ops-take',
      request: R.at(ops_guard.busy(t), 'request'),
    }
  }
  if (step === 'escalate') {
    return { awaiting: 'ruling' }
  }
  for ([name, h] of R.items(R.entries(R.get(t, 'handoffs', {})))) {
    if (
      !R.has(waits(t), R.at(h, 'job')) &&
      !R.any(
        (function* (): Generator<any> {
          for (const j of R.items(R.values(R.at(t, 'jobs')))) {
            yield R.equal(R.at(j, 'role'), name)
          }
        })(),
      )
    ) {
      return { dispatch: { ...h, step: 'recover' } }
    }
  }
  if (R.nonempty(R.at(t, 'jobs')) || R.nonempty(waits(t))) {
    return {}
  }
  check = devcheck.suggest(t)
  if (R.nonempty(check)) {
    return { devCheck: check }
  }
  if (!R.nonempty(role)) {
    return {}
  }
  if (R.has(['build', 'fix'], step) && R.nonempty(devcheck.unfinished(t))) {
    return {
      dispatch: {
        role: role,
        chat: R.get(R.get(t, 'chats', {}), role, 'new'),
        failed: devcheck.unfinished(t),
        step: step,
      },
    }
  }
  proof =
    step === 'test'
      ? R.get(t, 'testRef')
      : step === 'build'
        ? R.get(t, 'inlineProof')
        : R.get(r, step + 'Ref')
  if (R.nonempty(proof)) {
    return {
      awaiting: R.at({ test: 'verdict', fix: 'candidate', diagnose: 'route', build: 'candidate' }, step),
    }
  }
  return {
    dispatch: {
      role: role,
      chat: R.get(R.get(t, 'chats', {}), role, 'new'),
      failed: R.get(r, 'failed', []),
      step: step,
    },
  }
}

export function save_proof(t: any, job: any, completed: any): any {
  let stage: any, target: any
  if (
    R.nonempty(R.get(job, 'jointCheck')) ||
    R.nonempty(R.get(job, 'parentRef')) ||
    !R.equal(R.at(job, 'role'), assignment(t)) ||
    R.at(t, 'stage') === 'build'
  ) {
    return null
  }
  stage = R.at(t, 'stage')
  target = stage === 'test' ? t : R.at(t, 'repair')
  R.pop(target, stage + 'Ref', null)
  if (R.nonempty(completed)) {
    target[stage + 'Ref'] = R.at(job, 'ref')
  }
  return null
}

export function reset_check(t: any): any {
  let k: any
  for (k of ['verification', 'inlineProof', 'testRef', 'runtimeProof', 'tester']) {
    R.pop(t, k, null)
  }
  return null
}

export function engineer(x: any, t: any): any {
  let role: any
  role = val(x, 'owner')
  if (R.get(R.get(t, 'verification', {}), 'kind') === 'design') {
    need(role === '架构师', '文档修订由原架构师处理')
  } else if (R.get(R.get(t, 'verification', {}), 'kind') === 'runtime-edit') {
    need(R.equal(role, QA), '网页配置仅由原测试岗位在授权范围内调整')
  } else {
    need(R.has(ENGINEERS, role), '主修人使用前端或后端岗位，全栈由其中一人兼任')
  }
  return role
}

export function route_failure(t: any, x: any): any {
  let cause: any, owner: any, r: any
  r = R.at(t, 'repair')
  cause = val(x, 'cause')
  owner = engineer(x, t)
  if (R.nonempty(R.get(t, 'verification')) && !R.equal(R.at(R.at(t, 'verification'), 'role'), owner)) {
    R.pop(t, 'verification')
  }
  R.update(r, { owner: owner, cause: cause })
  R.at(t, 'causes')[cause] = R.get(R.at(t, 'causes'), cause, 0) + 1
  if (R.at(t, 'rounds') >= 3) {
    R.update(t, {
      stage: 'decision',
      previous: 'escalate',
      owner: '研发总负责人',
      next: '返工次数耗尽，等待用户决策',
    })
  } else if (
    R.at(R.at(t, 'causes'), cause) >= 2 ||
    R.any(
      (function* (): Generator<any> {
        for (const k of R.items(R.get(r, 'defects', []))) {
          yield R.at(R.at(R.at(t, 'defects'), k), 'failures') >= 2
        }
      })(),
    )
  ) {
    R.update(t, { stage: 'escalate', owner: '研发总负责人', next: '本单负责人核对失败证据并裁决' })
  } else {
    approval.retry(t)
    R.update(t, { stage: 'fix', rounds: R.at(t, 'rounds') + 1, owner: owner, next: val(x, 'note') })
  }
  return null
}

export function waits(t: any): any {
  return { ...R.get(t, 'slotWait', {}), ...R.get(t, 'accountWait', {}) }
}

export function clear_wait(t: any, job: any): any {
  account_pool.clear_wait(t, job)
  R.pop(R.get(t, 'slotWait', {}), job, null)
  if (!R.nonempty(R.get(t, 'slotWait'))) {
    R.pop(t, 'slotWait', null)
  }
  return null
}

export function available(db: any, data: any): any {
  let owners: any, pid: any, ready: any, req: any, root: any, seen: any, t: any
  ready = Array.from(
    (function* (): Generator<any> {
      for (const [a, _] of R.items(schedule.plan(db, data))) {
        yield a
      }
    })(),
  )
  seen = R.set()
  for (t of R.items(data)) {
    pid = R.get(t, 'projectId')
    if (
      R.at(t, 'stage') !== 'integrate' ||
      !R.nonempty(pid) ||
      R.has(seen, pid) ||
      !R.nonempty(schedule.allowed(db, t)) ||
      R.nonempty(schedule.prerequisites(t, data))
    ) {
      continue
    }
    root = R.get(R.get(R.get(projects.config(db), 'projects', {}), pid, {}), 'root')
    if (R.nonempty(root) && !R.nonempty(delivery.holders(t, data, R.Path(root)))) {
      R.add(seen, pid)
      ready.push({
        item: R.at(t, 'item'),
        version: R.at(t, 'version'),
        job: 'integrate',
        step: 'integrate',
        coordinatorChat: R.at(t, 'coordinatorChat'),
      })
    }
  }
  for (t of R.items(data)) {
    req = R.get(t, 'workspaceWait')
    if (R.has(seen, R.get(t, 'projectId'))) {
      continue
    }
    if (
      !R.nonempty(req) ||
      R.has(R.union(HOLD, CLOSED), R.at(t, 'stage')) ||
      !R.nonempty(schedule.allowed(db, t)) ||
      R.nonempty(schedule.prerequisites(t, data))
    ) {
      continue
    }
    root = R.get(R.get(R.get(projects.config(db), 'projects', {}), R.at(t, 'projectId'), {}), 'root')
    if (!R.nonempty(root)) {
      continue
    }
    owners = delivery.holders(t, data, R.Path(root))
    if (
      !R.nonempty(owners) ||
      (R.at(req, 'mode') === 'read' &&
        !R.any(
          (function* (): Generator<any> {
            for (const o of R.items(data)) {
              yield R.chain(
                () => R.has(owners, R.at(o, 'item')),
                () => R.at(R.at(o, 'workspace'), 'mode') === 'write',
              )
            }
          })(),
        ))
    ) {
      R.add(seen, R.at(t, 'projectId'))
      ready.push({
        item: R.at(t, 'item'),
        version: R.at(t, 'version'),
        job: 'workspace',
        step: 'workspace',
        coordinatorChat: R.get(t, 'coordinatorChat'),
      })
    }
  }
  return ready
}

export function append_small(t: any, x: any): any {
  let added: any, early: any, prior: any, safe: any
  need(
    R.nonempty(R.get(t, 'smallBatch')) &&
      R.equal(R.get(t, 'projectId'), R.get(x, 'projectId')) &&
      R.at(t, 'mode') === 'delivery' &&
      R.get(x, 'risk') === 'low' &&
      R.get(x, 'exposure') !== 'high' &&
      !R.nonempty(R.get(x, 'independentRequired')) &&
      !R.has(R.union(HOLD, CLOSED), R.at(t, 'stage')) &&
      !R.nonempty(R.get(t, 'checkStop')) &&
      !R.nonempty(R.get(t, 'recoveryLimit')),
    '仅允许同项目、同授权、同验收边界的小项加入活动批次',
  )
  added = names(x, 'criteria')
  prior = new Set<any>(
    (function* (): Generator<any> {
      for (const b of R.items(R.get(t, 'batches', []))) {
        for (const a of R.items(R.at(b, 'criteria'))) {
          yield a
        }
      }
    })(),
  )
  need(
    !R.nonempty(
      R.intersect(
        R.set(added),
        R.union(R.union(prior, R.set(R.at(t, 'criteria'))), R.set(R.get(t, 'nextBatch', []))),
      ),
    ),
    '小项重复，请沿用原编号',
  )
  early = R.chain(
    () => R.has(['queued', 'plan'], R.at(t, 'stage')),
    () => !R.nonempty(R.at(t, 'jobs')),
    () => !R.nonempty(waits(t)),
  )
  safe = R.chain(
    () => R.at(t, 'stage') === 'build',
    () => R.get(x, 'compatible') === true,
    () => !R.nonempty(R.get(t, 'verification')),
    () => !R.nonempty(R.get(t, 'candidate')),
    () => !R.nonempty(R.get(t, 'handoffs')),
    () => !R.nonempty(R.get(t, 'batchExtended')),
    () => !R.nonempty(R.get(t, 'smoke')),
    () =>
      !R.any(
        (function* (): Generator<any> {
          for (const j of R.items(R.values(R.at(t, 'jobs')))) {
            yield R.first(
              () => R.get(j, 'jointCheck'),
              () => R.get(j, 'before'),
              () => R.get(j, 'after'),
            )
          }
        })(),
      ),
    () => !R.nonempty(R.get(t, 'rounds')),
    () =>
      R.equal(
        R.get(R.get(t, 'workspace', {}), 'head'),
        R.get(t, 'batchBase', R.get(R.get(t, 'workspace', {}), 'base')),
      ),
  )
  if (
    (R.nonempty(early) || R.nonempty(safe)) &&
    !R.nonempty(R.get(t, 'nextBatch')) &&
    !R.nonempty(R.get(x, 'defer'))
  ) {
    R.extend(R.at(t, 'criteria'), added)
    policy.extend(t, x, false)
    if (!R.nonempty(early)) {
      t['batchExtended'] = true
    }
  } else {
    R.extend(R.setdefault(t, 'nextBatch', []), added)
    policy.extend(t, x, true)
  }
  val(x, 'note')
  return null
}

export function advance_batch(t: any): any {
  let k: any
  if (!R.nonempty(R.get(t, 'smallBatch')) || R.at(t, 'stage') !== 'done') {
    return null
  }
  R.setdefault(t, 'batches', []).push(
    R.record(
      (function* (): Generator<any> {
        for (const k of [
          'version',
          'criteria',
          'candidate',
          'testRef',
          'evidence',
          'build',
          'verification',
          'runtimeProof',
          'assessment',
          'checks',
          'touches',
        ]) {
          if (!R.has(t, k)) continue
          yield [k, R.at(t, k)]
        }
      })(),
    ),
  )
  if (!R.nonempty(R.get(t, 'nextBatch'))) {
    return null
  }
  reset_check(t)
  for (k of ['build', 'batchExtended', 'lastStep', 'waitingGrant']) {
    R.pop(t, k, null)
  }
  if (R.nonempty(R.get(t, 'workspace'))) {
    t['batchBase'] = R.at(R.at(t, 'workspace'), 'head')
  }
  policy.reset(t, {}, true)
  R.update(t, {
    criteria: R.pop(t, 'nextBatch'),
    stage: 'plan',
    version: R.at(t, 'version') + 1,
    rounds: 0,
    causes: {},
    candidate: '',
    evidence: '',
    next: '上一批已通过，在本卡继续下一批计划',
  })
  return null
}

export function apply(t: any, x: any, allrows: any, db: any): any {
  let a: any,
    account: any,
    active: any,
    b: any,
    c: any,
    chat: any,
    completed: any,
    creating: any,
    defect: any,
    dest: any,
    expected: any,
    failed: any,
    field: any,
    handoff: any,
    j: any,
    job: any,
    jobs: any,
    k: any,
    mode: any,
    num: any,
    ok: any,
    old: any,
    oldWait: any,
    op: any,
    parent: any,
    pool: any,
    prior: any,
    q: any,
    r: any,
    reason: any,
    ref: any,
    result: any,
    role: any,
    route: any,
    routes: any,
    run: any,
    s: any,
    tester: any,
    v: any,
    w: any
  op = R.at(x, 'op')
  s = R.at(t, 'stage')
  jobs = R.at(t, 'jobs')
  if (op === 'sync') {
    t['synced'] = R.at(t, 'rev')
    return null
  }
  if (op === 'new') {
    return null
  }
  if (op === 'answer') {
    need(R.get(x, 'verified') === true, '核实用户本人明确回复和材料版本')
    return approval.answer(t, x)
  }
  if (op === 'graph') {
    return task_graph.reset(t, R.get(x, 'nodes'))
  }
  if (R.has(ops_guard.OPS, op)) {
    return ops_guard.apply(db, t, x, allrows)
  }
  if (op === 'review') {
    return approval.review(t, x)
  }
  if (op === 'change') {
    return approval.delta(t, x)
  }
  if (op === 'repair-review') {
    need(
      s === 'decision' &&
        R.nonempty(R.get(t, 'repair')) &&
        R.at(t, 'rounds') >= 3 &&
        R.get(t, 'previous') === 'escalate',
      '只有返工超限才提交新方案',
    )
    return approval.start(t, x, 'repair')
  }
  if (op === 'reopen') {
    need(R.get(x, 'workType') !== 'maintenance', 'Git 维护用独立关联单，无需重开研发任务')
    need(
      !R.nonempty(jobs) && !R.nonempty(R.get(t, 'checkStop')) && !R.nonempty(waits(t)),
      '有在途或未核实的结果，先核对',
    )
    need(s === 'done', '只允许重新打开已验收的需求，取消后另建关联需求')
    mode = R.get(x, 'mode', R.get(t, 'mode', 'delivery'))
    need(R.has(new Set<any>(['delivery', 'report']), mode), '核实本次授权范围')
    if (!R.equal(mode, R.get(t, 'mode', 'delivery'))) {
      if (R.nonempty(R.get(t, 'projectId')) && mode === 'delivery' && R.get(x, 'workType') !== 'research') {
        need(R.has(x, 'size') && R.has(x, 'hasUI'), '由报告进入实施先按本次授权重新判定规模和审批')
      }
      R.update(t, { mode: mode, scopeReason: val(x, 'scopeReason') })
    }
    if (R.nonempty(R.get(R.get(t, 'review', {}), 'steps'))) {
      R.setdefault(t, 'priorReviews', []).push(R.at(R.at(t, 'review'), 'accepted'))
      R.at(t, 'review')['accepted'] = {}
    }
    if (R.nonempty(R.get(t, 'maintenance'))) {
      R.setdefault(t, 'priorMaintenance', []).push(R.pop(t, 'maintenance'))
      need(
        R.has(x, 'criteria') && R.has(x, 'size') && R.has(x, 'hasUI'),
        '维护后恢复研发，请按实际研发范围重新标明本次需求及规模',
      )
    }
    evolution.reopen(t, x)
    policy.reset(t, x)
    R.pop(t, 'reportedFailures', null)
    R.pop(t, 'reportGaps', null)
    R.pop(t, 'externalClosure', null)
    R.pop(t, 'repair', null)
    reset_check(t)
    R.update(t, {
      stage: 'plan',
      version: R.at(t, 'version') + 1,
      candidate: '',
      evidence: '',
      rounds: 0,
      causes: {},
      owner: '研发总负责人',
      next: val(x, 'note'),
    })
    return null
  }
  need(!R.has(CLOSED, s), '已关闭')
  if (op === 'append') {
    return append_small(t, x)
  }
  if (op === 'revise' && R.nonempty(R.get(t, 'nextBatch'))) {
    need(
      !R.nonempty(R.intersect(R.set(names(x, 'criteria')), R.set(R.at(t, 'nextBatch')))),
      '不得把已排入下一批的项重复计入本批',
    )
  }
  if (op === 'priority') {
    t['priority'] = val(x, 'priority')
    return null
  }
  if (op === 'bind') {
    run = val(x, 'run')
    need(!R.nonempty(R.at(t, 'run')) || R.equal(R.at(t, 'run'), run), '已有 Run')
    need(
      !R.any(
        (function* (): Generator<any> {
          for (const o of R.items(allrows)) {
            yield R.chain(
              () => !R.equal(R.at(o, 'item'), R.at(t, 'item')),
              () => R.equal(R.at(o, 'run'), run),
            )
          }
        })(),
      ),
      'Run 已绑定其他事项',
    )
    t['run'] = run
    return null
  }
  if (op === 'unqueue') {
    job = val(x, 'job')
    need(R.has(waits(t), job), '没有对应排队项')
    clear_wait(t, job)
    t['next'] = val(x, 'note')
    return null
  }
  if (op === 'checked') {
    job = val(x, 'job')
    need(R.has(R.get(t, 'checkStop', {}), job), '缺少对应中断记录')
    need(R.equal(R.at(R.at(R.at(t, 'checkStop'), job), 'ref'), val(x, 'ref')), '原派工引用不符')
    t['next'] = val(x, 'note')
    if (R.has(x, 'recover')) {
      recovery.recover(t, x, job, R.at(R.at(t, 'checkStop'), job))
    }
    if (R.get(x, 'completed') === true) {
      need(!R.has(HOLD, s), '暂停或阻塞期间不得补记交付，恢复后重新核验')
      if (R.nonempty(R.get(t, 'verification')) && R.has(new Set<any>(['build', 'fix']), s)) {
        delivery.inline_release(t, R.at(R.at(t, 'checkStop'), job), x)
      }
      work_receipt.record(t, R.at(R.at(t, 'checkStop'), job), x)
      save_proof(t, R.at(R.at(t, 'checkStop'), job), true)
    }
    delete R.at(t, 'checkStop')[job]
    if (!R.nonempty(R.at(t, 'checkStop'))) {
      R.pop(t, 'checkStop')
    }
    return null
  }
  if (op === 'depend') {
    need(R.has(['queued', 'plan', 'build', 'blocked'], s), '候选验收后先分析变更再调整依赖')
    schedule.depend(t, x, allrows)
    return null
  }
  if (
    op === 'reserve' &&
    R.get(t, 'stage') === 'test' &&
    R.equal(R.get(x, 'role'), QA) &&
    R.nonempty(casebook.required(t))
  ) {
    case_changes.requireCoverage(t)
  }
  if (op === 'reserve') {
    need(
      R.has(new Set<any>(['plan', 'build', 'test', 'fix', 'diagnose']), s),
      '当前阶段不可派工，裁决由本单负责人处理',
    )
    if (R.has(x, 'accountPool')) {
      x = { ...x, accountPool: account_pool.canonical(val(x, 'accountPool', 350)) }
    }
    need(R.nonempty(R.at(t, 'run')), '请先绑定实际 Run')
    job = val(x, 'job')
    need(!R.has(jobs, job), '已占用任务编号')
    role = val(x, 'role')
    if (R.nonempty(R.get(t, 'coordinatorChat'))) {
      need(R.has(SPECIALISTS, role) || role === 'Worker', '仅向团队在用岗位派工，评审及裁决由本单负责人完成')
    }
    if (R.nonempty(R.get(t, 'verification')) && R.has(new Set<any>(['build', 'fix', 'test']), s)) {
      need(
        R.equal(role, assignment(t)) && !R.nonempty(R.get(t, 'inlineProof')) && s !== 'test',
        '单岗位任务复用原验收证据。范围扩大或需单独复验请先切回独立验收',
      )
    }
    need(!R.has(x, 'testData'), 'testData 由调度器分配，独立新建测试数据用 dataMode=create')
    prior = R.first(
      () => R.get(waits(t), job),
      () => R.get(R.get(t, 'handoffs', {}), role, {}),
    )
    for (const option of ['accountCount', 'restartCase', 'restartFor', 'fullRetest']) {
      if (prior && R.has(prior, option))
        need(R.equal(R.setdefault(x, option, prior[option]), prior[option]), '不能改动原排队任务的验收范围')
    }
    if (x.accountCount !== undefined)
      need(
        x.accountPool && t.coordinatorChat && role === QA && s === 'test' && [1, 2].includes(x.accountCount),
        '跨身份实测需按同一已登记账号池申请两份测试身份',
      )
    if (x.restartCase !== undefined) {
      need(
        role === QA &&
          s === 'test' &&
          t.build?.validation === 'runtime' &&
          t.workspace?.mode === 'write' &&
          t.mode === 'delivery' &&
          t.coordinatorChat &&
          typeof x.restartCase === 'string' &&
          Object.hasOwn(t.cases || {}, x.restartCase) &&
          x.environmentMode === 'exclusive' &&
          R.nonempty(projects.bound(db, t).runtime?.localAI),
        '仅已登记本机独占环境的测试岗可指定原用例验证同产物重启',
      )
    }
    if (x.fullRetest !== undefined)
      need(x.fullRetest === true && role === QA && s === 'test', '仅测试岗可明确全量重测')
    for (field of ['jointCheck', 'sharedLogic']) {
      if (R.nonempty(prior) && (R.has(prior, field) || R.has(x, field))) {
        need(
          R.equal(R.setdefault(x, field, R.get(prior, field, false)), R.get(prior, field, false)),
          '排队或接管不可改变派工类型',
        )
      }
    }
    devcheck.prepare(t, x, prior)
    creating = R.get(x, 'dataMode') === 'create'
    if (R.nonempty(creating)) {
      need(
        R.nonempty(R.get(t, 'projectId')) &&
          (R.nonempty(R.get(x, 'jointCheck')) ||
            (R.equal(role, QA) &&
              s === 'test' &&
              R.equal(R.get(t, 'tester'), role) &&
              R.get(R.get(t, 'build', {}), 'validation') === 'runtime')) &&
          !R.nonempty(R.get(x, 'parentRef')) &&
          !R.nonempty(R.get(x, 'system')) &&
          R.get(x, 'environmentMode', 'exclusive') === 'exclusive',
        'dataMode=create 仅用于原岗联调或测试工程师独立运行验收，须独占环境。已有对象用 write 加实际 data 资源',
      )
      x = { ...x, dataMode: 'write', environmentMode: 'exclusive' }
    }
    x = { ...recovery.resume_fields(t, x, role, job) }
    oldWait = R.get(waits(t), job, {})
    for (field of ['scope', 'include']) {
      if (R.has(oldWait, field)) {
        need(
          R.equal(R.setdefault(x, field, R.at(oldWait, field)), R.at(oldWait, field)),
          '请沿用排队时的派工范围',
        )
      }
    }
    policy.scope(t, x, role)
    if (R.has(x, 'include')) {
      need(
        R.isKind(R.at(x, 'include'), 'list') && R.within(R.set(R.at(x, 'include')), R.set(policy.DOCUMENTS)),
        '材料类型无效',
      )
    }
    for (k of ['environmentMode', 'dataMode', 'buildTool', 'chat', 'replacementReason', 'parentRef']) {
      if (R.has(oldWait, k)) {
        R.setdefault(x, k, R.at(oldWait, k))
      }
    }
    if (R.nonempty(R.get(t, 'coordinatorChat'))) {
      if (role === 'Worker') {
        parent = val(x, 'parentRef')
        need(
          !R.has(x, 'chat') &&
            !R.equal(role, assignment(t)) &&
            R.any(
              (function* (): Generator<any> {
                for (const j of R.items(R.values(jobs))) {
                  yield R.chain(
                    () => R.get(j, 'chat'),
                    () => R.equal(R.at(j, 'ref'), parent),
                  )
                }
              })(),
            ),
          '辅助 Worker 需关联本单在途岗位聊天，不能代替主责岗位',
        )
        need(!R.nonempty(oldWait) || R.equal(R.get(oldWait, 'parentRef'), parent), '排队期间不能更换主派工')
        policy.limit_worker(
          x,
          R.next(
            (function* (): Generator<any> {
              for (const j of R.items(R.values(jobs))) {
                if (!(R.nonempty(R.get(j, 'chat')) && R.equal(R.at(j, 'ref'), parent))) continue
                yield j
              }
            })(),
          ),
        )
      } else {
        need(!R.has(x, 'parentRef'), '主责岗位须使用独立 Bot 聊天')
        R.setdefault(x, 'chat', R.get(R.get(t, 'chats', {}), role, 'new'))
      }
    }
    if (x.restartFor !== undefined) {
      need(
        typeof x.restartFor === 'string' && x.restartFor.trim() === x.restartFor && !!x.restartFor,
        '须传原测试 job',
      )
      restart.assign(t, x)
    }
    if (R.equal(role, work_receipt.OPS)) {
      need(
        R.nonempty(R.get(t, 'projectId')) &&
          (R.has(['build', 'fix', 'diagnose'], s) || !!x.restartFor) &&
          !R.nonempty(R.get(t, 'verification')) &&
          R.has(['read', 'exclusive'], R.get(x, 'environmentMode')) &&
          !R.nonempty(R.get(x, 'accountPool')) &&
          !R.nonempty(R.get(x, 'dataMode')) &&
          !R.nonempty(R.get(x, 'resources')) &&
          !R.nonempty(R.get(x, 'system')) &&
          (!R.nonempty(R.get(x, 'buildTool')) || R.at(x, 'environmentMode') === 'exclusive'),
        '实施岗仅本机环境，使用 environmentMode=exclusive 或 read，不分配代码、账户、远程或数据写入',
      )
    }
    r = R.has(x, 'resources')
      ? Array.from(
          (function* (): Generator<any> {
            for (const a of R.items(names(x, 'resources'))) {
              yield key(a)
            }
          })(),
        )
      : ['slot:' + R.str(R.at(t, 'item')) + '/' + R.str(job)]
    if (R.nonempty(oldWait) && !R.has(x, 'resources')) {
      r = R.copy(R.at(oldWait, 'resources'))
    }
    prior = R.first(
      () => oldWait,
      () => R.get(R.get(t, 'handoffs', {}), role, {}),
    )
    if (R.nonempty(prior)) {
      need(!R.nonempty(creating) || R.nonempty(R.get(prior, 'testData')), '接管或排队不能更换数据目标')
      if (R.nonempty(R.get(prior, 'testData'))) {
        x['testData'] = R.at(prior, 'testData')
      }
    }
    if (R.nonempty(R.get(R.get(t, 'caseSource', {}), 'copyFrom')) && R.equal(role, QA) && s === 'test') {
      need(
        R.nonempty(creating) || R.nonempty(R.get(x, 'testData')),
        '复制只在 dataMode=create 的隔离测试中使用',
      )
    }
    if (R.nonempty(creating) || R.nonempty(R.get(x, 'testData'))) {
      delivery.isolate_test_data(t, x, r)
    }
    if (x.restartFor) {
      delivery.verify(db, t, true)
      need(
        r.every((v: string) => v.startsWith('slot:')),
        '重启协作沿用原测试环境占用，不能添加写入范围',
      )
    } else r = delivery.resource_keys(db, t, x, r)
    handoff = R.get(R.get(t, 'handoffs', {}), role)
    if (R.nonempty(handoff)) {
      need(R.equal(R.set(R.at(handoff, 'resources')), R.set(r)), '接管必须保留原资源边界')
    }
    active = Array.from(
      (function* (): Generator<any> {
        for (const o of R.items(allrows)) {
          for (const a of R.items(R.values(R.at(o, 'jobs')))) {
            yield [R.at(o, 'item'), a]
          }
        }
      })(),
    )
    need(
      !R.any(
        (function* (): Generator<any> {
          for (const [k, stop] of R.items(R.entries(R.get(t, 'checkStop', {})))) {
            yield R.first(
              () => R.equal(k, job),
              () => R.equal(R.at(stop, 'role'), role),
            )
          }
        })(),
      ),
      '先核实上次派工结果，用 checked 记录恢复依据',
    )
    need(
      !R.any(
        (function* (): Generator<any> {
          for (const [num, j] of R.items(active)) {
            yield R.chain(
              () => R.equal(num, R.at(t, 'item')),
              () => R.equal(R.at(j, 'role'), role),
            )
          }
        })(),
      ),
      '本需求该角色已有派工，请核对或等待释放',
    )
    q = waits(t)
    need(
      !R.any(
        (function* (): Generator<any> {
          for (const [k, w] of R.items(R.entries(q))) {
            yield R.chain(
              () => !R.equal(k, job),
              () => R.equal(R.at(w, 'role'), role),
            )
          }
        })(),
      ),
      '该角色正在排队，先核实原任务',
    )
    if (R.has(q, job)) {
      w = R.at(q, job)
      if (!R.has(x, 'resources')) {
        r = R.copy(R.at(w, 'resources'))
      }
      need(
        R.equal(R.get(w, 'pool'), R.get(x, 'accountPool')) &&
          R.equal(R.at(w, 'role'), role) &&
          R.equal(R.set(R.at(w, 'resources')), R.set(r)),
        '原排队条件已变，先核实并撤销旧排队',
      )
    }
    account_pool.direct(db, r)
    if (R.nonempty(R.get(t, 'coordinatorChat'))) {
      ;[ok, account] = schedule.request(db, allrows, t, x, job, role, r)
      if (!R.nonempty(ok)) {
        return null
      }
      if (R.nonempty(account)) {
        pool = R.at(x, 'accountPool')
        r.push(...(Array.isArray(account) ? account : [account]))
      }
    } else if (R.has(x, 'accountPool')) {
      val(x, 'note')
      need(
        !R.any(
          (function* (): Generator<any> {
            for (const a of R.items(r)) {
              yield R.startswith(a, 'account:')
            }
          })(),
        ),
        '不能同时指定账号和账号池',
      )
      pool = val(x, 'accountPool', 350)
      account = account_pool.allocate(db, allrows, pool)
      if (!R.nonempty(account) || R.len(active) >= R.at(schedule.policy(db), 'maxExecutors')) {
        account_pool.wait(t, job, pool, role, r)
        R.update(
          R.at(R.at(t, 'accountWait'), job),
          R.record(
            (function* (): Generator<any> {
              for (const k of ['scope', 'include']) {
                if (!R.has(x, k)) continue
                yield [k, R.at(x, k)]
              }
            })(),
          ),
        )
        return null
      }
      r.push(account)
    }
    for ([num, j] of R.items(active)) {
      for (a of R.items(r)) {
        for (b of R.items(R.at(j, 'resources'))) {
          need(
            !R.nonempty(overlap(a, b)),
            '资源 ' + R.str(a) + ' 与事项 #' + R.str(num) + ' 的 ' + R.str(b) + ' 冲突',
          )
        }
      }
    }
    need(
      slotCost(x, t.jobs) === 0 || R.len(active) < R.at(schedule.policy(db), 'maxExecutors'),
      '执行名额已满，请排队',
    )
    clear_wait(t, job)
    expected = R.get(R.get(task_graph.preview(t), 'graph', {}), 'ready', [])
    jobs[job] = {
      role: role,
      resources: r,
      ref: '',
      since: now(),
      instruction: val(x, 'note'),
      engine: policy.engine(t, role, role === 'Worker' ? projects.config(db, 'models') : {}),
    }
    if (x.restartFor) {
      jobs[job].restartRef = jobs[x.restartFor].ref
      jobs[job].restartFor = x.restartFor
    }
    if (role === 'Worker' && R.nonempty(R.get(t, 'coordinatorChat'))) {
      R.at(jobs, job)['parentRef'] = R.strip(R.at(x, 'parentRef'))
    }
    if (R.nonempty(R.get(x, 'jointCheck'))) {
      R.at(jobs, job)['smokeBaseline'] = devcheck.current(t)
    } else if (
      R.has(ENGINEERS, role) &&
      R.has(['build', 'fix'], s) &&
      R.get(R.get(t, 'workspace', {}), 'mode') === 'write' &&
      !R.nonempty(maintenance.active(t))
    ) {
      R.at(jobs, job)['development'] = true
    }
    if (R.has(expected, job)) {
      R.at(jobs, job)['graphReady'] = true
    }
    for (field of R.items(recovery.PLACEMENT_FIELDS)) {
      if (R.has(x, field)) {
        R.at(jobs, job)[field] = R.at(x, field)
      }
    }
    R.at(jobs, job)['checkpoint'] = {
      at: now(),
      done: '已登记，未确认执行',
      next: val(x, 'note'),
      sideEffects: '未核实',
    }
    if (R.has(x, 'accountPool')) {
      const accounts = Array.isArray(account) ? account : [account]
      R.update(jobs[job], {
        accountPool: pool,
        account: accounts[0],
        ...(accounts.length > 1 ? { accounts } : {}),
      })
    }
    if (R.has(x, 'chat')) {
      route = val(x, 'chat')
      if (route !== 'new') {
        route = check_chat(t, role, route, allrows, R.at(jobs, job))
        need(R.equal(R.get(R.get(t, 'chats', {}), role), route), '未找到本需求的原聊天，请先核对路由')
      } else if (R.has(R.get(t, 'chats', {}), role)) {
        R.at(jobs, job)['replacementReason'] = val(x, 'replacementReason')
      }
      R.at(jobs, job)['target'] = route
    }
    t['next'] = val(x, 'note')
    return null
  }
  if (op === 'escalation') {
    need(
      !R.nonempty(
        R.subtract(
          R.set(x),
          new Set<any>([
            'op',
            'event',
            'item',
            'version',
            'rev',
            'run',
            'job',
            'taskId',
            'ref',
            'stopReason',
          ]),
        ),
      ),
      '异常事件只登记关联标识和原因，不收原始输出',
    )
    a = R.get(jobs, val(x, 'job'))
    need(
      R.nonempty(a) &&
        !R.has(a, 'chat') &&
        R.equal(R.at(a, 'ref'), val(x, 'ref')) &&
        R.equal(val(x, 'run'), R.at(t, 'run')) &&
        R.equal(val(x, 'taskId'), R.get(a, 'taskId')),
      '非本次在途 Worker 事件，先核实原 Run、任务和派工',
    )
    reason = val(x, 'stopReason', 64)
    need(
      R.nonempty(R.isascii(reason)) && R.nonempty(R.isalnum(R.replace(R.replace(reason, '_', ''), '-', ''))),
      '无效的停止原因',
    )
    a['attention'] = { event: R.at(x, 'event'), stopReason: reason, at: now() }
    return null
  }
  if (R.has(['attach', 'release'], op)) {
    job = val(x, 'job')
    need(R.has(jobs, job), '找不到该任务，核对旧回执')
    a = R.at(jobs, job)
    if (op === 'attach') {
      ref = val(x, 'ref')
      need(
        !R.nonempty(R.at(a, 'ref')) &&
          !R.any(
            (function* (): Generator<any> {
              for (const o of R.items(allrows)) {
                for (const j of R.items(R.values(R.at(o, 'jobs')))) {
                  yield R.equal(R.at(j, 'ref'), ref)
                }
              }
            })(),
          ),
        '重复派工引用',
      )
      if (R.nonempty(R.get(a, 'parentRef'))) {
        need(
          !R.has(x, 'chat') && R.has(x, 'taskId') && !R.nonempty(R.startswith(ref, 'msg_')),
          '辅助任务请关联真实 Task 和 Dispatch',
        )
      } else if (R.nonempty(R.get(t, 'coordinatorChat')) && R.has(a, 'target')) {
        need(!R.nonempty(R.startswith(ref, ['ctx_', 'dispatch:'])), '岗位派工必须关联原始 Bot 消息')
      }
      if (R.has(x, 'chat') || R.has(a, 'target')) {
        role = R.at(a, 'role')
        chat = check_chat(t, role, val(x, 'chat'), allrows, a)
        routes = R.setdefault(t, 'chats', {})
        need(R.has(['new', chat], R.get(a, 'target', 'new')), '回执目标与预留聊天不符')
        if (R.get(a, 'target') === 'new') {
          need(!R.has(R.get(t, 'usedChats', []), chat), '新会话回执指向已用聊天，请核实真实收件人')
        }
        if (
          R.has(routes, role) &&
          !R.equal(R.at(routes, role), chat) &&
          !R.nonempty(R.get(a, 'replacementReason'))
        ) {
          val(x, 'replacementReason')
        }
        routes[role] = a['chat'] = chat
        t['usedChats'] = R.sorted([R.union(R.set(R.get(t, 'usedChats', [])), new Set<any>([chat]))], {})
      }
      if (R.has(x, 'taskId')) {
        need(!R.has(a, 'chat'), '定向 Bot 关联原消息，Worker 关联 Task')
        a['taskId'] = val(x, 'taskId')
      }
      t['attemptCount'] = R.get(t, 'attemptCount', 0) + 1
      a['ref'] = ref
      a['progressAt'] = now()
      policy.track_scope(t, a)
      recovery.attach(t, a)
      if (!R.nonempty(R.get(a, 'previousRef'))) {
        R.update(R.at(a, 'checkpoint'), { at: now(), done: '已派工，等待执行证据' })
      }
    } else {
      need(
        R.equal(R.at(a, 'ref'), R.get(x, 'ref')) && R.get(x, 'confirmed') === true,
        '核对派工引用及实际停止证据',
      )
      if (R.nonempty(R.get(a, 'chat'))) {
        need(
          !R.any(
            (function* (): Generator<any> {
              for (const group of [jobs, waits(t), R.get(t, 'checkStop', {}), R.get(t, 'handoffs', {})]) {
                for (const child of R.items(R.values(group))) {
                  yield R.equal(R.get(child, 'parentRef'), R.at(a, 'ref'))
                }
              }
            })(),
          ),
          '先核实并结束关联辅助任务，再释放岗位派工',
        )
      }
      restart.assertFree(t, job)
      if (a.restartFor) restart.currentTarget(t, a)
      t['next'] = val(x, 'note')
      completed = R.get(x, 'completed', false)
      need(
        R.isKind(completed, 'bool') && (!R.nonempty(completed) || R.nonempty(R.at(a, 'ref'))),
        '交付必须有实际派工引用和布尔完成标记',
      )
      if (
        R.nonempty(completed) &&
        R.get(R.get(t, 'build', {}), 'validation') === 'runtime' &&
        s === 'test' &&
        R.equal(R.at(a, 'role'), R.at(t, 'tester'))
      ) {
        need(retry.validPair(a), '缺少本次运行验收的前后观测，未完成请如实停操')
        // Keep the prior proof available until the receipt has been merged.
      }
      if (
        R.nonempty(completed) &&
        R.nonempty(R.get(t, 'verification')) &&
        R.has(new Set<any>(['build', 'fix']), s)
      ) {
        delivery.inline_release(t, a, x)
      }
      if (R.nonempty(completed) && R.nonempty(R.get(a, 'receipt'))) {
        need(
          R.all(
            (function* (): Generator<any> {
              for (const [k, v] of R.items(R.entries(R.at(a, 'receipt')))) {
                yield R.equal(R.get(x, k), v)
              }
            })(),
          ),
          '必须沿用原测试岗已登记的逐项回执',
        )
      }
      if (
        R.nonempty(completed) &&
        s === 'test' &&
        R.equal(R.at(a, 'role'), QA) &&
        R.nonempty(casebook.required(t))
      ) {
        need(
          R.nonempty(casebook.valid(t)) && R.nonempty(R.get(x, 'results')),
          '需已冻结用例和逐项 results，未执行用 UNTESTED',
        )
      }
      work_receipt.record(t, a, x)
      if (a.restartFor && completed) restart.complete(t, a, x)
      if (completed && t.build?.validation === 'runtime' && s === 'test' && a.role === t.tester) {
        t.runtimeProof = { ref: a.ref, observed: a.after, candidate: t.candidate }
      }
      account_pool.release(db, t, a, x)
      if (
        R.nonempty(R.at(a, 'ref')) &&
        !R.nonempty(completed) &&
        !(R.nonempty(R.get(a, 'accountPool')) && R.get(x, 'accountStatus') === 'online')
      ) {
        recovery.record_stop(t, job, a)
      }
      if (R.nonempty(R.at(a, 'ref'))) {
        t['lastStep'] = {
          job: job,
          role: R.at(a, 'role'),
          ref: R.at(a, 'ref'),
          stage: s,
          candidate: R.at(t, 'candidate'),
          checkpoint: R.get(a, 'checkpoint'),
          completed: completed,
          note: R.at(t, 'next'),
        }
      }
      save_proof(t, a, completed)
      if (
        R.nonempty(completed) &&
        s === 'test' &&
        R.equal(R.at(a, 'role'), QA) &&
        R.nonempty(casebook.required(t))
      ) {
        R.at(t, 'caseReport')['file'] = casebook.publish(db, t, true)
      }
      delete jobs[job]
    }
    return null
  }
  if (op === 'note') {
    t['next'] = val(x, 'note')
    if (R.has(x, 'owner')) {
      t['owner'] = val(x, 'owner')
    }
    return null
  }
  need(!R.nonempty(jobs), '仍有在途执行，请核实停止并释放后再切换阶段')
  if (op === 'cancel') {
    need(!R.nonempty(R.get(t, 'checkStop')), '先核实副作用，不能通过取消提前释放资源')
    R.pop(t, 'slotWait', null)
    R.pop(t, 'handoffs', null)
    R.pop(t, 'recoveryLimit', null)
    R.pop(t, 'accountWait', null)
    R.pop(t, 'checkStop', null)
    R.pop(t, 'workspaceWait', null)
    R.pop(t, 'approval', null)
    R.update(t, { stage: 'canceled', next: val(x, 'note') })
    return null
  }
  if (op === 'resume') {
    need(R.has(HOLD, s), '当前状态无需恢复')
    if (R.nonempty(R.get(t, 'recoveryLimit'))) {
      val(x, 'userDecision')
      R.pop(t, 'recoveryLimit')
    }
    need(
      !(
        R.nonempty(R.get(t, 'repair')) &&
        R.at(t, 'rounds') >= 3 &&
        !R.nonempty(R.get(t, 'extraRepair')) &&
        R.at(t, 'previous') === 'escalate'
      ),
      '返工已用完，请提交新方案由用户决定是否再试一次或取消',
    )
    need(!R.nonempty(R.get(t, 'checkStop')), '请先逐项 checked 核实停止现场')
    retry.reconcileRounds(t, db)
    R.update(t, { stage: R.pop(t, 'previous'), next: val(x, 'note') })
    if (R.nonempty(R.get(t, 'pausedWorkspace'))) {
      R.pop(t, 'build', null)
      R.pop(t, 'testRef', null)
      R.pop(t, 'verification', null)
      t['candidate'] = ''
      t['next'] = '重新申请主工作区，按最新基线核实验收范围'
    }
    return null
  }
  if (R.has(HOLD, op)) {
    if (s === 'test' && op === 'blocked') {
      R.pop(t, 'testRef', null)
    }
    if (!R.has(HOLD, s)) {
      t['previous'] = s
    }
    R.update(t, { stage: op, next: val(x, 'note') })
    return null
  }
  need(!R.has(HOLD, s) || (s === 'decision' && op === 'revise'), '请先核实恢复条件')
  need(!R.nonempty(R.get(t, 'handoffs')) || op === 'revise', '有未接手的任务，先核实原派工')
  need(!R.nonempty(R.get(t, 'recoveryLimit')) || op === 'revise', '接管次数已达上限，请转 decision')
  need(
    !R.nonempty(R.get(t, 'checkStop')) || (op === 'verdict' && R.get(x, 'result') === 'BLOCKED'),
    '先核实中断现场并逐项 checked',
  )
  need(!R.nonempty(waits(t)) || op === 'revise', '仍有资源排队项，先核实处理')
  if (op === 'reassign') {
    need(R.has(new Set<any>(['fix', 'test']), s), '仅在主修或验收人员不可用时换岗')
    old = assignment(t)
    if (s === 'test') {
      dest = val(x, 'tester')
      need(R.equal(dest, QA), '独立验收由测试工程师完成')
      reset_check(t)
      t['tester'] = dest
    } else {
      dest = engineer(x, t)
      reset_check(t)
      need(!R.equal(dest, old), '同岗位换聊天请用 replacementReason')
      R.pop(R.at(t, 'repair'), 'fixRef', null)
      R.at(t, 'repair')['owner'] = dest
    }
    R.update(t, { owner: dest, next: val(x, 'note') })
  } else if (op === 'revise') {
    need(
      !R.nonempty(R.get(t, 'repair')) &&
        !R.nonempty(R.get(t, 'recoveryLimit')) &&
        !R.nonempty(R.get(t, 'checkStop')) &&
        !R.nonempty(R.get(t, 'handoffs')) &&
        s !== 'decision',
      '变更不能清空未结缺陷、待决策或中断记录',
    )
    R.pop(t, 'slotWait', null)
    if (R.nonempty(R.get(t, 'accountWait'))) {
      t['scopeChange'] = val(x, 'scopeChange')
      need(!R.equal(R.set(names(x, 'criteria')), R.set(R.at(t, 'criteria'))), '验收未变，不重置返工')
    }
    for (k of ['repair', 'testRef', 'previous', 'accountWait', 'recoveryLimit', 'handoffs', 'lastStep']) {
      R.pop(t, k, null)
    }
    reset_check(t)
    R.update(t, {
      stage: 'plan',
      version: R.at(t, 'version') + 1,
      criteria: names(x, 'criteria'),
      candidate: '',
      evidence: '',
      owner: '研发总负责人',
      next: val(x, 'note'),
    })
  } else if (op === 'plan') {
    need(s === 'queued', '已受理')
    policy.plan(t, x)
    R.update(t, { stage: 'plan', next: val(x, 'note') })
  } else if (op === 'build') {
    need(s === 'plan', '请先定义方案及验收条件')
    need(!R.has(x, 'copyFrom') || R.has(x, 'fromItem'), '复制来源须关联原测试事项')
    if (R.has(x, 'fromItem')) {
      prior = casebook.selected(db, t, x)
      need(
        R.all(
          (function* (): Generator<any> {
            for (const [k, v] of R.items(R.entries(R.at(prior, 'cases')))) {
              yield R.equal(R.get(R.get(x, 'cases', {}), k), v)
            }
          })(),
        ),
        '原定义已变化，重新确认本次范围',
      )
      t['caseSource'] = R.at(prior, 'source')
    }
    policy.plan(t, x)
    if (
      t.projectId &&
      (x.verification ?? 'independent') === 'independent' &&
      x.integration !== 'source' &&
      R.nonempty(t.cases)
    ) {
      case_changes.requireCoverage(t)
    }
    if (R.has([R.get(x, 'risk'), R.get(x, 'exposure')], 'high')) {
      R.setdefault(t, 'strategy', {})['exposure'] = 'high'
    }
    if (R.nonempty(R.get(t, 'independentRequired'))) {
      need(R.get(x, 'verification', 'independent') === 'independent', '本单已明确独立核验')
    }
    if (R.get(R.get(t, 'strategy', {}), 'exposure') === 'high') {
      need(R.get(x, 'verification', 'independent') === 'independent', '高风险保留独立验收')
    }
    delivery.plan_check(t, x)
    devcheck.configure(t, x)
    R.update(t, { stage: 'build', next: val(x, 'note') })
  } else if (op === 'independent') {
    need(R.nonempty(R.get(t, 'verification')) && R.has(['build', 'fix', 'test'], s), '原岗实测才需切换')
    if (s === 'fix' && R.get(R.get(t, 'verification', {}), 'kind') === 'design') {
      R.at(t, 'repair')['tester'] = QA
    }
    if (s === 'fix' && R.equal(R.at(R.at(t, 'repair'), 'owner'), QA)) {
      R.at(t, 'repair')['owner'] = engineer(x, {})
      R.pop(R.at(t, 'repair'), 'fixRef', null)
      t['owner'] = R.at(R.at(t, 'repair'), 'owner')
    }
    devcheck.transfer_self(t)
    reset_check(t)
    R.pop(t, 'caseReport', null)
    if (s === 'test') {
      R.update(t, { owner: QA, tester: QA })
      if (R.nonempty(R.get(t, 'cases')) && R.get(R.get(t, 'build', {}), 'validation') === 'runtime') {
        R.at(t, 'build')['caseDesign'] = true
      }
    } else if (s === 'build') {
      t['owner'] = '研发总负责人'
    }
    t['next'] = val(x, 'note')
  } else if (op === 'candidate') {
    need(R.has(['build', 'fix'], s), '当前不能提交候选版本')
    if (s === 'fix' && R.nonempty(R.get(t, 'repair'))) {
      need(R.nonempty(R.get(R.at(t, 'repair'), 'fixRef')), '缺少对应工程师的修复派工回执')
    }
    work_receipt.prepare(t, x)
    if (
      R.nonempty(R.get(t, 'projectId')) &&
      !R.nonempty(R.get(t, 'verification')) &&
      R.get(x, 'validation', 'runtime') === 'runtime' &&
      (R.nonempty(R.get(t, 'cases')) || R.nonempty(R.get(t, 'intakeId')))
    ) {
      case_changes.requireCoverage(t)
    }
    devcheck.candidate(t, x)
    c = val(x, 'candidate')
    need(!R.has(R.get(t, 'history', []), c), '使用新的唯一构建标识')
    R.setdefault(t, 'history', []).push(c)
    R.pop(t, 'assessment', null)
    policy.reasons(t, x)
    v = R.get(t, 'verification')
    tester = R.nonempty(v) ? R.at(v, 'role') : QA
    need(R.equal(R.get(x, 'tester', tester), tester), '验收人不符，核实本轮验收方式')
    R.pop(t, 'testRef', null)
    R.update(t, {
      stage: 'test',
      candidate: c,
      next: R.nonempty(v)
        ? R.at(v, 'kind') === 'design'
          ? '负责人复核设计文档'
          : '负责人核验实测'
        : '独立验收',
      owner: R.nonempty(v) ? '研发总负责人' : tester,
      tester: tester,
      evidence: '',
    })
  } else if (op === 'verdict') {
    need(s === 'test' && R.equal(val(x, 'candidate'), R.at(t, 'candidate')), '非当前待验收版本')
    result = val(x, 'result')
    retry.validateFailure(t, x)
    need(R.has(['PASS', 'FAIL', 'BLOCKED'], result), '无效结论')
    t['evidence'] = val(x, 'evidence', 500)
    if (result !== 'BLOCKED') {
      need(R.nonempty(R.get(t, 'testRef')), '需要当前候选版本的交付或实测回执')
    }
    if (R.has(x, 'tester')) {
      need(R.equal(val(x, 'tester'), assignment(t)), '验收人与本轮派工不符')
    }
    if (result === 'PASS') {
      if (!R.nonempty(R.get(t, 'verification')) && R.nonempty(casebook.required(t))) {
        need(
          R.nonempty(casebook.valid(t)) && R.nonempty(R.get(R.get(t, 'caseReport', {}), 'file')),
          '缺少测试设计或结果文档',
        )
      }
      need(
        !R.nonempty(R.get(t, 'cases')) ||
          R.equal(
            new Set<any>(
              (function* (): Generator<any> {
                for (const c of R.items(R.values(R.at(t, 'cases')))) {
                  yield R.at(c, 'ac')
                }
              })(),
            ),
            R.set(R.at(t, 'criteria')),
          ),
        '有验收项缺用例',
      )
      need(!R.nonempty(work_receipt.gaps(t)), '必验场景缺证或验证方式不符 ' + dump(work_receipt.gaps(t)))
    }
    policy.assess(t, x)
    if (result === 'PASS') {
      need(R.equal(R.set(names(x, 'passed')), R.set(R.at(t, 'criteria'))), '用例不全或未匹配')
      need(!R.nonempty(R.get(x, 'failed')) && !R.nonempty(R.get(x, 'blocked')), '仍有失败或阻塞')
      if (R.nonempty(R.get(t, 'verification'))) {
        need(
          R.get(x, 'independent') === false && R.get(x, 'reviewed') === true,
          '原岗实测需负责人核验，不能标作独立测试',
        )
      } else {
        need(R.get(x, 'independent') === true, '需要独立实测证据')
      }
      for (defect of R.items(R.values(R.get(t, 'defects', {})))) {
        if (R.has(R.at(t, 'criteria'), R.at(defect, 'criterion'))) {
          defect['state'] = 'passed'
        }
      }
      R.pop(t, 'repair', null)
      R.update(t, { stage: 'done', owner: '研发总负责人', next: '已验收' })
    } else if (result === 'BLOCKED') {
      if (
        R.get(t, 'mode') === 'report' &&
        R.nonempty(casebook.required(t)) &&
        R.nonempty(R.get(t, 'testRef')) &&
        R.equal(R.set(R.get(R.get(t, 'caseReport', {}), 'results', {})), R.set(R.at(t, 'cases'))) &&
        R.has(R.values(work_receipt.gaps(t)), 'BLOCKED')
      ) {
        return casebook.blocked_report(t)
      }
      if (R.nonempty(R.get(t, 'verification'))) {
        reset_check(t)
        R.update(t, { owner: QA, tester: QA })
      }
      R.pop(t, 'testRef', null)
      R.update(t, { stage: 'blocked', previous: 'test', next: val(x, 'note') })
    } else {
      need(R.within(R.set(names(x, 'failed')), R.set(R.at(t, 'criteria'))), '未定义的失败项')
      if (R.get(R.get(t, 'verification', {}), 'kind') === 'design') {
        x = { ...x }
        R.setdefault(x, 'owner', '架构师')
      } else if (R.get(t, 'mode') === 'report') {
        R.update(t, {
          stage: 'done',
          owner: '研发总负责人',
          next: '仅报告完成，产品未通过',
          reportedFailures: names(x, 'failed'),
        })
        return null
      }
      failed = names(x, 'failed')
      t['repair'] = {
        tester: assignment(t),
        failed: failed,
        baseline: R.at(t, 'candidate'),
        defects: approval.track(t, x, failed),
      }
      if (R.get(R.get(t, 'verification', {}), 'kind') === 'runtime-edit' && R.nonempty(R.get(x, 'cause'))) {
        x = { ...x }
        R.setdefault(x, 'owner', QA)
      }
      if (R.at(t, 'rounds') >= 3) {
        R.update(t, {
          stage: 'decision',
          previous: 'escalate',
          owner: '研发总负责人',
          next: '三轮返工已用完，待用户决策',
        })
      } else if (!R.nonempty(R.get(x, 'owner')) || !R.nonempty(R.get(x, 'cause'))) {
        R.update(t, { stage: 'diagnose', owner: '架构师', next: '只读定位，确定根因和主修角色' })
      } else {
        route_failure(t, x)
      }
    }
  } else if (op === 'route') {
    need(s === 'diagnose' && R.nonempty(R.get(R.at(t, 'repair'), 'diagnoseRef')), '先核实定位回执')
    route_failure(t, x)
  } else if (op === 'ruling') {
    need(
      s === 'escalate' && (R.at(t, 'rounds') < 3 || R.nonempty(R.get(t, 'extraRepair'))),
      '裁决不能绕过返工上限',
    )
    need(
      R.get(x, 'reviewed') === true && R.nonempty(R.get(t, 'testRef')) && R.nonempty(R.get(t, 'evidence')),
      '负责人须核对本轮失败回执与证据，再记录裁决依据',
    )
    R.at(t, 'repair')['owner'] = engineer(x, t)
    if (
      R.nonempty(R.get(t, 'verification')) &&
      !R.equal(R.at(R.at(t, 'verification'), 'role'), R.at(R.at(t, 'repair'), 'owner'))
    ) {
      R.pop(t, 'verification')
    }
    need(
      !R.any(
        (function* (): Generator<any> {
          for (const a of R.items(R.get(t, 'rulings', []))) {
            yield R.chain(
              () => R.equal(R.at(a, 'plan'), val(x, 'note')),
              () => R.equal(R.set(R.at(a, 'failed')), R.set(R.at(R.at(t, 'repair'), 'failed'))),
            )
          }
        })(),
      ),
      '同一失败项需调整处理方案',
    )
    R.setdefault(t, 'rulings', []).push({ plan: val(x, 'note'), failed: R.at(R.at(t, 'repair'), 'failed') })
    approval.retry(t)
    R.pop(t, 'extraRepair', null)
    R.at(t, 'repair')['ruling'] = { note: val(x, 'note'), testRef: R.at(t, 'testRef') }
    R.update(t, {
      stage: 'fix',
      rounds: R.at(t, 'rounds') + 1,
      owner: R.at(R.at(t, 'repair'), 'owner'),
      next: val(x, 'note'),
    })
  } else {
    throw new R.ValueError('不支持的操作')
  }
  return null
}

export function rows(db: any): any {
  return R.sorted(
    [
      (function* (): Generator<any> {
        for (const r of R.items(db.execute('SELECT data FROM tickets'))) {
          yield R.json.loads(R.at(r, 0))
        }
      })(),
    ],
    { key: (t: any) => [R.at(t, 'priority'), R.at(t, 'created'), R.at(t, 'item')] },
  )
}

export function register_route(t: any, x: any, data: any): any {
  let chat: any, k: any, parent: any, ref: any
  chat = R.str(R.UUID(val(x, 'coordinatorChat')))
  need(
    !R.any(
      (function* (): Generator<any> {
        for (const o of R.items(data)) {
          yield R.first(
            () => R.equal(R.get(o, 'coordinatorChat'), chat),
            () => R.has(R.get(o, 'usedChats', []), chat),
          )
        }
      })(),
    ),
    '协调聊天已用于其他需求或专业派工',
  )
  t['coordinatorChat'] = chat
  if (R.has(x, 'parentChat') || R.has(x, 'requestRef')) {
    parent = R.str(R.UUID(val(x, 'parentChat')))
    ref = val(x, 'requestRef')
    need(
      !R.equal(parent, chat) &&
        !R.any(
          (function* (): Generator<any> {
            for (const o of R.items(data)) {
              yield R.has(R.get(o, 'usedChats', []), parent)
            }
          })(),
        ),
      '无效入口聊天',
    )
    need(
      !R.any(
        (function* (): Generator<any> {
          for (const o of R.items(data)) {
            yield R.equal(R.get(o, 'requestRef'), ref)
          }
        })(),
      ),
      '原消息已有归属，不可重复受理',
    )
    R.update(t, { parentChat: parent, requestRef: ref })
  }
  if (R.has(x, 'intakeId')) {
    k = val(x, 'intakeId')
    need(
      !R.any(
        (function* (): Generator<any> {
          for (const o of R.items(data)) {
            yield R.equal(R.get(o, 'intakeId'), k)
          }
        })(),
      ),
      '受理号已经关联其他事项',
    )
    t['intakeId'] = k
  }
  return null
}

export function mutate(db: any, x: any, actor: any = null, observed_ref: any = null): any {
  let actual: any,
    before: any,
    changes_queue: any,
    current: any,
    data: any,
    item: any,
    j: any,
    job: any,
    observed: any,
    old: any,
    op: any,
    p: any,
    previous: any,
    ready: any,
    rec: any,
    record: any,
    ref: any,
    resubmit: any,
    result: any,
    saved: any,
    signal: any,
    t: any,
    token: any,
    tracked: any,
    ts: any,
    v: any,
    w: any
  need(R.isKind(x, 'dict'), '只接受单个事件对象')
  need(
    R.all(
      (function* (): Generator<any> {
        for (const k of R.items(x)) {
          yield R.chain(
            () => R.isKind(k, 'str'),
            () =>
              !R.has(
                new Set<any>([
                  'username',
                  'password',
                  'passwd',
                  'secret',
                  'authorization',
                  'cookie',
                  'token',
                  'apikey',
                  'credential',
                  'credentials',
                  'storagestate',
                ]),
                R.casefold(k),
              ),
          )
        }
      })(),
    ),
    '事件禁止携带登录资料',
  )
  token = val(x, 'event')
  op = val(x, 'op')
  item = R.get(x, 'item')
  need(R.isKind(item, 'int') && item > 0, 'item 必须是本机正整数事项编号')
  old = db.execute('SELECT data FROM events WHERE token=?', [token]).fetchone()
  if (R.nonempty(old)) {
    previous = R.json.loads(R.at(old, 0))
    if (op === 'escalation' && R.equal(R.get(previous, 'op'), op)) {
      previous['rev'] = R.get(x, 'rev')
    }
    need(R.equal(previous, x), '事件号已被另一条操作使用')
    return { duplicate: true, item: item }
  }
  data = rows(db)
  t = R.next(
    (function* (): Generator<any> {
      for (const r of R.items(data)) {
        if (!R.equal(R.at(r, 'item'), item)) continue
        yield r
      }
    })(),
    null,
  )
  ts = now()
  changes_queue = !R.has(new Set<any>(['checkpoint', 'sync', 'attach', 'note', 'observe']), op)
  before = R.nonempty(changes_queue) ? available(db, data) : []
  if (op === 'new') {
    need(!R.nonempty(t), '已登记，禁止重复建单')
    t = fresh(x, ts)
    policy.begin(t, x)
    if (
      R.nonempty(
        R.intersect(R.set(x), new Set<any>(['coordinatorChat', 'requestRef', 'parentChat', 'intakeId'])),
      )
    ) {
      register_route(t, x, data)
    }
    projects.assign(db, t, x, data)
    if (R.nonempty(maintenance.active(t))) {
      need(
        R.nonempty(R.get(t, 'projectId')) && R.nonempty(R.get(t, 'coordinatorChat')),
        '维护需绑定项目和负责人',
      )
    }
    evolution.link(db, t, x)
    if (R.nonempty(R.get(t, 'projectId')) || R.has(x, 'size')) {
      t['review'] = approval.policy(x)
    }
    if (R.nonempty(R.get(x, 'smallBatch'))) {
      need(
        R.at(x, 'smallBatch') === true &&
          R.nonempty(R.get(t, 'projectId')) &&
          R.nonempty(R.get(t, 'coordinatorChat')) &&
          R.at(t, 'mode') === 'delivery',
        '小项需绑定项目、负责人及交付范围',
      )
      t['smallBatch'] = true
    }
  } else {
    need(
      R.nonempty(t) &&
        R.equal(R.at(t, 'rev'), R.get(x, 'rev')) &&
        R.equal(R.at(t, 'version'), R.get(x, 'version')),
      '事项不存在或已变更，先重读 show，再判断回执归属',
    )
  }
  if (R.has(ops_guard.OPS, op)) {
    need(
      R.nonempty(R.get(t, 'coordinatorChat')) && R.equal(actor, R.at(t, 'coordinatorChat')),
      '只有本单负责人能处理更新',
    )
  }
  if (R.has(x, 'deliverySummary')) {
    evolution.extra(x)
  }
  if (
    op === 'reserve' &&
    R.get(t, 'stage') === 'test' &&
    R.equal(R.get(x, 'role'), QA) &&
    R.nonempty(casebook.required(t))
  ) {
    case_changes.requireCoverage(t)
  }
  if (op === 'reserve') {
    need(!R.has(x, 'receipt'), '测试结果由原岗在实测后登记')
    need(!R.has(new Set<any>(['独立评审员', '技术裁决专家']), R.get(x, 'role')), '评审和裁决由本单负责人完成')
  }
  if (op === 'commit') {
    j = R.get(R.at(t, 'jobs'), R.get(x, 'job'))
    need(
      R.nonempty(j) &&
        R.has(ENGINEERS, R.at(j, 'role')) &&
        R.nonempty(R.get(j, 'ref')) &&
        R.equal(R.at(j, 'ref'), R.get(x, 'ref')) &&
        R.nonempty(actor) &&
        R.equal(actor, R.get(j, 'chat')) &&
        !R.equal(actor, R.get(t, 'coordinatorChat')) &&
        !R.nonempty(R.get(j, 'parentRef')) &&
        R.equal(R.get(R.get(t, 'chats', {}), R.at(j, 'role')), actor),
      '仅限在途原开发岗按本次 ref 分批提交',
    )
  } else if (R.has(['test-plan', 'test-results'], op)) {
    need(
      R.nonempty(R.get(t, 'coordinatorChat')) && !R.equal(actor, R.at(t, 'coordinatorChat')),
      '请由原测试岗提交用例',
    )
  } else if (
    R.nonempty(R.get(t, 'coordinatorChat')) &&
    op !== 'checkpoint' &&
    !(op === 'observe' && R.nonempty(observed_ref) && R.equal(observed_ref, R.get(x, 'ref')))
  ) {
    need(R.equal(actor, R.at(t, 'coordinatorChat')), '非本事项负责人聊天，禁止跨单写入')
  }
  maintenance.guard(t, x)
  approval.guard(t, x)
  ops_guard.guard(t, x)
  if (op === 'answer') {
    need(
      !R.has(
        new Set<any>([
          R.get(t, 'requestRef'),
          ...(function* (): Generator<any> {
            for (const j of R.items(R.values(R.at(t, 'jobs')))) {
              yield R.get(j, 'ref')
            }
          })(),
        ]),
        R.get(x, 'replyRef'),
      ),
      '派工或受理消息不能用作审批回复',
    )
    need(
      !R.nonempty(
        db
          .execute(
            "SELECT 1 FROM config WHERE name LIKE 'follow:%' AND json_extract(data,'$.sentRef')=? LIMIT 1",
            [R.get(x, 'replyRef')],
          )
          .fetchone(),
      ),
      '续办派工仅说明任务范围，不能代替本人审批',
    )
    need(
      !R.nonempty(
        db
          .execute(
            "SELECT 1 FROM events WHERE json_extract(data,'$.op')='answer' AND json_extract(data,'$.replyRef')=? LIMIT 1",
            [val(x, 'replyRef', 240)],
          )
          .fetchone(),
      ),
      '同一审批答复不能跨单复用',
    )
    rec = schedule.native(db, item)
    need(
      !R.nonempty(rec) ||
        (!R.has(CLOSED, R.get(rec, 'status')) &&
          R.equal(R.get(rec, 'title'), R.at(t, 'title')) &&
          R.equal(R.get(rec, 'chat'), R.get(t, 'coordinatorChat'))),
      '原生卡已关闭或归属变化',
    )
  }
  if (R.nonempty(R.get(t, 'workspaceWait'))) {
    need(
      !R.has(['build', 'reserve', 'candidate', 'commit', 'integrate', 'adopt'], op),
      '主工作区排队中，收到就绪回执后先重试 workspace',
    )
  }
  if (
    R.has(
      new Set<any>([
        'graph',
        'ops-review',
        'ops-take',
        'review',
        'change',
        'repair-review',
        'append',
        'reserve',
        'candidate',
        'build',
        'workspace',
        'commit',
        'integrate',
        'observe',
        'adopt',
        'reconcile-branch',
        'ruling',
        'independent',
      ]),
      op,
    ) ||
    (op === 'verdict' && R.get(x, 'result') === 'PASS')
  ) {
    rec = schedule.native(db, item)
    resubmit = R.chain(
      () => op === 'repair-review',
      () => R.get(rec, 'status') === 'needs-you',
      () => R.equal(R.get(rec, 'chat'), R.get(t, 'coordinatorChat')),
      () => R.equal(R.get(rec, 'title'), R.at(t, 'title')),
    )
    need(
      R.nonempty(resubmit) || R.nonempty(schedule.allowed(db, t)),
      '原生卡已暂停、变更、取消或改派，核实后再操作',
    )
  }
  if (R.get(R.get(t, 'verification', {}), 'kind') === 'design') {
    need(
      !R.has(['commit', 'integrate', 'adopt', 'observe', 'workspace', 'reconcile-branch'], op),
      '设计复核不运行、提交或切换工作区',
    )
    if (op === 'verdict' && R.get(x, 'result') === 'FAIL') {
      need(
        R.get(x, 'reviewed') === true && R.get(x, 'independent') === false && R.nonempty(val(x, 'cause')),
        '请负责人写明本次设计差异',
      )
    }
  }
  if (R.has(new Set<any>(['candidate', 'integrate', 'commit', 'build']), op)) {
    need(!R.nonempty(schedule.prerequisites(t, data)), '前置事项未完成或版本变化')
  }
  if (
    R.nonempty(R.get(t, 'projectId')) &&
    R.has(['reserve', 'candidate', 'build', 'commit', 'integrate'], op)
  ) {
    p = projects.bound(db, t)
    if (op !== 'build' || R.nonempty(R.get(t, 'smallBatch'))) {
      need(R.nonempty(R.get(t, 'workspace')), '请先执行 workspace 绑定本单工作区')
    }
    v = projects.guides(R.at(p, 'root'))
    need(
      R.equal(v, R.at(t, 'skillVersion')),
      '团队或项目指南已变化，无在途且核实后用 act guides，传 reviewed=true 和 note',
    )
  }
  if (op === 'cleanup') {
    record = schedule.native(db, item)
    if (R.nonempty(record)) {
      need(
        R.equal(R.get(record, 'chat'), R.get(t, 'coordinatorChat')) &&
          R.equal(R.get(record, 'title'), R.at(t, 'title')) &&
          R.has([R.at(t, 'stage'), 'in-progress', 'waiting', 'planned'], R.get(record, 'status')),
        '原生卡归属、标题或状态变化，保留待核实',
      )
    }
  }
  if (op === 'sync') {
    actual = db.execute('SELECT data,version FROM native WHERE id=?', [item]).fetchone()
    need(
      R.nonempty(actual) && R.equal(R.at(actual, 1), R.get(x, 'nativeVersion')),
      '请刷新原生事项并提交核实过的 nativeVersion',
    )
    record = R.json.loads(R.at(actual, 0))
    need(
      !R.nonempty(R.get(t, 'coordinatorChat')) || R.equal(R.at(t, 'coordinatorChat'), R.get(record, 'chat')),
      '原生卡所属会话不符',
    )
    t['nativeVersion'] = R.at(actual, 1)
    if (R.at(record, 'status') === 'in-progress') {
      t['startedNative'] = true
      R.pop(t, 'waitingGrant', null)
    }
    if (R.at(record, 'status') === 'planned') {
      R.pop(t, 'startedNative', null)
    }
    need(
      R.equal(R.at(record, 'status'), R.at(card(t), 'status')) &&
        R.equal(R.at(record, 'title'), R.at(t, 'title')),
      '本地与原生事项状态或标题不一致',
    )
  }
  if (op === 'attach') {
    ref = val(x, 'ref')
    need(
      !R.nonempty(
        db
          .execute(
            "SELECT 1 FROM events WHERE json_extract(data,'$.op')='attach' AND json_extract(data,'$.ref')=? LIMIT 1",
            [ref],
          )
          .fetchone(),
      ),
      '此消息已登记，核实历史回执，不得再次认领',
    )
  }
  signal = null
  tracked = R.has(['checked', 'release'], op)
    ? R.get(op === 'checked' ? R.get(t, 'checkStop', {}) : R.at(t, 'jobs'), R.get(x, 'job'))
    : null
  observed = null
  if (
    R.has(['release', 'checkpoint'], op) &&
    R.equal(projects.home(db).resolve(), R.joinPath(R.Path.home(), '.orca-rd').resolve())
  ) {
    observed = R.get(R.get(t, 'jobs', {}), R.get(x, 'job'))
    if (
      R.nonempty(observed) &&
      R.nonempty(R.get(observed, 'ref')) &&
      R.equal(R.at(observed, 'ref'), R.get(x, 'ref'))
    ) {
      signal = efficiency.observe(observed)
      if (op === 'checkpoint' && !R.nonempty(signal)) {
        signal = efficiency.progress_hint(observed)
      }
    }
  }
  if (op === 'test-results') {
    need(R.nonempty(schedule.allowed(db, t)), '原卡已暂停，先核实')
    casebook.submit_results(t, x, actor)
  } else if (op === 'test-plan') {
    casebook.submit(db, t, x, actor)
  } else if (op === 'reconcile-report') {
    casebook.reconcile(db, t, x, ts)
  } else if (op === 'reconcile-history') {
    maintenance.reconcile(db, t, x, data, ts)
  } else if (op === 'checkpoint') {
    recovery.progress(t, x, ts)
  } else if (op === 'guides') {
    need(
      !R.nonempty(R.at(t, 'jobs')) && R.nonempty(R.get(t, 'projectId')) && R.get(x, 'reviewed') === true,
      '先核实本次技能和项目约束变化',
    )
    t['skillVersion'] = projects.guides(R.at(projects.bound(db, t), 'root'))
    t['next'] = val(x, 'note')
  } else if (
    R.has(['workspace', 'commit', 'integrate', 'observe', 'cleanup', 'adopt', 'reconcile-branch'], op)
  ) {
    need(R.nonempty(R.get(t, 'projectId')) && R.nonempty(R.get(t, 'run')), '缺少项目绑定或 Run')
    delivery.handle(db, t, x, data)
    if (op === 'reconcile-branch') {
      R.pop(t, 'assessment', null)
      R.setdefault(t, 'jointReasons', []).push('分支冲突解决后回归')
    }
  } else {
    if (R.nonempty(R.get(t, 'projectId')) && op === 'verdict' && R.get(x, 'result') === 'PASS') {
      need(R.equal(R.get(R.get(t, 'build', {}), 'head'), R.at(R.at(t, 'workspace'), 'head')), '候选版本变化')
      delivery.check_design(t, delivery.verify(db, t, true))
      if (R.at(R.at(t, 'build'), 'validation') === 'runtime') {
        need(
          R.equal(R.get(R.get(t, 'runtimeProof', {}), 'ref'), R.get(t, 'testRef')) &&
            R.nonempty(R.get(t, 'testRef')),
          '缺少当前实际版本验收证据',
        )
      }
    }
    if (
      R.has(['resume', 'reopen'], op) &&
      R.has(
        ['canceled', 'done', 'needs-you', 'paused', 'planned'],
        R.get(schedule.native(db, item), 'status'),
      )
    ) {
      need(R.nonempty(false), '请按用户决定先核对并恢复原生卡状态')
    }
    if (op === 'reopen' && R.nonempty(R.get(t, 'projectId'))) {
      w = R.first(
        () => R.get(t, 'temporary'),
        () => R.get(t, 'workspace', {}),
      )
      need(R.get(w, 'kind') !== 'temporary' || R.nonempty(R.get(w, 'removed')), '先核实上轮待回收的工作树')
    }
    if (op === 'revise' && R.nonempty(R.get(t, 'projectId'))) {
      R.setdefault(t, 'changes', []).push({
        version: R.at(t, 'version'),
        prior: R.at(t, 'criteria'),
        impact: val(x, 'impact', 500),
        candidate: R.at(t, 'candidate'),
        testRef: R.get(t, 'testRef'),
      })
    }
    apply(t, x, data, db)
    if (op === 'release' && R.nonempty(R.get(x, 'completed')) && R.nonempty(maintenance.active(t))) {
      maintenance.complete(db, t, x, ts)
    }
    if (op === 'revise') {
      policy.reset(t, x)
    }
    if (R.nonempty(R.get(t, 'projectId'))) {
      if (op === 'candidate') {
        delivery.candidate(db, t, x)
        R.pop(t, 'casePlan', null)
        if (
          !R.nonempty(R.get(t, 'verification')) &&
          R.at(R.at(t, 'build'), 'validation') === 'runtime' &&
          (R.nonempty(R.get(t, 'cases')) || R.nonempty(R.get(t, 'intakeId')))
        ) {
          need(
            R.nonempty(R.get(t, 'cases')) &&
              R.equal(
                new Set<any>(
                  (function* (): Generator<any> {
                    for (const c of R.items(R.values(R.at(t, 'cases')))) {
                      yield R.at(c, 'ac')
                    }
                  })(),
                ),
                R.set(R.at(t, 'criteria')),
              ),
            '独立运行验收须逐项提供 cases',
          )
          R.at(t, 'build')['caseDesign'] = true
        }
      }
      if (
        op === 'verdict' &&
        R.get(x, 'result') === 'PASS' &&
        R.at(R.at(t, 'workspace'), 'kind') === 'temporary' &&
        !R.equal(R.at(R.at(t, 'workspace'), 'head'), R.at(R.at(t, 'workspace'), 'base'))
      ) {
        R.update(t, { stage: 'integrate', next: '进入个人分支集成队列，集成后独立回归' })
      }
      if (R.has(['verdict', 'cancel'], op) && R.has(CLOSED, R.at(t, 'stage'))) {
        evolution.record(db, t, x, ts)
      }
      if (op === 'verdict' && R.get(x, 'result') === 'PASS') {
        advance_batch(t)
      }
      if (op === 'reopen' && R.nonempty(R.get(t, 'projectId')) && R.has(x, 'environment')) {
        p = projects.registry(db, R.at(t, 'projectId'))
        R.update(p, {
          environment: R.at(x, 'environment'),
          runtime: environments.select(db, R.at(t, 'projectId'), R.at(x, 'environment')),
        })
        R.update(t, { environment: R.at(x, 'environment'), policyHash: projects.fingerprint(p) })
      }
      if (op === 'reopen' && R.nonempty(R.get(t, 'workspace'))) {
        R.pop(t, 'workspace', null)
        R.pop(t, 'temporary', null)
        R.pop(t, 'integrationOwner', null)
      }
    }
  }
  task_graph.record(t, x, tracked)
  need(R.has(['P0', 'P1', 'P2', 'P3'], R.at(t, 'priority')), '优先级要求 P0 至 P3')
  if (op === 'candidate' && !R.nonempty(R.get(t, 'verification'))) {
    R.pop(t, 'caseReport', null)
  }
  if (!R.has(new Set<any>(['sync', 'checkpoint', 'observe']), op)) {
    t['rev'] = R.at(t, 'rev') + 1
    t['updated'] = ts
  }
  db.execute('INSERT OR REPLACE INTO tickets VALUES(?,?)', [item, dump(t)])
  db.execute('INSERT INTO events VALUES(?,?,?,?)', [token, item, ts, dump(x)])
  result = {
    item: item,
    version: R.at(t, 'version'),
    rev: R.at(t, 'rev'),
    board: card(t),
    pending: !R.equal(R.at(t, 'rev'), R.at(t, 'synced')),
  }
  if (op === 'release' && R.nonempty(R.get(x, 'services'))) {
    result['services'] = work_receipt.services(t)
  }
  if (op === 'reserve') {
    job = R.get(R.at(t, 'jobs'), R.strip(R.at(x, 'job')))
    if (!R.nonempty(job)) {
      result['queued'] = true
    } else {
      result['brief'] = policy.brief(t, job)
      if (!R.equal(R.at(job, 'role'), QA)) {
        saved = evolution.carry(db, t)
        if (R.nonempty(saved)) {
          R.at(result, 'brief')['priorDelivery'] = saved
        }
      }
      if (R.nonempty(R.get(job, 'account'))) {
        result['account'] = R.at(job, 'account')
      }
      if (R.has(job, 'target')) {
        result['route'] = {
          kind: 'bot',
          to: 'bot:' + R.at(job, 'role'),
          chat: R.at(job, 'target'),
          type: 'question',
        }
      } else if (R.nonempty(R.get(job, 'parentRef'))) {
        result['route'] = { kind: 'worker', parentRef: R.at(job, 'parentRef') }
      }
    }
  }
  if (R.nonempty(signal) && op !== 'release') {
    result['executionSignal'] = signal
  }
  if (
    op === 'release' &&
    R.nonempty(observed) &&
    R.get(R.get(observed, 'shellHealth', {}), 'level') === 'lead'
  ) {
    result['reviewSignal'] = {
      ...R.at(observed, 'shellHealth'),
      role: R.at(observed, 'role'),
      advice: efficiency.advice(R.at(observed, 'shellHealth')),
    }
  }
  if (op === 'release' && R.nonempty(observed) && R.nonempty(R.get(observed, 'costHint'))) {
    R.setdefault(result, 'reviewSignal', R.at(observed, 'costHint'))
  }
  if (
    op === 'answer' &&
    R.nonempty(R.get(t, 'projectId')) &&
    !R.has(CLOSED, R.at(t, 'stage')) &&
    !R.nonempty(R.get(t, 'approval'))
  ) {
    current = projects.guides(R.at(projects.registry(db, R.at(t, 'projectId')), 'root'))
    if (!R.equal(current, R.get(t, 'skillVersion'))) {
      result['guideNotice'] = '指南已变化。先核对本次变更，再按 guides 记录，不重复发起已完成的审批。'
    }
  }
  if (R.has(['new', 'plan', 'bind', 'build'], op)) {
    result['strategy'] = R.get(t, 'strategy', {})
  }
  if (R.has(['plan', 'build'], op) && R.has(t, 'comparison')) {
    result['comparison'] = R.at(t, 'comparison')
  }
  if (
    R.has(['plan', 'build', 'candidate', 'append', 'integrate', 'verdict', 'change', 'answer'], op) &&
    R.nonempty(policy.joint(t))
  ) {
    result['joint'] = policy.joint(t)
  }
  if (R.nonempty(changes_queue)) {
    ready = available(db, rows(db))
    result['ready'] = R.list(
      R.unique(
        (function* (): Generator<any> {
          for (const a of R.items(ready)) {
            yield R.at(a, 'item')
          }
        })(),
      ),
    )
    result['wake'] = schedule.notifications(db, before, ready, item)
  }
  if (R.nonempty(R.get(t, 'workspace'))) {
    result['workspace'] = R.at(t, 'workspace')
  }
  if (R.get(t, 'stage') === 'integrate') {
    result['nextAction'] = 'integrate'
  }
  if (op === 'workspace' && R.nonempty(R.get(t, 'workspaceWait'))) {
    R.update(result, { queued: true, workspaceWait: R.at(t, 'workspaceWait') })
  }
  if (op === 'append') {
    result['placement'] = R.nonempty(R.get(t, 'nextBatch')) ? 'next' : 'current'
  }
  if (R.nonempty(R.get(t, 'smallBatch')) && R.has(['new', 'append', 'verdict', 'revise'], op)) {
    result['batch'] = {
      criteria: R.at(t, 'criteria'),
      nextBatch: R.get(t, 'nextBatch', []),
      passed: R.len(R.get(t, 'batches', [])),
    }
    if (op === 'verdict' && R.at(t, 'stage') === 'plan') {
      result['nextAction'] = 'plan'
    }
  }
  if (R.nonempty(R.get(t, 'projectId')) && op === 'reserve' && !R.nonempty(R.get(result, 'queued'))) {
    result['dataScope'] = R.at(t, 'dataScope')
    if (R.nonempty(R.get(job, 'testData'))) {
      result['testData'] = R.at(job, 'testData')
    }
    result['environment'] = R.at(t, 'environment')
  }
  if (op === 'ops-take') {
    result['permit'] = {
      request: R.at(R.at(t, 'opsRunning'), 'request'),
      target: R.at(R.at(t, 'opsRunning'), 'target'),
      singleUse: true,
    }
  }
  if (
    R.nonempty(R.get(t, 'approval')) &&
    R.has(['review', 'change', 'repair-review', 'ops-review', 'answer'], op)
  ) {
    result['approval'] = { ...R.at(t, 'approval') }
    if (op === 'answer') {
      R.at(result, 'approval')['summary'] = '已暂缓，原请求保留。' + R.at(R.at(result, 'approval'), 'summary')
    }
  }
  if (op === 'change' && R.nonempty(R.get(t, 'changeDraft'))) {
    result['deferred'] = true
  }
  if (R.has(['change', 'answer'], op) && !R.equal(R.at(t, 'version'), R.get(x, 'version'))) {
    result['scopeUpdate'] = {
      criteria: R.at(t, 'criteria'),
      affected: R.at(R.at(t, 'changes').at(-1), 'affected'),
      impact: R.at(R.at(t, 'changes').at(-1), 'impact'),
    }
  }
  if (R.nonempty(R.get(t, 'dependsOn'))) {
    result['waitingFor'] = schedule.prerequisites(t, data)
  }
  R.update(result, next_step(t))
  if (op !== 'checkpoint') {
    R.update(result, task_graph.preview(t))
  }
  return result
}

export function native_view(db: any, data: any): any {
  let display: any, mirrored: any, r: any, record: any, stage: any, status: any, t: any
  mirrored = R.record(
    (function* (): Generator<any> {
      for (const [n, v] of R.items(db.execute('SELECT id,data FROM native'))) {
        yield [n, R.json.loads(v)]
      }
    })(),
  )
  for (t of R.items(data)) {
    record = R.pop(mirrored, R.at(t, 'item'), null)
    if (
      R.nonempty(record) &&
      (!R.equal(R.at(record, 'status'), R.at(card(t), 'status')) ||
        !R.equal(R.at(record, 'title'), R.at(t, 'title')))
    ) {
      t['synced'] = 0
    }
  }
  display = []
  for (r of R.items(R.values(mirrored))) {
    status = R.at(r, 'status')
    stage = R.get(
      {
        planned: 'queued',
        'in-progress': 'build',
        'needs-you': 'decision',
        waiting: 'blocked',
        done: 'done',
        canceled: 'canceled',
      },
      status,
      'decision',
    )
    display.push({
      item: R.at(r, 'item'),
      title: R.at(r, 'title'),
      project: '原生事项',
      stage: stage,
      priority: '',
      status: status,
      summary: '仅原生记录 · ' + status,
      next: '未关联研发验收记录',
      candidate: '',
      resources: [],
      updated: R.at(r, 'updated'),
      pending: false,
    })
  }
  return display
}

export function import_native(db: any, x: any): any {
  let n: any, old: any, owner: any, r: any, value: any
  need(R.isKind(x, 'dict') && R.isKind(R.get(x, 'items'), 'list'), '请传原生事项列表')
  owner = val(x, 'botId')
  old = db.execute("SELECT data FROM config WHERE name='bot'").fetchone()
  need(!R.nonempty(old) || R.equal(R.at(old, 0), owner), '负责人不匹配，请核实本机团队')
  db.execute("INSERT OR IGNORE INTO config VALUES('bot',?)", [owner])
  for (r of R.items(R.at(x, 'items'))) {
    n = R.at(r, 'number')
    need(R.isKind(n, 'int') && n > 0 && R.equal(R.at(R.at(r, 'owner'), 'botId'), owner), '事项归属不匹配')
    value = {
      item: n,
      title: val(r, 'title', 500),
      status: R.replace(val(r, 'status'), '_', '-'),
      chat: R.get(
        R.first(
          () => R.get(r, 'chat'),
          () => ({}),
        ),
        'id',
      ),
      updated: R.dt.datetime
        .fromtimestamp(Number(R.at(r, 'updatedAt')) / 1000, R.dt.timezone.utc)
        .isoformat(),
    }
    db.execute(
      'INSERT INTO native VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version',
      [n, dump(value), R.int(R.at(r, 'version'))],
    )
  }
  return { read: R.len(R.at(x, 'items')) }
}

export function render(data: any, path: any, other: any = []): any {
  let content: any, f: any, payload: any, _public: any, template: any
  template = R.joinPath(R.joinPath(ROOT, 'assets'), 'board.html').read_text({ encoding: 'utf-8' })
  _public = Array.from(
    (function* (): Generator<any> {
      for (const t of R.items(data)) {
        yield {
          ...card(t),
          stage: R.at(t, 'stage'),
          priority: R.at(t, 'priority'),
          project: R.at(t, 'project'),
          updated: R.at(t, 'updated'),
          candidate: R.at(t, 'candidate'),
          resources: Array.from(
            (function* (): Generator<any> {
              for (const j of R.items(R.values(R.at(t, 'jobs')))) {
                for (const a of R.items(R.at(j, 'resources'))) {
                  yield a
                }
              }
            })(),
          ),
          pending: !R.equal(R.at(t, 'rev'), R.at(t, 'synced')),
        }
      }
    })(),
  )
  payload = R.replace(
    R.replace(R.replace(dump(R.plus(_public, R.list(other))), '<', '\\u003c'), '>', '\\u003e'),
    '&',
    '\\u0026',
  )
  content = R.replace(template, '__SNAPSHOT__', payload)
  path.parent.mkdir({ parents: true, exist_ok: true })
  {
    const _scope = R.scope(
      R.tempfile.NamedTemporaryFile('w', { dir: path.parent, encoding: 'utf-8', delete: false }),
    )
    f = _scope.value
    let _success = true
    try {
      f.write(content)
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  try {
    R.os.replace(f.name, path)
  } finally {
    R.Path(f.name).unlink({ missing_ok: true })
  }
  return null
}

// Run only after the owning chat has reconciled a closed native card.
export function close_tree(db: any, t: any): any {
  let evt: any, n: any, native: any

  n = R.at(t, 'item')
  native = schedule.native(db, n)
  need(
    R.nonempty(delivery.pending_tree(t)) &&
      R.equal(R.get(t, 'synced'), R.at(t, 'rev')) &&
      R.equal(R.get(native, 'status'), R.at(t, 'stage')) &&
      R.equal(R.get(native, 'chat'), R.get(t, 'coordinatorChat')) &&
      R.equal(R.get(native, 'title'), R.at(t, 'title')) &&
      R.equal(R.get(t, 'nativeVersion'), R.get(native, 'nativeVersion')),
    '需核对原生结单记录，暂不回收',
  )
  delivery.handle(db, t, { op: 'cleanup', confirmed: true }, rows(db))
  evt = {
    op: 'auto-cleanup',
    item: n,
    version: R.at(t, 'version'),
    rev: R.at(t, 'rev'),
    event: R.uuid4().hex,
  }
  db.execute('UPDATE tickets SET data=? WHERE id=?', [dump(t), n])
  db.execute('INSERT INTO events VALUES(?,?,?,?)', [R.at(evt, 'event'), n, now(), dump(evt)])
  return true
}

export function dispatch_context(db: any, ref: any): any {
  let baseline: any, hits: any, j: any, out: any, runtime: any, t: any, upstream: any
  hits = Array.from(
    (function* (): Generator<any> {
      for (const [t, j] of R.items(
        db.execute(
          "SELECT t.data,j.value FROM tickets AS t, json_each(t.data,'$.jobs') AS j\n           WHERE json_extract(j.value,'$.ref')=? LIMIT 2",
          [ref],
        ),
      )) {
        yield [R.json.loads(t), R.json.loads(j)]
      }
    })(),
  )
  need(
    R.len(hits) === 1,
    '未找到唯一有效派工。若刚收件，负责人可能尚未 attach。先读已授权材料，再按原消息 ID 核实一次。仍无效回报负责人，不猜引用或重发。',
  )
  ;[t, j] = R.at(hits, 0)
  need(
    R.nonempty(schedule.allowed(db, t)) && !R.has(R.union(CLOSED, HOLD), R.at(t, 'stage')),
    '任务暂停或已结束',
  )
  if (R.nonempty(R.get(t, 'projectId'))) {
    delivery.verify(db, t)
  }
  out = R.record(
    (function* (): Generator<any> {
      for (const k of [
        'item',
        'version',
        'run',
        'projectId',
        'project',
        'workspace',
        'environment',
        'dataScope',
        'candidate',
        'skillVersion',
        'verification',
        'criteria',
      ]) {
        if (!R.has(t, k)) continue
        yield [k, R.at(t, k)]
      }
    })(),
  )
  if (R.nonempty(R.get(t, 'projectId'))) {
    runtime = R.at(projects.bound(db, t), 'runtime')
    out['runtime'] = R.record(
      (function* (): Generator<any> {
        for (const k of ['entry', 'services', 'nginx', 'localAI', 'fallback', 'mode', 'upstream', 'note']) {
          if (!R.has(runtime, k)) continue
          yield [k, R.at(runtime, k)]
        }
      })(),
    )
    if (R.nonempty(R.get(runtime, 'systems'))) {
      R.at(out, 'runtime')['systems'] = R.list(R.at(runtime, 'systems'))
    }
    upstream = R.get(R.get(projects.config(db, 'environments'), 'upstreams', {}), R.at(t, 'environment'))
    if (R.nonempty(upstream)) {
      R.at(out, 'runtime')['upstream'] = upstream
    }
  }
  R.update(out, { role: R.at(j, 'role'), resources: R.at(j, 'resources') })
  if (R.nonempty(R.get(j, 'testData'))) {
    out['testData'] = R.at(j, 'testData')
  }
  if (R.nonempty(R.get(j, 'chat'))) {
    out['chat'] = R.at(j, 'chat')
  }
  policy.compact(t, j, out)
  if (j.restartFor) out.localRestart = restart.pinned(t, j)
  if (R.at(t, 'stage') === 'test' && R.equal(R.at(j, 'role'), QA) && R.nonempty(casebook.required(t))) {
    if (R.nonempty(R.get(t, 'caseSource'))) {
      out['caseSource'] = R.at(t, 'caseSource')
    }
    if (R.get(t, 'mode') === 'report') {
      out['resultCommand'] =
        'observe after 和退出清理后，按 ref 用 rd.cjs test-results 提交 results、账号状态和可选 fixture。再向负责人回复，勿自行结单。'
    }
    const pending = j.fullRetest ? undefined : retry.followup(t)
    if (pending) out.followup = pending
    if (j.restartCase && pending?.baseline?.pid) {
      const pinned = t.smoke?.observed?.components?.find(
        (c: any) => c.pid === pending.baseline?.pid && c.stamp === t.caseReport?.observed?.stamp,
      )
      if (pinned?.artifact) out.restartArtifact = pinned.artifact
    }
    if (j.accountCount === 2) out.accountCount = 2
    if (j.restartCase) out.restartCase = j.restartCase
    out['casePlan'] = R.first(
      () => R.get(t, 'casePlan'),
      () => ({
        required: true,
        command: 'node $rd test-plan <原消息ID>，先于 observe before。' + casebook.stepHelp,
      }),
    )
  }
  if (
    R.nonempty(R.get(j, 'jointCheck')) ||
    (R.at(t, 'stage') === 'test' &&
      R.get(R.get(t, 'build', {}), 'validation') !== 'source' &&
      R.equal(R.at(j, 'role'), QA))
  ) {
    out['observe'] =
      '实际操作前后各用 rd.cjs observe <原消息ID>，标准输入 JSON {point:before或after,runtime:{pid:实测服务进程号,deployment:实测版本依据}}。运行工作区 runtime 对象还需实际对象 runtimeDigest，与候选核对。'
    if (!R.nonempty(R.get(j, 'jointCheck')) && R.nonempty(R.get(R.get(t, 'build', {}), 'runtimeDigest'))) {
      out['runtimeDigest'] = R.at(R.at(t, 'build'), 'runtimeDigest')
    }
  }
  baseline = evolution.carry(db, t)
  if (R.nonempty(baseline) && !R.equal(R.at(j, 'role'), QA)) {
    out['priorDelivery'] = baseline
  }
  return out
}

export function execute(opt: any): any {
  let active: any,
    actor: any,
    alerts: any,
    before: any,
    board: any,
    counter: any,
    current: any,
    data: any,
    db: any,
    e: any,
    ev: any,
    event: any,
    event_result: any,
    fields: any,
    hits: any,
    home: any,
    j: any,
    job: any,
    k: any,
    latest: any,
    live_card: any,
    match: any,
    matches: any,
    me: any,
    mine: any,
    other: any,
    out: any,
    prior: any,
    query: any,
    raw: any,
    ready: any,
    reclaimed: any,
    recorded: any,
    ref: any,
    req: any,
    roles: any,
    signal: any,
    t: any,
    tab: any,
    ticket: any,
    ts: any,
    w: any
  if (R.has(['strategy', 'compare'], opt.action)) {
    req = R.json.loads(R.lstrip(R.sys.stdin.read(), '﻿'))
    R.print(dump(opt.action === 'strategy' ? policy.preview(req) : policy.compare(req)))
    return null
  }
  home = R.first(
    () => opt.sandbox,
    () => R.joinPath(R.Path.home(), '.orca-rd'),
  )
  home.mkdir({ parents: true, exist_ok: true })
  if (opt.action === 'context') {
    {
      const _scope = R.scope(
        R.contextlib.closing(
          R.sqlite3.connect(R.joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true }),
        ),
      )
      db = _scope.value
      let _success = true
      try {
        db.execute('BEGIN')
        R.print(dump(dispatch_context(db, val({ ref: opt.arg }, 'ref'))))
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
    return null
  }
  if (R.has(['deliveries', 'related', 'environment', 'efficiency'], opt.action)) {
    {
      const _scope = R.scope(
        R.contextlib.closing(
          R.sqlite3.connect(R.joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true }),
        ),
      )
      db = _scope.value
      let _success = true
      try {
        if (opt.action === 'efficiency') {
          need(!R.nonempty(opt.sandbox), '真实用量诊断不读模拟会话')
          t = R.get(projects.tickets(db), R.int(opt.arg))
          need(R.nonempty(t), '找不到该事项')
          out = efficiency.report(db, t)
        } else if (opt.action === 'deliveries') {
          out = evolution.versions(db, R.int(opt.arg))
        } else if (opt.action === 'related') {
          query = R.json.loads(R.lstrip(R.sys.stdin.read(), '﻿'))
          out = evolution.candidates(db, projects.match(db, R.at(query, 'projectId')), query)
        } else {
          out = environments.lookup(db, R.json.loads(R.lstrip(R.sys.stdin.read(), '﻿')))
        }
        R.print(dump(out))
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
    return null
  }
  board = R.joinPath(home, 'rd-board.html')
  if (!R.nonempty(opt.sandbox) && R.nonempty(R.joinPath(home, 'board-path.txt').is_file())) {
    board = R.Path(R.strip(R.joinPath(home, 'board-path.txt').read_text({ encoding: 'utf-8-sig' })))
    need(R.nonempty(board.is_absolute()) && board.name === 'rd-board.html', '看板目标无效')
  }
  {
    const _scope = R.scope(
      R.contextlib.closing(R.sqlite3.connect(R.joinPath(home, 'state.sqlite'), { timeout: 10 })),
    )
    db = _scope.value
    let _success = true
    try {
      db.execute('CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY,data TEXT NOT NULL)')
      db.execute('CREATE TABLE IF NOT EXISTS events (token TEXT PRIMARY KEY,item INTEGER,ts TEXT,data TEXT)')
      db.execute('CREATE TABLE IF NOT EXISTS native (id INTEGER PRIMARY KEY,data TEXT,version INTEGER)')
      db.execute('CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY,data TEXT)')
      actor = null
      tab = null
      live_card = null
      if (R.has(['observe', 'commit', 'test-plan', 'test-results'], opt.action)) {
        ref = val({ ref: opt.arg }, 'ref')
        event = R.json.loads(R.lstrip(R.sys.stdin.read(), '﻿'))
        if (opt.action === 'commit') {
          need(
            !R.nonempty(opt.sandbox) &&
              R.isKind(event, 'dict') &&
              R.equal(R.set(event), new Set<any>(['files', 'message'])),
            '开发岗提交仅传 files 和 message',
          )
        } else if (R.has(['test-plan', 'test-results'], opt.action)) {
          need(!R.nonempty(opt.sandbox) && R.isKind(event, 'dict'), '测试用例须提交 JSON 对象')
          event = { [opt.action === 'test-plan' ? 'plan' : 'receipt']: event }
        } else {
          need(R.equal(R.set(event), new Set<any>(['runtime', 'point'])), '只接受本轮 runtime 和 point')
        }
        hits = Array.from(
          (function* (): Generator<any> {
            for (const t of R.items(rows(db))) {
              for (const [k, j] of R.items(R.entries(R.at(t, 'jobs')))) {
                if (!R.equal(R.at(j, 'ref'), ref)) continue
                yield [t, k]
              }
            }
          })(),
        )
        need(R.len(hits) === 1, '请核实本次派工已绑定且仍在执行')
        ;[ticket, job] = R.at(hits, 0)
        if (!R.nonempty(opt.sandbox)) {
          if (R.has(['commit', 'test-plan', 'test-results'], opt.action)) {
            j = R.at(R.at(ticket, 'jobs'), job)
            roles = opt.action === 'commit' ? ENGINEERS : new Set<any>([QA])
            need(R.has(roles, R.at(j, 'role')) && R.nonempty(R.get(j, 'chat')), '仅对应的在途岗位可提交')
            active = coord.cli(opt.orca, 'bot', 'chats', '--bot', R.at(j, 'role'))
            mine = Array.from(
              (function* (): Generator<any> {
                for (const row of R.items(R.at(active, 'chats'))) {
                  if (
                    !(
                      R.nonempty(R.get(row, 'self')) &&
                      !R.nonempty(R.get(row, 'home')) &&
                      !R.nonempty(R.get(row, 'closed'))
                    )
                  )
                    continue
                  yield row
                }
              })(),
            )
            need(
              R.equal(R.get(active, 'bot'), R.at(j, 'role')) &&
                R.len(mine) === 1 &&
                R.equal(R.at(R.at(mine, 0), 'id'), R.at(j, 'chat')),
              '提交人须为本次派工的原岗位子会话',
            )
            actor = R.at(R.at(mine, 0), 'id')
          }
          live_card = coord.manager_item(opt.orca, ticket)
        }
      }
      reclaimed = []
      if (opt.action === 'apply') {
        raw = R.nonempty(opt.arg) && opt.arg !== '-' ? opt.arg : R.sys.stdin.read()
        ev = R.json.loads(R.lstrip(raw, '﻿'))
        need(
          !R.isKind(ev, 'dict') || !R.has(['commit', 'test-plan', 'test-results'], R.get(ev, 'op')),
          '请由原岗位使用 rd.cjs commit 或 test-plan <ref>',
        )
        if (
          R.isKind(ev, 'dict') &&
          R.get(ev, 'op') !== 'checkpoint' &&
          (R.nonempty(R.get(ev, 'coordinatorChat')) ||
            R.nonempty(
              db
                .execute(
                  "SELECT 1 FROM tickets WHERE id=? AND json_extract(data,'$.coordinatorChat') IS NOT NULL",
                  [R.get(ev, 'item')],
                )
                .fetchone(),
            ))
        ) {
          need(!R.nonempty(opt.sandbox), '路由模拟使用离线测试，不访问 Orca')

          me = R.at(coord.identity(opt.orca), 0)
          actor = R.at(me, 'id')
          if (R.has(['reserve', 'attach'], R.at(ev, 'op'))) {
            need(!R.nonempty(R.get(me, 'home')), '主派工仅由本单协调子会话直达岗位子会话，Home 不派工')
          }
          if (
            R.has(['reserve', 'attach'], R.at(ev, 'op')) &&
            !R.nonempty(db.execute('SELECT 1 FROM events WHERE token=?', [R.get(ev, 'event')]).fetchone())
          ) {
            current = R.at(projects.tickets(db), R.at(ev, 'item'))
            need(R.equal(R.at(current, 'coordinatorChat'), actor), '非本单协调会话')
            tab = coord.preflight(opt.orca, current, ev)
          }
          if (
            R.has(
              [
                'reconcile-report',
                'reconcile-history',
                'new',
                'graph',
                'ops-review',
                'ops-take',
                'ops-result',
                'ops-drop',
                'review',
                'change',
                'repair-review',
                'answer',
                'append',
                'reserve',
                'candidate',
                'workspace',
                'commit',
                'integrate',
                'observe',
                'build',
                'verdict',
                'sync',
                'cleanup',
                'adopt',
                'resume',
                'reopen',
                'reconcile-branch',
                'ruling',
                'independent',
              ],
              R.at(ev, 'op'),
            )
          ) {
            live_card = R.at(coord.cli(opt.orca, 'bot', 'item', 'show', R.at(ev, 'item')), 'item')
            need(
              R.equal(R.at(R.at(live_card, 'chat'), 'id'), actor) &&
                R.equal(R.at(live_card, 'number'), R.at(ev, 'item')),
              '原生卡已切换归属',
            )
            if (R.at(ev, 'op') === 'new' && R.nonempty(R.get(projects.config(db), 'projects'))) {
              need(
                R.nonempty(R.get(ev, 'projectId')) || R.get(ev, 'nonProject') === true,
                '新项目须经 coord.cjs init 受理',
              )
            }
          }
          if (
            R.at(ev, 'op') === 'reserve' &&
            tab === null &&
            R.nonempty(live_card) &&
            R.equal(actor, R.at(R.at(live_card, 'chat'), 'id'))
          ) {
            reclaimed = turn_cleanup.inspect(home, opt.orca, true, undefined, true)
          }
          if (R.at(ev, 'op') === 'workspace' && R.has(['read', 'write'], R.get(ev, 'mode'))) {
            current = R.get(projects.tickets(db), R.at(ev, 'item'), {})
            if (
              R.nonempty(R.get(current, 'projectId')) &&
              R.equal(actor, R.get(current, 'coordinatorChat'))
            ) {
              manual_state.check(
                home,
                undefined,
                undefined,
                R.at(current, 'projectId'),
                undefined,
                R.at(ev, 'item'),
              )
            }
          }
        }
      }
      db.execute('BEGIN IMMEDIATE')
      if (R.nonempty(live_card)) {
        import_native(db, { botId: R.at(R.at(live_card, 'owner'), 'botId'), items: [live_card] })
        db.commit()
        db.execute('BEGIN IMMEDIATE')
      }
      if (opt.action === 'import-native') {
        out = import_native(db, R.json.load(R.sys.stdin))
      } else if (R.has(['accounts', 'account-clear'], opt.action)) {
        if (opt.action === 'account-clear') {
          req = R.json.load(R.sys.stdin)
          need(
            R.isKind(req, 'dict') && R.get(req, 'confirmedOffline') === true,
            '请先核实专用测试账号确已离线',
          )
          before = available(db, rows(db))
          account_pool.clear(db, val(req, 'account'), val(req, 'event'))
        }
        out = account_pool.status(db, rows(db))
        if (opt.action === 'account-clear') {
          ready = available(db, rows(db))
          out['ready'] = R.list(
            R.unique(
              (function* (): Generator<any> {
                for (const a of R.items(ready)) {
                  yield R.at(a, 'item')
                }
              })(),
            ),
          )
          out['wake'] = schedule.notifications(db, before, ready)
        }
      } else if (R.has(['observe', 'commit', 'test-plan', 'test-results'], opt.action)) {
        t = R.at(projects.tickets(db), R.at(ticket, 'item'))
        need(
          R.nonempty(R.get(t, 'coordinatorChat')) && R.equal(R.at(t, 'version'), R.at(ticket, 'version')),
          '重新核实派工',
        )
        e = {
          ...event,
          op: opt.action,
          item: R.at(t, 'item'),
          event: R.uuid4().hex,
          job: job,
          ref: ref,
          version: R.at(t, 'version'),
          rev: R.at(t, 'rev'),
        }
        if (opt.action === 'test-results') {
          out = mutate(db, e, actor)
          out = { item: R.at(t, 'item'), rev: R.at(out, 'rev'), registered: true }
        } else if (opt.action === 'test-plan') {
          out = mutate(db, e, actor)
          recorded = R.at(projects.tickets(db), R.at(t, 'item'))
          out = {
            item: R.at(t, 'item'),
            rev: R.at(out, 'rev'),
            file: R.at(R.at(recorded, 'casePlan'), 'file'),
            cases: R.list(R.at(recorded, 'cases')),
          }
        } else if (opt.action === 'commit') {
          need(
            R.equal(R.at(t, 'coordinatorChat'), R.at(ticket, 'coordinatorChat')),
            '负责人已变更，请重新核实',
          )
          out = mutate(db, e, actor)
          out = {
            item: R.at(t, 'item'),
            job: job,
            head: R.at(R.at(out, 'workspace'), 'head'),
            rev: R.at(out, 'rev'),
          }
        } else {
          out = mutate(db, e, undefined, ref)
          out = {
            item: R.at(t, 'item'),
            job: job,
            point: R.at(e, 'point'),
            rev: R.at(out, 'rev'),
            recorded: true,
          }
        }
      } else if (opt.action === 'stats') {
        out = []
        for (t of R.items(rows(db))) {
          if (R.nonempty(opt.arg) && !R.equal(R.int(opt.arg), R.at(t, 'item'))) {
            continue
          }
          out.push({
            item: R.at(t, 'item'),
            projectId: R.get(t, 'projectId'),
            stage: R.at(t, 'stage'),
            attempts: R.get(t, 'attemptCount', 0),
            rounds: R.at(t, 'rounds'),
            waiting: R.list(waits(t)),
            waitingFor: schedule.prerequisites(t, rows(db)),
            elapsedSeconds: R.int(
              R.total_seconds(
                R.subtract(
                  R.dt.datetime.fromisoformat(R.has(CLOSED, R.at(t, 'stage')) ? R.at(t, 'updated') : now()),
                  R.dt.datetime.fromisoformat(R.at(t, 'created')),
                ),
              ),
            ),
          })
        }
      } else if (opt.action === 'checkpoint') {
        ref = val({ ref: opt.arg }, 'ref')
        matches = Array.from(
          (function* (): Generator<any> {
            for (const t of R.items(rows(db))) {
              for (const [k, j] of R.items(R.entries(R.at(t, 'jobs')))) {
                if (!R.equal(R.at(j, 'ref'), ref)) continue
                yield [t, k]
              }
            }
          })(),
        )
        need(R.len(matches) === 1, '仅允许当前在途派工更新自己的检查点')
        ;[t, k] = R.at(matches, 0)
        fields = R.json.loads(R.lstrip(R.sys.stdin.read(), '﻿'))
        need(
          R.isKind(fields, 'dict') &&
            R.within(
              R.set(fields),
              new Set<any>(['done', 'next', 'sideEffects', 'evidence', 'restartReady']),
            ),
          '检查点字段不符',
        )

        event_result = mutate(db, {
          ...fields,
          op: 'checkpoint',
          item: R.at(t, 'item'),
          job: k,
          ref: ref,
          version: R.at(t, 'version'),
          rev: R.at(t, 'rev'),
          event: R.uuid4().hex,
        })
        out = { saved: true, item: R.at(t, 'item'), job: k }
        if (R.nonempty(R.get(event_result, 'executionSignal'))) {
          out['executionSignal'] = R.at(event_result, 'executionSignal')
        }
      } else if (opt.action === 'patrol') {
        data = rows(db)
        ts = R.dt.datetime.now(R.dt.timezone.utc)
        if (R.nonempty(opt.precheck)) {
          alerts = recovery.due(db, data, ts, true)
          if (R.nonempty(alerts)) {
            db.execute("INSERT OR REPLACE INTO config VALUES('patrol-latest',?)", [
              dump({ at: ts.isoformat(), alerts: alerts }),
            ])
          }
          db.commit()
          if (!R.nonempty(alerts)) {
            R.sys.exit(1)
          }
          out = { count: R.len(alerts) }
        } else {
          latest = db.execute("SELECT data FROM config WHERE name='patrol-latest'").fetchone()
          out = {
            due: recovery.due(db, data, ts),
            lastWake: R.nonempty(latest) ? R.json.loads(R.at(latest, 0)) : null,
          }
        }
      } else if (opt.action === 'apply') {
        current = R.get(projects.tickets(db), R.get(ev, 'item'))
        counter = action_errors.check(db, current, ev, actor)
        try {
          out = mutate(db, ev, actor)
        } catch (_caught: any) {
          if (_caught instanceof R.Exit) throw _caught
          const err = _caught
          db.rollback()
          if (R.nonempty(counter)) {
            db.execute('BEGIN IMMEDIATE')
            signal = action_errors.record(db, counter, current, err)
            db.commit()
            if (R.nonempty(signal)) {
              throw new R.ValueError(R.plus(signal + ' ', R.str(err)))
            }
          }
          throw _caught
        }
        if (R.nonempty(reclaimed)) {
          out['turns'] = reclaimed
        }
      } else if (opt.action === 'routes') {
        out = coord.routes(db)
      } else if (opt.action === 'history') {
        out = Array.from(
          (function* (): Generator<any> {
            for (const [a, b] of R.items(
              db.execute('SELECT ts,data FROM events WHERE item=? ORDER BY rowid', [R.int(opt.arg)]),
            )) {
              yield { time: a, event: R.json.loads(b) }
            }
          })(),
        )
      } else if (R.has(['show', 'handover'], opt.action)) {
        match = db.execute('SELECT data FROM tickets WHERE id=?', [R.int(opt.arg)]).fetchone()
        need(R.nonempty(match), '事项未登记')
        out = R.json.loads(R.at(match, 0))
        prior = evolution.carry(db, out)
        if (opt.action === 'handover') {
          out = recovery.handover(out)
        }
        if (R.nonempty(prior)) {
          out['priorDelivery'] = prior
        }
        R.update(out, next_step(out))
        if (R.nonempty(R.get(out, 'graph'))) {
          out['graphStatus'] = R.get(task_graph.preview(out), 'graph')
        }
        if (R.nonempty(policy.joint(out))) {
          out['joint'] = policy.joint(out)
        }
      } else if (opt.action === 'pending') {
        data = rows(db)
        other = native_view(db, data)
        out = {
          pending: Array.from(
            (function* (): Generator<any> {
              for (const t of R.items(data)) {
                if (!!R.equal(R.at(t, 'synced'), R.at(t, 'rev'))) continue
                yield card(t)
              }
            })(),
          ),
          nativeOnly: Array.from(
            (function* (): Generator<any> {
              for (const r of R.items(other)) {
                yield R.at(r, 'item')
              }
            })(),
          ),
        }
      } else if (opt.action === 'list') {
        out = rows(db)
      } else {
        out = { board: R.str(board), count: R.len(rows(db)) }
      }
      db.commit()
      if (opt.action === 'apply' && !R.nonempty(R.get(out, 'duplicate')) && !R.nonempty(opt.sandbox)) {
        if (R.at(ev, 'op') === 'sync' && R.get(out, 'nextAction') === 'cleanup' && R.nonempty(live_card)) {
          try {
            db.execute('BEGIN IMMEDIATE')
            current = R.at(projects.tickets(db), R.at(ev, 'item'))
            need(
              R.equal(R.at(current, 'coordinatorChat'), actor) &&
                R.equal(R.at(current, 'rev'), R.at(out, 'rev')),
              '待回收任务已变更',
            )
            close_tree(db, current)
            db.commit()
            R.pop(out, 'nextAction')
            R.update(out, { cleaned: true, workspace: R.at(current, 'workspace') })
          } catch (_caught: any) {
            if (_caught instanceof R.Exit) throw _caught
            const err = _caught
            db.rollback()
            out['cleanupNotice'] = '已结单，回收需核实。' + R.str(err).slice(0, 200)
          }
        }
        if (
          R.nonempty(live_card) &&
          (R.nonempty(R.get(out, 'approval')) ||
            R.at(ev, 'op') === 'answer' ||
            R.nonempty(R.get(out, 'scopeUpdate')))
        ) {
          try {
            if (R.nonempty(R.get(out, 'approval'))) {
              approval.ask(
                coord.cli,
                opt.orca,
                R.at(ev, 'item'),
                R.at(out, 'approval'),
                R.at(live_card, 'version'),
              )
              out['cardUpdate'] = '已提交原生待确认'
            } else if (
              R.get(ev, 'choice') !== 'hold' &&
              R.has(['in-progress', 'planned', 'canceled'], R.at(R.at(out, 'board'), 'status'))
            ) {
              approval.update(coord.cli, opt.orca, live_card, out)
              out['cardUpdate'] = '已记录审批结论'
            }
          } catch (_caught: any) {
            if (_caught instanceof R.Exit) throw _caught
            const err = _caught
            out['cardNotice'] = '本地已保存，核对原生卡后仅补缺，勿重复执行。' + R.str(err).slice(0, 160)
          }
        }
        if (
          R.nonempty(live_card) &&
          R.nonempty(R.get(out, 'batch')) &&
          (R.at(ev, 'op') === 'append' || R.get(out, 'nextAction') === 'plan')
        ) {
          try {
            out['cardUpdate'] = coord.update_batch(opt.orca, live_card, out, ev)
          } catch (_caught: any) {
            if (_caught instanceof R.Exit) throw _caught
            const err = _caught
            out['cardNotice'] = '本地已记录，核实原生卡后仅补缺，不重复追加。' + R.str(err).slice(0, 160)
          }
        }
      }
      if (R.nonempty(tab) && !R.nonempty(R.get(out, 'duplicate'))) {
        out['tab'] = coord.open_tab(opt.orca, tab[0], tab[1])
      }
      if (
        R.has(['apply', 'account-clear'], opt.action) &&
        !R.nonempty(opt.sandbox) &&
        R.nonempty(R.get(out, 'wake'))
      ) {
        for (w of R.items(R.at(out, 'wake'))) {
          try {
            w['delivery'] = schedule.deliver(home, opt.orca, w)
          } catch (_caught: any) {
            if (_caught instanceof R.Exit) throw _caught
            const err = _caught
            w['delivery'] = '原操作已保存，通知结果待核实，勿重发原操作 ' + R.str(err).slice(0, 350)
          }
        }
      }
      if (opt.action === 'board') {
        db.execute('BEGIN IMMEDIATE')
        data = rows(db)
        other = native_view(db, data)
        render(data, board, other)
        out['nativeOnly'] = R.len(other)
        db.commit()
      }
      return out
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  return null
}
