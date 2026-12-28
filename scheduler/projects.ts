import * as R from './runtime'
import * as environments from './environments'

export const require = R.ensure
export function home(db: any): any {
  return R.Path(R.at(db.execute('PRAGMA database_list').fetchone(), 2)).parent
}

export function config(db: any, file: any = 'projects'): any {
  let path: any
  path = R.joinPath(home(db), file + '.json')
  return R.nonempty(path.is_file()) ? R.json.loads(path.read_text({ encoding: 'utf-8-sig' })) : {}
}

export function get(db: any, key: any, _default: any = null): any {
  let r: any
  r = db.execute('SELECT data FROM config WHERE name=?', [key]).fetchone()
  return R.nonempty(r) ? R.json.loads(R.at(r, 0)) : _default
}

export function put(db: any, key: any, value: any): any {
  db.execute('INSERT OR REPLACE INTO config VALUES(?,?)', [key, R.json.dumps(value, { ensure_ascii: false })])
  return null
}

export function tickets(db: any): any {
  return R.record(
    (function* (): Generator<any> {
      for (const [n, v] of R.items(db.execute('SELECT id,data FROM tickets'))) {
        yield [n, R.json.loads(v)]
      }
    })(),
  )
}

export function match(db: any, name: any): any {
  let candidates: any, ids: any
  function norm(s: any): any {
    return R.casefold(R.re.sub('\\s+', '', R.rstrip(R.replace(s, '\\', '/'), '/')))
  }

  candidates = R.get(config(db), 'projects', {})
  if (R.has(candidates, name)) {
    return name
  }
  ids = Array.from(
    (function* (): Generator<any> {
      for (const [k, p] of R.items(R.entries(candidates))) {
        if (
          !R.has(
            new Set<any>(
              (function* (): Generator<any> {
                for (const z of [R.at(p, 'name'), R.at(p, 'root'), ...R.items(R.get(p, 'aliases', []))]) {
                  yield norm(z)
                }
              })(),
            ),
            norm(name),
          )
        )
          continue
        yield k
      }
    })(),
  )
  R.ensure(R.len(ids) === 1, '请明确项目或使用登记的完整目录')
  return R.at(ids, 0)
}

export function registry(db: any, pid: any): any {
  let env: any, p: any
  p = R.at(R.at(config(db), 'projects'), pid)
  env = R.get(R.get(config(db, 'environments'), 'environments', {}), R.at(p, 'environment'))
  R.ensure(R.nonempty(env) && R.get(env, 'mode') === 'single', '未登记单实例环境')
  R.ensure(!R.equal(R.at(p, 'personalBranch'), R.at(p, 'integrationBranch')), '个人分支和公共分支必须分开')
  R.ensure(R.nonempty(R.re.fullmatch('[a-zA-Z0-9_.-]+', pid)) && !R.has(['.', '..'], pid), '项目 ID 无效')
  return { ...p, id: pid, runtime: env }
}

export function bind(db: any, chat: any, key: any): any {
  let pid: any
  R.ensure(
    !R.any(
      (function* (): Generator<any> {
        for (const t of R.items(R.values(tickets(db)))) {
          yield R.equal(R.get(t, 'coordinatorChat'), chat)
        }
      })(),
    ),
    '需求协调会话不能改为项目入口',
  )
  R.ensure(
    !R.any(
      (function* (): Generator<any> {
        for (const [v] of R.items(db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"))) {
          yield R.equal(R.get(R.json.loads(v), 'coordinatorChat'), chat)
        }
      })(),
    ),
    '此会话正在受理需求',
  )
  pid = R.nonempty(key) ? match(db, key) : null
  put(db, 'entry:' + chat, pid)
  put(db, 'focus:' + chat, null)
  return { projectId: pid }
}

export function focus(db: any, chat: any, n: any, source: any): any {
  let t: any
  R.ensure(source === 'user', '只有用户明确指向的消息才改变焦点')
  t = R.at(tickets(db), R.int(n))
  R.ensure(R.nonempty(R.get(t, 'projectId')), '未绑定项目的历史单须先核实')
  R.ensure(R.has([null, R.at(t, 'projectId')], get(db, 'entry:' + chat)), '不能改变项目专属入口的归属')
  put(db, 'focus:' + chat, {
    item: R.at(t, 'item'),
    version: R.at(t, 'version'),
    projectId: R.at(t, 'projectId'),
  })
  return { focus: n }
}

export function resolve(db: any, chat: any, x: any): any {
  let candidates: any,
    f: any,
    fixed: any,
    intent: any,
    matches: any,
    n: any,
    options: any,
    own: any,
    pid: any,
    ref: any,
    t: any,
    ts: any
  ts = tickets(db)
  own = R.next(
    (function* (): Generator<any> {
      for (const t of R.items(R.values(ts))) {
        if (!R.equal(R.get(t, 'coordinatorChat'), chat)) continue
        yield t
      }
    })(),
    {},
  )
  fixed = get(db, 'entry:' + chat)
  f = R.first(
    () => get(db, 'focus:' + chat),
    () => ({}),
  )
  options = {
    clarify: true,
    choices: Array.from(
      (function* (): Generator<any> {
        for (const [n, t] of R.items(R.entries(ts))) {
          if (
            !(
              R.nonempty(R.get(t, 'projectId')) &&
              (!R.nonempty(fixed) || R.equal(R.get(t, 'projectId'), fixed)) &&
              !R.has(['done', 'canceled'], R.at(t, 'stage')) &&
              (R.has([R.get(t, 'entryChat'), R.get(t, 'coordinatorChat'), R.get(t, 'parentChat')], chat) ||
                R.equal(n, R.get(f, 'item')))
            )
          )
            continue
          yield { item: n, projectId: R.get(t, 'projectId'), title: R.at(t, 'title') }
        }
      })(),
    ),
  }
  intent = R.get(x, 'intent', 'follow')
  R.ensure(R.has(['follow', 'new', 'event', 'query'], intent), '意图无效')
  try {
    pid = R.nonempty(R.get(x, 'projectId')) ? match(db, R.at(x, 'projectId')) : null
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    return options
  }
  if (R.nonempty(pid) && R.nonempty(fixed) && !R.equal(pid, fixed)) {
    return options
  }
  if (intent === 'event') {
    ref = R.get(x, 'ref')
    matches = Array.from(
      (function* (): Generator<any> {
        for (const [n, t] of R.items(R.entries(ts))) {
          if (
            !(
              R.nonempty(ref) &&
              (R.equal(ref, R.get(t, 'requestRef')) ||
                R.equal(ref, R.get(t, 'run')) ||
                R.any(
                  (function* (): Generator<any> {
                    for (const j of R.items(R.values(R.at(t, 'jobs')))) {
                      yield R.equal(ref, R.get(j, 'ref'))
                    }
                  })(),
                ))
            )
          )
            continue
          yield n
        }
      })(),
    )
    if (
      R.len(matches) !== 1 ||
      (R.nonempty(R.get(x, 'item')) && !R.equal(R.at(x, 'item'), R.at(matches, 0)))
    ) {
      return { ignore: true }
    }
    t = R.at(ts, R.at(matches, 0))
    if (
      (R.nonempty(pid) && !R.equal(pid, R.get(t, 'projectId'))) ||
      (R.nonempty(R.get(x, 'version')) && !R.equal(R.at(x, 'version'), R.at(t, 'version')))
    ) {
      return { ignore: true }
    }
    return {
      item: R.at(t, 'item'),
      projectId: R.get(t, 'projectId'),
      coordinatorChat: R.get(t, 'coordinatorChat'),
      version: R.at(t, 'version'),
    }
  }
  if (intent === 'new') {
    pid = R.first(
      () => pid,
      () => fixed,
      () => R.get(f, 'projectId'),
      () => R.get(own, 'projectId'),
    )
    return R.nonempty(pid) ? { projectId: pid } : options
  }
  n = R.first(
    () => R.get(x, 'item'),
    () => R.get(f, 'item'),
    () => R.get(own, 'item'),
  )
  if (
    R.nonempty(pid) &&
    !R.nonempty(R.get(x, 'item')) &&
    !R.equal(R.get(R.get(ts, n, {}), 'projectId'), pid)
  ) {
    n = R.equal(R.get(own, 'projectId'), pid) ? R.get(own, 'item') : null
  }
  if (
    R.nonempty(R.get(f, 'intakeId')) &&
    !R.nonempty(R.get(x, 'item')) &&
    (!R.nonempty(pid) || R.equal(R.get(f, 'projectId'), pid))
  ) {
    return { pending: R.at(f, 'intakeId'), projectId: R.at(f, 'projectId') }
  }
  if (!R.nonempty(n)) {
    candidates = Array.from(
      (function* (): Generator<any> {
        for (const a of R.items(R.at(options, 'choices'))) {
          if (
            !(
              (!R.nonempty(pid) || R.equal(R.at(a, 'projectId'), pid)) &&
              R.has(
                [
                  R.get(R.at(ts, R.at(a, 'item')), 'parentChat'),
                  R.get(R.at(ts, R.at(a, 'item')), 'entryChat'),
                ],
                chat,
              )
            )
          )
            continue
          yield R.at(a, 'item')
        }
      })(),
    )
    if (R.len(candidates) !== 1) {
      return options
    }
    n = R.at(candidates, 0)
  }
  t = R.get(ts, n, {})
  if (R.get(t, 'stage') === 'canceled' && intent === 'follow') {
    return options
  }
  if (
    !R.nonempty(R.get(t, 'projectId')) ||
    !R.has(
      [null, R.get(t, 'projectId')],
      R.first(
        () => pid,
        () => fixed,
      ),
    )
  ) {
    return options
  }
  if (
    !R.nonempty(R.get(x, 'item')) &&
    R.nonempty(f) &&
    R.equal(n, R.get(f, 'item')) &&
    !R.equal(R.at(t, 'version'), R.get(f, 'version')) &&
    !R.equal(R.get(own, 'item'), n)
  ) {
    return options
  }
  return {
    item: n,
    projectId: R.at(t, 'projectId'),
    stage: R.at(t, 'stage'),
    version: R.at(t, 'version'),
    coordinatorChat: R.at(t, 'coordinatorChat'),
  }
}

export const digest = R.fileDigest
export function guides(root: any): any {
  let files: any, folder: any, name: any, names: any, scripts: any, team: any
  root = R.Path(root)
  scripts = R.at(R.Path(R.entryFile).resolve().parents, 1)
  names = [
    'rd-orchestrator',
    'requirement-manager',
    'quality-gate',
    'progress-report',
    'task-recovery',
    'context-manager',
    'resource-manager',
  ]
  team = Array.from(
    (function* (): Generator<any> {
      for (const k of R.items(names)) {
        yield R.joinPath(R.joinPath(scripts.parent, k), 'SKILL.md')
      }
    })(),
  )
  for (name of [
    'prototype-design',
    'architecture-design',
    'implementation-plan',
    'approval-manager',
    'opensource-integration',
    'environment-diagnosis',
    'fault-diagnosis',
    'project-onboarding',
  ]) {
    R.extend(team, R.joinPath(scripts.parent, name).rglob('*.md'))
  }
  team = R.plus(
    team,
    R.plus(
      R.list(R.joinPath(scripts, 'references').glob('*.md')),
      R.list(R.joinPath(scripts, 'scripts').glob('*.cjs')),
    ),
  )
  files = [R.joinPath(root, 'AGENTS.md'), R.joinPath(root, 'wiki/index.md')]
  for (folder of ['.agents/skills', '.zcode/skills']) {
    R.extend(files, R.joinPath(root, folder).glob('*/SKILL.md'))
  }
  files = R.sorted(
    [
      (function* (): Generator<any> {
        for (const p of R.items(files)) {
          if (!R.nonempty(p.is_file())) continue
          yield p
        }
      })(),
    ],
    {},
  )
  return {
    team: digest(
      R.sorted(
        [
          (function* (): Generator<any> {
            for (const p of R.items(team)) {
              if (!R.nonempty(p.is_file())) continue
              yield p
            }
          })(),
        ],
        {},
      ),
    ),
    project: digest(files),
    files: R.list(R.map(R.str, files)),
  }
}

export function assign(db: any, t: any, x: any, data: any): any {
  let env: any, p: any, parent: any, pid: any, runtime: any
  if (R.nonempty(R.get(t, 'parentChat'))) {
    parent = R.next(
      (function* (): Generator<any> {
        for (const a of R.items(data)) {
          if (!R.equal(R.get(a, 'coordinatorChat'), R.at(t, 'parentChat'))) continue
          yield a
        }
      })(),
      {},
    )
    t['entryChat'] = R.get(parent, 'entryChat', R.at(t, 'parentChat'))
  } else if (R.nonempty(R.get(t, 'coordinatorChat'))) {
    t['entryChat'] = R.at(t, 'coordinatorChat')
  }
  if (!R.nonempty(R.get(x, 'projectId'))) {
    return null
  }
  pid = match(db, R.at(x, 'projectId'))
  R.ensure(R.equal(match(db, R.at(x, 'project')), pid), '项目与项目编号冲突')
  p = registry(db, pid)

  env = R.first(
    () => R.get(x, 'environment'),
    () => R.at(p, 'environment'),
  )
  runtime = environments.select(db, pid, env)
  R.update(p, { environment: env, runtime: runtime })
  R.update(t, {
    projectId: pid,
    environment: env,
    project: R.at(p, 'name'),
    policyHash: fingerprint(p),
    skillVersion: guides(R.at(p, 'root')),
    dataScope: R.str(pid) + '/item-' + R.str(R.at(t, 'item')),
    attemptCount: 0,
  })
  return null
}

export function fingerprint(p: any): any {
  return R.hashlib.sha256(R.encode(R.json.dumps(p, { sort_keys: true }))).hexdigest()
}

export function bound(db: any, t: any): any {
  let p: any

  p = registry(db, R.at(t, 'projectId'))
  if (R.nonempty(R.get(t, 'environment'))) {
    R.update(p, {
      environment: R.at(t, 'environment'),
      runtime: environments.select(db, R.at(t, 'projectId'), R.at(t, 'environment')),
    })
  }
  R.ensure(R.equal(R.at(t, 'policyHash'), fingerprint(p)), '项目配置变化，先核实原工作区和分支策略')
  return p
}
