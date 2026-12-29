import * as R from './runtime'
import * as restart from './restart'
import * as account_pool from './account_pool'

export const MAX_RECOVERIES: any = 2
export const PLACEMENT_FIELDS: any = [
  'jointCheck',
  'accountCount',
  'restartCase',
  'restartFor',
  'fullRetest',
  'sharedLogic',
  'environmentMode',
  'dataMode',
  'testData',
  'buildTool',
  'scope',
  'include',
]
export const REASONS: any = new Set<any>([
  'chat-unavailable',
  'process-exited',
  'context-full',
  'transport-restored',
])
export const SENSITIVE: any = R.re.compile(
  '(?i)(?:bearer\\s+\\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\\s*[:=：]|https?://[^/\\s]*@)',
)
export function check(expr: any, err: any): any {
  if (!R.nonempty(expr)) {
    throw new R.ValueError(err)
  }
  return null
}

export function progress(t: any, x: any, ts: any): any {
  let a: any, entry: any, fields: any, k: any, v: any
  fields = new Set<any>([
    'op',
    'event',
    'version',
    'rev',
    'item',
    'job',
    'ref',
    'done',
    'next',
    'sideEffects',
    'evidence',
    'restartReady',
  ])
  check(!R.nonempty(R.subtract(R.set(x), fields)), '检查点仅接受简明进展字段')
  a = R.get(R.at(t, 'jobs'), R.get(x, 'job'))
  check(
    R.chain(
      () => a,
      () => R.at(a, 'ref'),
      () => R.equal(R.at(a, 'ref'), R.get(x, 'ref')),
    ),
    '非在途派工，不能更新检查点',
  )
  entry = {}
  for (k of ['done', 'next', 'sideEffects', 'evidence']) {
    if (k === 'evidence' && !R.has(x, k)) {
      continue
    }
    v = R.get(x, k)
    check(
      R.chain(
        () => R.isKind(v, 'str'),
        () => 0 < R.len(R.strip(v)) && R.len(R.strip(v)) <= 400,
        () => !R.nonempty(SENSITIVE.search(v)),
      ),
      '检查点须为脱敏短文本，填写 done、next、sideEffects，可附 evidence',
    )
    check(
      !R.nonempty(R.re.search('\\?{3,}|\\ufffd', v)),
      '检查点疑似编码丢失，按 context-manager 用 UTF-8 重记本条进度，不要重发业务请求',
    )
    entry[k] = R.strip(v)
  }
  if (x.restartReady === true) restart.markReady(t, a)
  a['checkpoint'] = { ...entry, at: ts }
  a['progressAt'] = ts
  R.pop(a, 'attention', null)
  return null
}

export function record_stop(t: any, key: any, j: any): any {
  let fields: any
  fields = [
    'role',
    'ref',
    'chat',
    'before',
    'restartRef',
    'flowStage',
    'flowRevision',
    'after',
    'smokeBaseline',
    'resources',
    'accountPool',
    'accounts',
    'checkpoint',
    'account',
    'attempts',
    'taskId',
    'parentRef',
    ...R.items(PLACEMENT_FIELDS),
  ]
  R.setdefault(t, 'checkStop', {})[key] = R.record(
    (function* (): Generator<any> {
      for (const k of R.items(fields)) {
        if (!R.has(j, k)) continue
        yield [k, R.at(j, k)]
      }
    })(),
  )
  return null
}

export function recover(t: any, x: any, job: any, stop: any): any {
  let carry: any, resources: any, role: any
  check(
    R.has(new Set<any>(['plan', 'build', 'diagnose', 'fix', 'test']), R.at(t, 'stage')),
    '暂停期间不能自动接管',
  )
  check(R.has(REASONS, R.at(x, 'recover')), '仅限已核实的技术中断，授权、安全限制或结果未知请单独处理')
  check(!R.nonempty(R.get(x, 'completed')), '已完成的任务不能另派接管')
  check(R.get(stop, 'resources'), '缺少原资源记录，先核对原派工')
  check(R.bool(R.strip(R.get(x, 'note', ''))), '先核实实际落盘和副作用')
  role = R.at(stop, 'role')
  if (R.get(stop, 'attempts', 0) >= MAX_RECOVERIES) {
    R.setdefault(t, 'recoveryLimit', {})[role] = { job: job, ref: R.at(stop, 'ref') }
    R.update(t, { next: '连续技术接管已达上限，请负责人核实并报告，不再自动派工' })
    if (!R.nonempty(R.at(t, 'jobs'))) {
      R.update(t, { previous: R.at(t, 'stage'), stage: 'decision' })
    }
    return null
  }
  carry = R.record(
    (function* (): Generator<any> {
      for (const k of [
        'ref',
        'checkpoint',
        'accountPool',
        'taskId',
        'parentRef',
        ...R.items(PLACEMENT_FIELDS),
      ]) {
        if (!R.has(stop, k)) continue
        yield [k, R.at(stop, k)]
      }
    })(),
  )
  resources = Array.from(
    (function* (): Generator<any> {
      for (const a of R.items(R.at(stop, 'resources'))) {
        if (a === stop.account || stop.accounts?.includes(a)) continue
        yield a
      }
    })(),
  )
  R.setdefault(t, 'handoffs', {})[role] = {
    ...carry,
    job: job,
    role: role,
    resources: resources,
    attempts: R.get(stop, 'attempts', 0) + 1,
    reason: R.at(x, 'recover'),
    chat: R.nonempty(R.get(stop, 'chat')) ? 'new' : null,
    verified: R.at(x, 'note'),
  }
  return null
}

export function resume_fields(t: any, x: any, role: any, job: any): any {
  let field: any, h: any
  h = R.get(R.get(t, 'handoffs', {}), role)
  check(!R.has(R.get(t, 'recoveryLimit', {}), role), '技术接管达到上限，需要明确决定')
  check(
    !R.any(
      (function* (): Generator<any> {
        for (const [r, v] of R.items(R.entries(R.get(t, 'handoffs', {})))) {
          yield R.chain(
            () => R.equal(R.at(v, 'job'), job),
            () => !R.equal(r, role),
          )
        }
      })(),
    ),
    '请按原岗位接管',
  )
  if (!R.nonempty(h)) {
    return x
  }
  check(R.equal(R.at(h, 'job'), job), '技术接管沿用原任务号')
  x = { ...x }
  if (R.nonempty(R.get(h, 'parentRef'))) {
    check(
      R.equal(R.setdefault(x, 'parentRef', R.at(h, 'parentRef')), R.at(h, 'parentRef')),
      '辅助任务接管不得更换岗位派工',
    )
  }
  if (R.nonempty(R.at(h, 'chat'))) {
    check(R.get(x, 'chat', 'new') === 'new', '技术接管请另开同岗位聊天')
    R.update(x, { chat: 'new', replacementReason: R.at(h, 'reason') })
  } else {
    check(!R.has(x, 'chat'), 'Worker 在原 Task 按 Orca 的重试规则续跑')
  }
  for (field of R.items(PLACEMENT_FIELDS)) {
    if (R.has(h, field)) {
      check(
        R.equal(R.setdefault(x, field, R.at(h, field)), R.at(h, field)),
        '技术接管必须保留原环境、数据与构建条件',
      )
    }
  }
  if (R.nonempty(R.get(h, 'accountPool'))) {
    R.setdefault(x, 'accountPool', R.at(h, 'accountPool'))
  }
  check(R.equal(R.get(h, 'accountPool'), R.get(x, 'accountPool')), '不能更换原账号池')
  if (R.nonempty(R.at(h, 'resources'))) {
    R.setdefault(x, 'resources', R.at(h, 'resources'))
  }
  return x
}

export function attach(t: any, j: any): any {
  let h: any
  h = R.pop(R.get(t, 'handoffs', {}), R.at(j, 'role'), null)
  if (R.nonempty(h)) {
    if (R.nonempty(R.get(h, 'taskId'))) {
      check(
        R.chain(
          () => R.equal(R.get(j, 'taskId'), R.at(h, 'taskId')),
          () => !R.nonempty(R.get(j, 'chat')),
        ),
        'Worker 接管须关联原 Task',
      )
    }
    j['attempts'] = R.at(h, 'attempts')
    j['previousRef'] = R.at(h, 'ref')
    if (R.nonempty(R.get(h, 'checkpoint'))) {
      j['checkpoint'] = R.at(h, 'checkpoint')
    }
  }
  if (!R.nonempty(R.get(t, 'handoffs'))) {
    R.pop(t, 'handoffs', null)
  }
  return null
}

export function handover(t: any): any {
  return R.record(
    (function* (): Generator<any> {
      for (const k of [
        'item',
        'run',
        'project',
        'title',
        'version',
        'rev',
        'stage',
        'mode',
        'criteria',
        'candidate',
        'tester',
        'testRef',
        'owner',
        'rounds',
        'next',
        'jobs',
        'repair',
        'lastStep',
        'handoffs',
        'recoveryLimit',
        'checkStop',
        'accountWait',
        'slotWait',
        'coordinatorChat',
        'parentChat',
        'entryChat',
        'chats',
        'requestRef',
        'intakeId',
        'projectId',
        'environment',
        'workspace',
        'build',
        'verification',
        'inlineProof',
        'skillVersion',
        'dataScope',
        'dependsOn',
        'changes',
        'temporary',
        'coordinatorHistory',
        'smallBatch',
        'nextBatch',
        'batches',
        'workspaceWait',
        'batchExtended',
        'approval',
        'review',
        'decisions',
        'defects',
        'changeDraft',
        'rulings',
        'repairExtensions',
        'strategy',
        'assessment',
        'checks',
        'touches',
        'sourceImpact',
        'jointReasons',
        'nextPolicy',
        'comparison',
      ]) {
        if (!R.has(t, k)) continue
        yield [k, R.at(t, k)]
      }
    })(),
  )
}

// Never read the message queue. Debounce unchanged cases and limit wake-ups.
export function due(db: any, rows: any, now: any, claim: any = false): any {
  let age: any,
    count: any,
    job_age: any,
    jobs: any,
    key: any,
    memo: any,
    out: any,
    ready: any,
    reason: any,
    saved: any,
    signature: any,
    slow: any,
    stage: any,
    state: any,
    t: any

  ready = R.set(account_pool.ready(db, rows))
  out = []
  for (t of R.items(rows)) {
    stage = R.at(t, 'stage')
    if (R.has(new Set<any>(['done', 'canceled', 'decision', 'paused']), stage)) {
      continue
    }
    if (R.nonempty(R.get(t, 'recoveryLimit')) && !R.nonempty(R.at(t, 'jobs'))) {
      continue
    }
    jobs = R.at(t, 'jobs')
    age = (ts: any) =>
      R.max([0, R.int(R.total_seconds(R.subtract(now, R.dt.datetime.fromisoformat(ts))))], {})
    job_age = R.record(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(jobs))) {
          yield [k, age(R.get(v, 'progressAt', R.at(v, 'since')))]
        }
      })(),
    )
    slow = Array.from(
      (function* (): Generator<any> {
        for (const [k, v] of R.items(R.entries(job_age))) {
          if (!(v >= 300)) continue
          yield k
        }
      })(),
    )
    if (R.nonempty(slow)) {
      reason = R.max([R.values(job_age)], {}) < 900 ? 'check-running' : 'check-environment'
    } else if (R.has(ready, R.at(t, 'item'))) {
      reason = 'recheck-queue'
    } else if (R.nonempty(jobs) || age(R.at(t, 'updated')) < 300) {
      continue
    } else if (R.nonempty(R.get(t, 'checkStop'))) {
      reason = 'verify-stop'
    } else if (stage === 'blocked') {
      reason = 'check-dependency'
    } else if (R.nonempty(R.get(t, 'accountWait'))) {
      continue
    } else {
      reason = 'check-coordinator'
    }
    key = 'patrol:' + R.str(R.at(t, 'item'))
    saved = db.execute('SELECT data FROM config WHERE name=?', [key]).fetchone()
    memo = R.nonempty(saved) ? R.json.loads(R.at(saved, 0)) : {}
    signature = [
      R.at(t, 'version'),
      stage,
      R.first(
        () =>
          Array.from(
            (function* (): Generator<any> {
              for (const k of R.items(R.sorted([slow], {}))) {
                yield [
                  k,
                  R.at(R.at(jobs, k), 'ref'),
                  R.get(R.at(jobs, k), 'progressAt', R.at(R.at(jobs, k), 'since')),
                ]
              }
            })(),
          ),
        () => R.at(t, 'rev'),
      ),
    ]
    if (!R.equal(R.get(memo, 'signature'), signature)) {
      memo = {}
    }
    count = R.get(memo, 'count', 0)
    if (count >= 2 || (R.nonempty(count) && age(R.at(memo, 'at')) < 600)) {
      continue
    }
    if (R.nonempty(claim)) {
      state = { signature: signature, count: count + 1, at: now.isoformat() }
      db.execute('INSERT OR REPLACE INTO config VALUES(?,?)', [key, R.json.dumps(state)])
    }
    out.push({
      item: R.at(t, 'item'),
      rev: R.at(t, 'rev'),
      reason: reason,
      staleJobs: slow,
      attempt: count + 1,
    })
  }
  return out
}
