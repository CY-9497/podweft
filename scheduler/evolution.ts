import * as R from './runtime'
import * as approval from './approval'
import * as projects from './projects'
import * as rd from './rd'
import * as routing_policy from './routing_policy'

export const COLUMNS: any = ['summary', 'decisions', 'implementation', 'risks', 'nextSteps', 'module']
export const REF: any = R.re.compile('(?:事项|关联|续|源自|基于|前单)\\s*#\\s*(\\d+)')
export const DOC: any = R.re.compile('[\\w.-]{4,}\\.(?:md|docx|pdf|html|xlsx)\\b', R.re.I)
export const SENSITIVE: any = R.re.compile(
  '(?i)bearer\\s+|(?:密码|密钥|口令|password|passwd|cookie|token|authorization|secret|api[_-]?key)\\s*[:=：]|sk-[\\w-]{12}|://[^/\\s]*@|https?://\\S+\\?',
)
export const IDENTITY: any = R.re.compile(
  '(?i)\\b(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:msg|run|ctx)_[\\w-]+)\\b',
)
export function clean(s: any, size: any = 400): any {
  s = R.join(
    ' ',
    R.split(
      R.str(
        R.first(
          () => s,
          () => '',
        ),
      ),
    ),
  )
  if (R.nonempty(SENSITIVE.search(s))) {
    return '敏感字段已省略'
  }
  s = IDENTITY.sub('', s)
  return R.re.sub('(?i)[a-z]:[\\\\/](?:[^\\s,，;；]+[\\\\/])+([^\\\\/\\s,，;；]+)', '\\1', s).slice(0, size)
}

export function extra(x: any): any {
  let data: any, f: any, k: any, p: any, v: any
  data = R.get(x, 'deliverySummary', {})
  projects.require(
    R.isKind(data, 'dict') && R.within(R.set(data), R.union(R.set(COLUMNS), new Set<any>(['files']))),
    '交付摘要字段无效',
  )
  for ([k, v] of R.items(R.entries(data))) {
    if (k === 'files') {
      projects.require(R.isKind(v, 'list') && R.len(v) <= 16, '只交关键文件')
      for (f of R.items(v)) {
        routing_policy.safe(f, 240)
        p = R.PureWindowsPath(f)
        projects.require(
          !R.nonempty(p.anchor) && !R.has(p.parts, '..') && !R.nonempty(SENSITIVE.search(f)),
          '交付文件请写仓库相对路径',
        )
      }
    } else {
      routing_policy.safe(v, 480)
      projects.require(
        !R.nonempty(SENSITIVE.search(v)) && !R.nonempty(IDENTITY.search(v)),
        '摘要不写登录信息或会话标识',
      )
    }
  }
  return data
}

export function references(t: any): any {
  let parents: any, s: any
  parents = R.nonempty(R.get(t, 'relatedItem')) ? new Set<any>([R.at(t, 'relatedItem')]) : R.set()
  for (s of [R.get(t, 'title', ''), ...R.items(R.values(R.get(R.get(t, 'strategy', {}), 'materials', {})))]) {
    R.update(
      parents,
      (function* (): Generator<any> {
        for (const n of R.items(REF.findall(s))) {
          yield R.int(n)
        }
      })(),
    )
  }
  return R.sorted(
    [
      (function* (): Generator<any> {
        for (const n of R.items(parents)) {
          if (!(R.isKind(n, 'int') && 0 < n && n < R.at(t, 'item'))) continue
          yield n
        }
      })(),
    ],
    {},
  )
}

export function key(n: any, v: any): any {
  return 'delivery:' + R.str(n) + ':' + R.str(v)
}

// Store only the finished version; a new iteration can clear current evidence.
export function record(db: any, t: any, x: any, ts: any, legacy: any = false): any {
  let build: any,
    checks: any,
    current: any,
    data: any,
    docs: any,
    files: any,
    k: any,
    lines: any,
    n: any,
    row: any,
    state: any,
    summary: any,
    v: any

  n = R.at(t, 'item')
  v = R.first(
    () => R.get(x, 'version'),
    () => R.at(t, 'version'),
  )
  if (!R.nonempty(R.get(t, 'projectId')) || R.nonempty(projects.get(db, key(n, v)))) {
    return null
  }
  current = R.equal(R.get(t, 'version'), v)
  build = R.nonempty(current) ? R.get(t, 'build', {}) : {}
  data = !R.nonempty(legacy) ? extra(x) : {}
  state = R.first(
    () => R.get(x, 'result'),
    () => (R.get(x, 'op') === 'cancel' ? 'CANCELED' : 'UNVERIFIED'),
  )
  summary = clean(
    R.first(
      () => R.get(data, 'summary'),
      () => R.get(x, 'evidence'),
      () => R.get(x, 'note'),
    ),
    480,
  )
  checks = R.get(x, 'observations', {})
  lines = Array.from(
    (function* (): Generator<any> {
      for (const [k, rec] of R.items(R.entries(checks))) {
        if (!R.isKind(rec, 'dict')) continue
        yield clean(
          R.str(k) +
            ' · ' +
            R.str(
              R.join(
                ', ',
                (function* (): Generator<any> {
                  for (const v of R.items(R.values(rec))) {
                    yield R.str(v)
                  }
                })(),
              ),
            ),
          230,
        )
      }
    })(),
  )
  docs = R.list(R.unique(DOC.findall(summary)))
  row = {
    item: n,
    version: v,
    projectId: R.at(t, 'projectId'),
    title: clean(R.at(t, 'title'), 150),
    at: ts,
    related: references(t),
    result: state,
    summary: summary,
    conditions: lines,
    scope: Array.from(
      (function* (): Generator<any> {
        for (const a of R.items(R.nonempty(current) ? R.get(t, 'criteria', []) : R.get(x, 'passed', []))) {
          yield clean(a, 130)
        }
      })(),
    ),
    mode: R.nonempty(current) ? R.get(t, 'mode') : null,
    verification: R.nonempty(current) ? R.get(R.get(t, 'verification', {}), 'kind') : null,
    head: R.get(build, 'head'),
    environment: R.get(build, 'environment'),
    validation: R.get(build, 'validation'),
    candidate: clean(R.get(x, 'candidate'), 96),
    module: clean(R.get(t, 'topic'), 96),
    legacy: legacy,
  }
  for (k of R.items(COLUMNS)) {
    if (R.has(data, k)) {
      row[k] = clean(R.at(data, k), 480)
    }
  }
  files = R.first(
    () => R.get(data, 'files', []),
    () => (R.has(build, 'document') ? [R.at(R.at(build, 'document'), 'file')] : docs),
  )
  row['files'] = Array.from(
    (function* (): Generator<any> {
      for (const f of R.items(files)) {
        yield clean(f, 240)
      }
    })(),
  )
  if (R.nonempty(R.get(build, 'document'))) {
    row['documentHash'] = R.at(R.at(build, 'document'), 'digest')
  }
  if (R.nonempty(R.get(build, 'runtimeDigest'))) {
    row['runtimeDigest'] = R.at(build, 'runtimeDigest')
  }
  projects.put(db, key(n, v), row)
  return null
}

// Backfill exact observed outcomes, never synthesize PASS from a closed card.
export function index_prior(db: any): any {
  let data: any, n: any, t: any, tickets: any, ts: any, x: any

  tickets = projects.tickets(db)
  for ([n, ts, data] of R.items(
    db.execute(
      "SELECT item,ts,data FROM events WHERE json_extract(data,'$.op') IN ('verdict','cancel','release') ORDER BY rowid",
    ),
  )) {
    x = R.json.loads(data)
    if (!R.has(tickets, n)) {
      continue
    }
    t = R.at(tickets, n)
    if (R.at(x, 'op') === 'release' && !R.nonempty(R.get(x, 'externalClosure'))) {
      continue
    }
    if (
      R.at(x, 'op') === 'verdict' &&
      R.get(x, 'result') !== 'PASS' &&
      !(
        R.get(x, 'result') === 'FAIL' &&
        R.nonempty(R.get(t, 'reportedFailures')) &&
        R.equal(R.at(t, 'version'), R.get(x, 'version'))
      )
    ) {
      continue
    }
    record(db, t, x, ts, true)
  }
  return null
}

export function versions(db: any, n: any): any {
  return R.sorted(
    [
      (function* (): Generator<any> {
        for (const r of R.items(
          db.execute('SELECT data FROM config WHERE name LIKE ?', ['delivery:' + R.str(R.int(n)) + ':%']),
        )) {
          yield R.json.loads(R.at(r, 0))
        }
      })(),
    ],
    { key: (a: any) => R.at(a, 'version') },
  )
}

export function brief(db: any, n: any): any {
  let a: any, v: any
  v = versions(db, n)
  if (!R.nonempty(v)) {
    return {}
  }
  a = v.at(-1)
  return R.record(
    (function* (): Generator<any> {
      for (const k of [
        'item',
        'version',
        'result',
        'module',
        'mode',
        'head',
        'environment',
        'summary',
        'decisions',
        'risks',
        'implementation',
        'files',
        'nextSteps',
      ]) {
        if (!R.nonempty(R.get(a, k))) continue
        yield [k, R.at(a, k)]
      }
    })(),
  )
}

export function terms(s: any): any {
  let phrase: any, text: any, words: any
  text = R.casefold(R.str(s))
  words = R.set(R.re.findall('[a-z][a-z0-9_-]{2,}', text))
  for (phrase of R.items(R.re.findall('[一-鿿]{2,}', text))) {
    R.update(
      words,
      (function* (): Generator<any> {
        for (const i of R.items(R.range(R.len(phrase) - 1))) {
          yield phrase.slice(i, i + 2)
        }
      })(),
    )
  }
  return words
}

// Rank same-project continuity clues, never merge on similarity alone.
export function candidates(db: any, pid: any, x: any): any {
  let cited: any,
    common: any,
    files: any,
    linked: any,
    n: any,
    needles: any,
    old: any,
    query: any,
    reason: any,
    results: any,
    t: any,
    title: any,
    topic: any

  title = R.get(x, 'title', '')
  query = R.join(' ', [
    title,
    R.get(x, 'topic', ''),
    ...R.items(R.values(R.get(x, 'materials', {}))),
    R.get(x, 'brief', ''),
  ])
  files = new Set<any>(
    (function* (): Generator<any> {
      for (const f of R.items(DOC.findall(query))) {
        yield R.casefold(f)
      }
    })(),
  )
  cited = R.set(
    (function* (): Generator<any> {
      for (const n of R.items(REF.findall(query))) {
        yield R.int(n)
      }
    })(),
  )
  needles = terms(
    R.first(
      () => R.get(x, 'topic'),
      () => title,
    ),
  )
  results = []
  for (t of Object.values(projects.tickets(db))) {
    n = t.item
    if (!R.equal(R.get(t, 'projectId'), pid)) {
      continue
    }
    old = brief(db, n)
    linked = R.any(
      (function* (): Generator<any> {
        for (const k of R.items(R.get(old, 'files', []))) {
          yield R.has(files, R.casefold(R.PureWindowsPath(k).name))
        }
      })(),
    )
    common = R.intersect(
      terms(R.plus(R.plus(R.at(t, 'title') + ' ', R.get(t, 'topic', '')) + ' ', R.get(old, 'module', ''))),
      needles,
    )
    topic = R.bool(
      R.chain(
        () => R.get(x, 'topic'),
        () => R.equal(R.at(x, 'topic'), R.get(t, 'topic')),
      ),
    )
    if (
      !(
        R.nonempty(topic) ||
        R.nonempty(linked) ||
        R.has(cited, n) ||
        R.len(common) >= 3 ||
        R.any(
          (function* (): Generator<any> {
            for (const s of R.items(common)) {
              yield R.len(s) > 4
            }
          })(),
        )
      )
    ) {
      continue
    }
    reason = R.has(cited, n)
      ? '明确引用'
      : R.nonempty(linked)
        ? '同一交付文件'
        : R.nonempty(topic)
          ? '同主题'
          : '内容相近'
    results.push({
      item: n,
      version: R.at(t, 'version'),
      title: clean(R.at(t, 'title'), 130),
      stage: R.at(t, 'stage'),
      reason: reason,
      score: R.plus(
        R.plus(R.plus(100 * Number(R.has(cited, n)), 90 * linked), 70 * topic),
        R.min([R.len(common), 40], {}),
      ),
    })
  }
  return R.sorted([results], { key: (a: any) => [-R.at(a, 'score'), -R.at(a, 'item')] })
}

export function link(db: any, t: any, x: any): any {
  let other: any
  if (R.has(x, 'topic')) {
    t['topic'] = routing_policy.safe(R.at(x, 'topic'), 96)
  }
  if (R.nonempty(R.get(x, 'relatedItem'))) {
    other = R.get(projects.tickets(db), R.at(x, 'relatedItem'))
    projects.require(
      R.nonempty(other) &&
        R.equal(R.get(other, 'projectId'), R.get(t, 'projectId')) &&
        R.at(other, 'item') < R.at(t, 'item'),
      '只关联本项目既有事项',
    )
    t['relatedItem'] = R.at(other, 'item')
  }
  if (R.nonempty(R.get(x, 'independentRequired'))) {
    t['independentRequired'] = true
  }
  return null
}

export function carry(db: any, t: any): any {
  let delivery: any, n: any, row: any
  if (!R.nonempty(R.get(t, 'projectId'))) {
    return {}
  }
  for (n of [R.at(t, 'item'), ...R.items(R.reversed(references(t)))]) {
    if (!R.equal(n, R.at(t, 'item'))) {
      row = db.execute("SELECT json_extract(data,'$.projectId') FROM tickets WHERE id=?", [n]).fetchone()
      if (!R.nonempty(row) || !R.equal(R.at(row, 0), R.at(t, 'projectId'))) {
        continue
      }
    }
    delivery = brief(db, n)
    if (
      R.nonempty(delivery) &&
      (!R.equal(n, R.at(t, 'item')) || R.at(delivery, 'version') < R.at(t, 'version'))
    ) {
      return delivery
    }
  }
  return {}
}

// Return a continuity decision. Only the original coordinator may reopen the ticket.
export function decide(db: any, pid: any, x: any, live: any, caller: any): any {
  let choices: any, exact: any, n: any, t: any, target: any

  projects.require(
    R.has([null, 'continue', 'independent', 'linked'], R.get(x, 'relation')),
    '关系须为 continue、independent 或 linked',
  )
  if (R.get(x, 'workType') === 'maintenance') {
    n = R.get(x, 'relatedItem')
    if (!R.nonempty(n)) {
      return null
    }
    projects.require(
      R.equal(R.get(R.get(projects.tickets(db), n, {}), 'projectId'), pid) && R.nonempty(pid),
      '维护原事项项目不匹配',
    )
    return { link: n }
  }
  if (R.get(x, 'relation') === 'independent') {
    return null
  }
  n = R.get(x, 'relatedItem')
  if (n === null) {
    if (R.nonempty(R.get(x, 'smallBatch')) && !R.nonempty(R.get(x, 'relation'))) {
      return null
    }
    choices = candidates(db, pid, x)
    exact = Array.from(
      (function* (): Generator<any> {
        for (const a of R.items(choices)) {
          if (!R.has(['明确引用', '同一交付文件', '同主题'], R.at(a, 'reason'))) continue
          yield a
        }
      })(),
    )
    if (
      R.len(exact) === 1 &&
      !R.has(['linked'], R.get(x, 'relation')) &&
      (R.get(x, 'relation') === 'continue' ||
        (R.has(['research', 'amend'], R.get(x, 'workType')) && R.at(R.at(exact, 0), 'reason') !== '同主题'))
    ) {
      n = R.at(R.at(exact, 0), 'item')
    } else if (R.nonempty(choices)) {
      return { checkRelated: choices }
    } else {
      projects.require(!R.nonempty(R.get(x, 'relation')), '未定位原单，请先核实项目与事项')
      return null
    }
  }
  t = R.get(projects.tickets(db), n)
  projects.require(
    R.nonempty(t) && R.equal(R.get(t, 'projectId'), pid) && R.nonempty(pid),
    '核实关联单及项目',
  )
  target = R.get(t, 'coordinatorChat')
  if (
    R.get(x, 'relation') === 'linked' ||
    R.at(t, 'stage') === 'canceled' ||
    (live !== null && !R.has(live, target))
  ) {
    if (!R.has(['done', 'canceled'], R.at(t, 'stage')) && R.get(x, 'relation') !== 'linked') {
      return { recover: n, stage: R.at(t, 'stage') }
    }
    return { link: n }
  }
  if (
    R.get(x, 'relation') === null &&
    R.nonempty(R.get(x, 'relatedItem')) &&
    !R.has(['research', 'amend'], R.get(x, 'workType'))
  ) {
    return { checkRelated: [{ item: n, stage: R.at(t, 'stage'), title: R.at(t, 'title') }] }
  }
  if (
    R.has(['paused', 'blocked', 'decision'], R.at(t, 'stage')) ||
    R.nonempty(R.get(t, 'approval')) ||
    R.nonempty(R.get(t, 'checkStop')) ||
    R.nonempty(R.get(t, 'recoveryLimit'))
  ) {
    return { hold: n, stage: R.at(t, 'stage') }
  }
  if (!R.nonempty(target)) {
    return { checkRelated: [{ item: n, stage: R.at(t, 'stage') }] }
  }
  return {
    continueItem: n,
    coordinatorChat: target,
    version: R.at(t, 'version'),
    stage: R.at(t, 'stage'),
    action: R.equal(caller, target) ? 'here' : R.at(t, 'stage') === 'done' ? 'reopen' : 'follow',
  }
}

export function reopen(t: any, x: any): any {
  let field: any, name: any, old: any, opts: any
  if (R.has(x, 'criteria')) {
    t['criteria'] = rd.names(x, 'criteria')
    for (name of ['touches', 'checks', 'sourceImpact', 'jointReasons', 'assessment', 'comparison']) {
      R.pop(t, name, null)
    }
    t['checks'] = {}
  }
  if (R.has(x, 'workType') || R.has(x, 'materials') || R.has(x, 'exposure')) {
    t['strategy'] = routing_policy.route({
      ...routing_policy.options(R.get(t, 'strategy', {})),
      ...routing_policy.options(x),
    })
  }
  if (R.nonempty(R.get(t, 'projectId')) && (R.has(x, 'size') || R.has(x, 'reviewMode'))) {
    old = R.get(t, 'review', {})
    opts = {
      ...x,
      size: R.get(x, 'size', R.get(old, 'size', 'M')),
      hasUI: R.get(x, 'hasUI', R.get(old, 'hasUI', true)),
      requiredSteps: R.list(R.unique(R.plus(R.get(old, 'required', []), R.get(x, 'requiredSteps', [])))),
    }
    t['review'] = approval.policy(opts)
  }
  if (R.nonempty(R.get(x, 'independentRequired'))) {
    t['independentRequired'] = true
  }
  if (
    R.get(t, 'mode') === 'delivery' &&
    !R.has(x, 'workType') &&
    R.get(R.get(t, 'strategy', {}), 'workType') === 'research'
  ) {
    t['strategy'] = routing_policy.route({ ...R.at(t, 'strategy'), workType: 'delivery' })
  }
  for (field of ['externalClosure', 'build', 'lastStep', 'waitingGrant']) {
    R.pop(t, field, null)
  }
  return null
}
