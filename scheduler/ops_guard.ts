import * as R from './runtime'
import * as approval from './approval'
import * as environments from './environments'
import * as projects from './projects'
import * as rd from './rd'
import * as routing_policy from './routing_policy'
import * as schedule from './schedule'

export const OPS: any = ['ops-review', 'ops-take', 'ops-result', 'ops-drop']
export const ACTS: any = {
  jenkins: { deploy: '构建并部署', rebuild: '重新构建并部署', configure: '修改流水线' },
  k8s: { restart: '重启', deploy: '更新镜像', rollback: '回滚', scale: '调整副本', configure: '修改配置' },
}
export const POLICY: any = 'read-only / explicit-confirmation'
export const FIELDS: any = ['targetEnv', 'system', 'component', 'operation', 'revision', 'change', 'impact']
export const BASE: any = new Set<any>(['event', 'op', 'rev', 'item', 'version'])
export function dispatch_guard(x: any): any {
  let key: any, kind: any, labels: any, reserved: any, value: any
  if (R.get(x, 'op') !== 'reserve') {
    return null
  }
  if (
    R.has(['jenkins', 'k8s', 'kubesphere', 'kubernetes'], R.lower(R.strip(R.str(R.get(x, 'system', '')))))
  ) {
    projects.require(
      R.get(x, 'environmentMode') === 'read' && R.get(x, 'dataMode') !== 'write',
      '岗位管理站点仅可只读核查',
    )
  }
  reserved = new Set<any>([
    'jenkins',
    'kubectl',
    'k8s',
    'kubernetes',
    'kubesphere',
    'deployment',
    'deploy',
    'ops',
    'rollout',
  ])
  labels = [R.str(R.get(x, 'buildTool', '')), R.str(R.get(x, 'environmentMode', ''))]
  for (key of R.items(
    R.first(
      () => R.get(x, 'resources', []),
      () => [],
    ),
  )) {
    ;[kind, , value] = R.partition(R.str(key), ':')
    labels.push(kind)
    if (R.has(['service', 'builder'], R.casefold(R.strip(kind)))) {
      labels.push(R.at(R.split(value, '/'), 0))
    }
  }
  projects.require(
    !R.any(
      (function* (): Generator<any> {
        for (const a of R.items(labels)) {
          yield R.has(reserved, R.casefold(R.strip(a)))
        }
      })(),
    ) &&
      !R.nonempty(
        R.intersect(R.set(x), new Set<any>(['operation', 'ops', 'permit', 'deploy', 'opsApproval'])),
      ),
    '岗位只读核查 Jenkins/K8s。实际变更由本单负责人在原卡逐次询问用户，使用 ops-review，不通过 reserve 授权',
  )
  return null
}

export function target(db: any, t: any, x: any): any {
  let deployment: any, e: any, job: any, p: any, s: any, system: any
  projects.require(
    R.within(
      R.set(x),
      R.union(
        R.union(BASE, R.set(FIELDS)),
        R.at(x, 'op') === 'ops-take' ? new Set<any>(['request']) : R.set(),
      ),
    ),
    '变更申请仅允许登记指定字段',
  )
  p = R.record(
    (function* (): Generator<any> {
      for (const k of R.items(FIELDS)) {
        yield [k, routing_policy.safe(R.get(x, k), R.has(['change', 'impact'], k) ? 240 : 128)]
      }
    })(),
  )
  system = R.at(p, 'system')
  projects.require(
    R.has(ACTS, system) && R.has(R.at(ACTS, system), R.at(p, 'operation')),
    '未知系统或动作，请核对变更范围',
  )
  projects.require(R.has(['backend', 'frontend'], R.at(p, 'component')), '逐项确认目标组件')
  e = environments.lookup(db, {
    projectId: R.at(t, 'projectId'),
    environment: R.at(p, 'targetEnv'),
    system: system,
  })
  s = R.at(R.at(e, 'systems'), system)
  projects.require(
    R.at(s, 'access') === 'read-only' && R.at(s, 'mutation') === 'ask-each-time',
    '站点配置不允许按次确认，保持只读',
  )
  R.update(p, { projectId: R.at(t, 'projectId'), site: R.at(s, 'entry'), entry: R.at(e, 'entry') })
  if (system === 'jenkins') {
    job = R.get(R.get(s, 'jobs', {}), R.at(p, 'component'))
    projects.require(
      R.nonempty(job) &&
        !R.nonempty(R.intersection(new Set<any>(['.', '..']), R.split(job, '/'))) &&
        R.nonempty(R.re.fullmatch('(?:/job/[A-Za-z0-9_.-]+)+/', job)),
      '缺少已登记的 Jenkins 作业',
    )
    projects.require(
      R.nonempty(R.re.fullmatch('[a-fA-F0-9]{40}|[a-fA-F0-9]{64}', R.at(p, 'revision'))),
      '使用完整目标 Git 提交或配置摘要，不用浮动分支代替版本',
    )
    R.update(p, {
      job: job,
      branchParameter: R.get(s, 'branchParameter'),
      release: R.get(R.get(s, 'release', {}), R.at(p, 'component')),
    })
  } else {
    deployment = R.get(R.get(s, 'workloads', {}), R.at(p, 'component'))
    projects.require(
      R.nonempty(deployment) &&
        R.all(
          (function* (): Generator<any> {
            for (const k of ['cluster', 'namespace', 'workspace']) {
              yield R.get(s, k)
            }
          })(),
        ),
      '此环境没有对应工作负载，禁止推测',
    )
    projects.require(
      R.nonempty(R.re.fullmatch('(?:sha256:)?[0-9a-fA-F]{64}', R.at(p, 'revision'))),
      '使用完整目标镜像或配置摘要，重启、扩缩容用现有版本摘要',
    )
    R.update(p, {
      cluster: R.at(s, 'cluster'),
      namespace: R.at(s, 'namespace'),
      workspace: R.at(s, 'workspace'),
      deployment: deployment,
    })
  }
  return p
}

export function ask(db: any, t: any, x: any): any {
  let a: any, dest: any, p: any

  projects.require(
    R.nonempty(R.get(t, 'projectId')) &&
      R.nonempty(R.get(t, 'coordinatorChat')) &&
      R.nonempty(R.get(t, 'run')) &&
      R.get(t, 'mode') === 'delivery' &&
      R.has(['plan', 'build', 'fix', 'test'], R.at(t, 'stage')) &&
      !R.nonempty(R.get(t, 'changeDraft')) &&
      !R.nonempty(R.get(t, 'recoveryLimit')) &&
      !R.nonempty(R.get(t, 'verification')) &&
      !R.nonempty(approval.pending(t)) &&
      !R.nonempty(schedule.prerequisites(t, rd.rows(db))),
    '实际环境变更需绑定交付事项、项目和协调人，先处理依赖、待审事项及单岗验证',
  )
  projects.require(
    !R.nonempty(R.get(t, 'opsGrant')) && !R.nonempty(R.get(t, 'opsRunning')),
    '已有本次授权或未核实的操作，先对账',
  )
  p = target(db, t, x)
  dest = R.first(
    () => R.get(p, 'job'),
    () =>
      R.join(
        '/',
        (function* (): Generator<any> {
          for (const k of ['workspace', 'cluster', 'namespace', 'deployment']) {
            yield R.at(p, k)
          }
        })(),
      ),
  )
  a = {
    artifact:
      R.str(R.at(p, 'projectId')) +
      ' · ' +
      R.str(R.at(p, 'targetEnv')) +
      ' · ' +
      R.str(R.at(p, 'entry')) +
      ' · ' +
      R.str(R.at(p, 'site')) +
      ' · ' +
      R.str(dest) +
      ' · ' +
      R.str(R.at(p, 'revision')),
    note:
      R.str(R.at(R.at(ACTS, R.at(p, 'system')), R.at(p, 'operation'))) +
      ' · ' +
      R.str(R.at(p, 'component')) +
      ' · ' +
      R.str(R.at(p, 'change')) +
      '。影响为 ' +
      R.str(R.at(p, 'impact')) +
      '。仅本次，重试需重问。',
  }
  approval.start(t, a, 'operations', {
    target: p,
    coordinator: R.at(t, 'coordinatorChat'),
    run: R.at(t, 'run'),
    candidate: R.get(t, 'candidate', ''),
  })
  return null
}

export function decided(t: any, a: any, choice: any): any {
  projects.require(
    R.equal(R.at(t, 'coordinatorChat'), R.at(a, 'coordinator')) && R.equal(R.at(t, 'run'), R.at(a, 'run')),
    '负责人或 Run 变化，重新确认',
  )
  if (choice === 'approve') {
    t['opsGrant'] = {
      request: R.at(a, 'id'),
      target: R.at(a, 'target'),
      version: R.at(a, 'version'),
      candidate: R.at(a, 'candidate'),
      coordinator: R.at(a, 'coordinator'),
      run: R.at(a, 'run'),
      stage: R.at(a, 'prior'),
      approvedAt: R.time.time(),
    }
    t['next'] = '本次变更获准。核对现场后用 ops-take 一次，未执行不能报成功'
  } else {
    t['next'] = '本次不更新环境，保留原需求。若需调整范围须重问'
  }
  return null
}

export function busy(t: any): any {
  return R.first(
    () => R.get(t, 'opsRunning'),
    () => R.get(t, 'opsGrant'),
  )
}

export function apply(db: any, t: any, x: any, data: any): any {
  let active: any, grant: any, op: any, other: any, p: any, request: any, services: any

  op = R.at(x, 'op')
  if (op === 'ops-review') {
    return ask(db, t, x)
  }
  request = rd.val(x, 'request')
  if (op === 'ops-result') {
    projects.require(
      R.within(R.set(x), R.union(BASE, new Set<any>(['request', 'outcome', 'note']))) &&
        R.equal(R.get(R.get(t, 'opsRunning', {}), 'request'), request),
      '仅本次已取用操作可核对结果',
    )
    projects.require(
      R.has(['succeeded', 'failed', 'not-started'], R.get(x, 'outcome')),
      '结果未知请先只读核对，禁止重发',
    )
    t['next'] = routing_policy.safe(R.get(x, 'note'))
    t['lastOperation'] = { ...R.pop(t, 'opsRunning'), outcome: R.at(x, 'outcome'), evidence: R.at(t, 'next') }
    return null
  }
  grant = R.get(t, 'opsGrant')
  projects.require(
    R.nonempty(grant) && R.equal(R.at(grant, 'request'), request),
    '未获本次明确确认、请求失效或已取用，请先核对原卡',
  )
  if (op === 'ops-drop') {
    projects.require(R.within(R.set(x), R.union(BASE, new Set<any>(['request', 'note']))), '仅记录放弃原因')
    t['next'] = routing_policy.safe(R.get(x, 'note'))
    R.pop(t, 'opsGrant')
    return null
  }
  p = target(db, t, x)
  projects.require(
    R.equal(R.at(grant, 'target'), p) &&
      R.all(
        (function* (): Generator<any> {
          for (const k of ['version', 'run', 'stage', 'candidate']) {
            yield R.equal(R.at(grant, k), R.get(t, k))
          }
        })(),
      ) &&
      R.equal(R.at(grant, 'coordinator'), R.at(t, 'coordinatorChat')) &&
      !R.nonempty(R.get(t, 'jobs')) &&
      !R.nonempty(rd.waits(t)) &&
      !R.nonempty(R.get(t, 'checkStop')) &&
      !R.nonempty(schedule.prerequisites(t, data)),
    '目标、版本或执行现场变化，禁止沿用批准',
  )
  projects.require(
    0 <= R.subtract(R.time.time(), R.at(grant, 'approvedAt')) &&
      R.subtract(R.time.time(), R.at(grant, 'approvedAt')) <= 900,
    '本次确认超过 15 分钟，放弃后重新询问',
  )
  services = locks(db, p)
  for (other of R.items(data)) {
    active = R.plus(
      Array.from(
        (function* (): Generator<any> {
          for (const j of R.items(R.values(R.get(other, 'jobs', {})))) {
            yield R.at(j, 'resources')
          }
        })(),
      ),
      schedule.fences([other]),
    )
    if (R.nonempty(R.get(other, 'opsRunning'))) {
      active.push(R.at(R.at(other, 'opsRunning'), 'resources'))
    }
    projects.require(
      !R.any(
        (function* (): Generator<any> {
          for (const a of R.items(services)) {
            for (const group of R.items(active)) {
              for (const b of R.items(group)) {
                yield rd.overlap(a, b)
              }
            }
          }
        })(),
      ),
      '目标环境正在使用，先等待释放',
    )
  }
  t['opsRunning'] = { ...R.pop(t, 'opsGrant'), resources: services, takenAt: rd.now() }
  t['next'] = '仅本单负责人可按已确认范围执行一次，结果未知先对账，不重发'
  return null
}

export function locks(db: any, p: any): any {
  let cfg: any

  cfg = environments.select(db, R.at(p, 'projectId'), R.at(p, 'targetEnv'))
  return Array.from(
    (function* (): Generator<any> {
      for (const v of ['env/' + R.at(p, 'targetEnv'), ...R.items(R.at(cfg, 'services'))]) {
        yield rd.key('service:' + v)
      }
    })(),
  )
}

export function guard(t: any, x: any): any {
  let ok: any
  dispatch_guard(x)
  if (R.nonempty(busy(t))) {
    ok = R.nonempty(R.get(t, 'opsRunning'))
      ? new Set<any>(['sync', 'note', 'ops-result'])
      : new Set<any>(['sync', 'note', 'ops-drop', 'ops-take', 'cancel'])
    projects.require(
      R.has(ok, R.at(x, 'op')),
      '当前有待取用授权或执行结果待核对。未执行用 ops-drop 放弃，已取用用 ops-result 登记事实',
    )
    if (R.at(x, 'op') === 'cancel') {
      R.pop(t, 'opsGrant', null)
    }
  }
  return null
}
