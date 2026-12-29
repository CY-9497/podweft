import { orcaProfile } from '../host/cli'
import * as R from './runtime'

export const CMD: any = R.re.compile(
  '^\\s*"?(?:[a-z]:[\\\\/][^"]*?[\\\\/])?cmd(?:\\.exe)?"?\\s+(?:/[dsq]\\s+)*/c\\s+(.+)',
  R.union(R.re.I, R.re.S),
)
export const PS: any = R.re.compile(
  '\\$(?:[a-z_]\\w*|\\{[^}]+\\})|\\b(?:Get-Content|Select-Object|ForEach-Object|Get-ChildItem|Select-String|Where-Object|Set-Location|Get-Item|Test-Path|ConvertFrom-Json)\\b',
  R.re.I,
)
export const BRIDGE: any = R.re.compile('(?i)\\b(?:powershell|pwsh)(?:\\.exe)?\\b')
export const TIP: any =
  '同一轮出现 cmd 与 PowerShell 混用。由执行者选择合适的原生工具，禁止重复执行可能已写入的动作。'
export const LEVELS: any = ['ok', 'record', 'hint', 'lead']
export function classify(events: any): any {
  return summarize(
    Array.from(
      (function* (): Generator<any> {
        for (const [when, cmd, code] of R.items(events)) {
          if (!R.nonempty(mismatch(cmd, code))) continue
          yield when
        }
      })(),
    ),
  )
}

export function mismatch(cmd: any, code: any): any {
  let m: any
  m = R.has([1, 255, 9009], code) && R.isKind(cmd, 'str') ? CMD.match(cmd) : null
  return R.bool(
    R.chain(
      () => m,
      () => !R.nonempty(BRIDGE.search(R.at(m, 1))),
      () => PS.search(R.at(m, 1)),
    ),
  )
}

export function summarize(samples: any): any {
  let batches: any, first: any, level: any, repeats: any, result: any, when: any
  batches = []
  for (when of R.items(
    R.sorted(
      [
        (function* (): Generator<any> {
          for (const t of R.items(samples)) {
            if (!R.isKind(t, 'number')) continue
            yield t
          }
        })(),
      ],
      {},
    ),
  )) {
    if (!R.nonempty(batches) || R.subtract(when, batches.at(-1)) > 2000) {
      batches.push(when)
    }
  }
  first = R.next(
    (function* (): Generator<any> {
      for (const [i, v] of R.items(R.enumerate(batches))) {
        if (!(i >= 2 && R.subtract(v, R.at(batches, i - 2)) <= 300000)) continue
        yield v
      }
    })(),
    null,
  )
  repeats = R.any(
    (function* (): Generator<any> {
      for (const [a, b] of R.items(R.zip(batches, batches.slice(1)))) {
        yield R.subtract(b, a) <= 300000
      }
    })(),
  )
  level = first !== null ? 'lead' : R.nonempty(repeats) ? 'hint' : R.nonempty(batches) ? 'record' : 'ok'
  result = { level: level, batches: R.len(batches), errors: R.len(samples) }
  if (first !== null) {
    result['firstAlert'] = R.dt.datetime.fromtimestamp(Number(first) / 1000, R.dt.timezone.utc).isoformat()
  }
  return result
}

export function category(cmd: any, code: any, head: any): any {
  let family: any, kind: any, runner: any
  if (R.nonempty(mismatch(cmd, code))) {
    return ['interpreter', 'interpreter']
  }
  if (
    code === 1 &&
    R.nonempty(R.re.search('(?i)(?:^|\\W)(?:rg(?:\\.exe)?\\s|git\\s+(?:diff|grep)\\s)', cmd)) &&
    !R.nonempty(R.strip(head))
  ) {
    return [null, null]
  }
  runner = R.re.search(
    '(?i)(?:^|[\\s;&|\\"\'])(?:node(?:\\.exe)?(?:\\s+|[\'"]\\s+)|(?:npx|pnpm|bun)\\s+(?:exec\\s+)?playwright\\s+test\\b)',
    cmd,
  )
  family = R.nonempty(runner) && !R.nonempty(R.re.search('(?i)regex parse error', head)) ? 'test' : 'shell'
  if (R.nonempty(R.re.search('(?i)timeout|timed out|超时', head))) {
    kind = 'timeout'
  } else if (
    R.nonempty(R.re.search('(?i)AssertionError|ERR_ASSERTION|Scenario failed:\\s*assertion', head))
  ) {
    kind = 'assertion'
  } else if (
    R.nonempty(
      R.re.search(
        '(?i)SyntaxError|ReferenceError|TypeError|ParserError|script-error|regex parse error|parse error',
        head,
      ),
    )
  ) {
    kind = 'script'
  } else if (R.nonempty(R.re.search('(?i)strict mode violation|selector|not a valid selector', head))) {
    kind = 'locator'
  } else if (R.nonempty(R.re.search('(?i)Cannot find module|browser executable|failed to launch', head))) {
    kind = 'environment'
  } else {
    kind = 'unclassified'
  }
  return [family === 'test' ? family : kind, kind]
}

export const BUILD: any = R.re.compile(
  '(?ix)(?:^|[\\s\\\\/\'";&|])\n    (?P<tool>mvnw?(?:\\.cmd)?|\\$(?:maven|mvn)|(?:pnpm|npm|bun|yarn)(?:\\.cmd)?|gradlew?(?:\\.bat)?|dotnet)\n    [\\\\\'"]*\\s+(?P<args>[^\\r\\n;|>]+)',
)
export const GOAL: any = R.re.compile(
  '(?i)(?:^|\\s)(?:clean|test|verify|package|install|compile|build|typecheck)(?:\\s|$)',
)
// Group a build invocation, retaining project, flags, filters and selected tests.
export function build_key(cmd: any): any {
  let args: any, binding: any, match: any, tool: any

  if (!R.isKind(cmd, 'str')) {
    return null
  }
  for (match of R.items(BUILD.finditer(cmd))) {
    tool = R.removesuffix(R.removesuffix(R.lower(R.at(match, 'tool')), '.cmd'), '.bat')
    args = R.strip(R.strip(R.at(match, 'args')), '\'"')
    args = R.strip(R.re.sub('\\s+(?:\\d|\\*|&{1,2})$', '', args), '\'" ')
    if (!R.nonempty(GOAL.search(args))) {
      continue
    }
    if (R.nonempty(R.startswith(tool, '$'))) {
      binding = tool.slice(1)
      if (
        !R.nonempty(
          R.re.search(
            '(?i)\\$' + binding + '\\s*=[^;\\r\\n]*\\bmvnw?(?:\\.cmd)?\\b',
            cmd.slice(0, match.start()),
          ),
        )
      ) {
        continue
      }
      tool = 'mvn'
    }
    return [tool, args]
  }
  return null
}

export const COST_TIP: any =
  '同一耗时构建或测试在本次派工重复至少三次，合计至少两分钟。核对中间改动和新假设，优先定向检查。保留项目规定的完整验证。'
export function aggregate(rows: any): any {
  let best: any,
    calls: any,
    cmd: any,
    costly: any,
    count: any,
    duration: any,
    failed: any,
    family: any,
    groups: any,
    head: any,
    key: any,
    kind: any,
    matches: any,
    ms: any,
    out: any,
    rc: any,
    samples: any,
    state: any,
    summaries: any,
    top: any,
    unknown: any,
    when: any

  groups = R.Counter()
  samples = R.defaultdict(R.list)
  failed = duration = unknown = calls = 0
  costly = R.defaultdict(R.list)
  for ([when, cmd, rc, ms, head, state] of R.items(rows)) {
    if (R.isKind(ms, 'number') && ms >= 20000 && !R.has(['running', 'cancelled', 'canceled'], state)) {
      key = build_key(cmd)
      if (R.nonempty(key)) {
        R.at(costly, key).push(ms)
      }
    }
    calls = calls + 1
    if (R.has(['running', 'cancelled', 'canceled'], state) || (R.has([0, null], rc) && state !== 'failed')) {
      continue
    }
    failed = failed + 1
    if (R.isKind(ms, 'number') && ms > 0) {
      duration = R.plus(duration, ms)
    } else {
      unknown = unknown + 1
    }
    ;[family, kind] = category(
      R.first(
        () => cmd,
        () => '',
      ),
      rc,
      R.first(
        () => head,
        () => '',
      ),
    )
    if (!R.nonempty(family)) {
      continue
    }
    groups[kind] = R.at(groups, kind) + 1
    if (family !== 'unclassified') {
      R.at(samples, family).push(when)
    }
  }
  summaries = R.record(
    (function* (): Generator<any> {
      for (const [key, values] of R.items(R.entries(samples))) {
        yield [key, summarize(values)]
      }
    })(),
  )
  best = R.max([summaries], {
    key: (k: any) => [R.index(LEVELS, R.at(R.at(summaries, k), 'level')), R.at(R.at(summaries, k), 'errors')],
    default: null,
  })
  top = R.get(summaries, best, summarize([]))
  out = {
    ...top,
    family: best,
    groups: { ...groups },
    calls: calls,
    failedCalls: failed,
    knownFailedMs: duration,
    unknownDuration: unknown,
  }
  matches = Array.from(
    (function* (): Generator<any> {
      for (const v of R.items(R.values(costly))) {
        if (!(R.len(v) >= 3 && R.sum(v) >= 120000)) continue
        yield [R.len(v), R.sum(v)]
      }
    })(),
  )
  if (R.nonempty(matches)) {
    ;[count, duration] = R.max([matches], {})
    out['repeatedBuild'] = { count: count, ms: duration }
  }
  return out
}

export function advice(stats: any): any {
  if (R.get(stats, 'family', 'interpreter') === 'interpreter') {
    return TIP
  }
  if (R.get(stats, 'family') === 'test') {
    return '同一轮多批测试工具失败。先定位失败组、页面实际状态和首个异常。仅定向复测，保留原断言，最终同版回归。'
  }
  return '同类异常重复出现。核对首错和实际环境，先验证最小步骤，不重放不确定的写入。'
}

export function probe(chat: any, since: any, until: any = null, path: any = null): any {
  let con: any, filename: any, hi: any, lo: any, rows: any
  if (!R.nonempty(chat) || !R.nonempty(since)) {
    return null
  }
  chat = R.removeprefix(chat, 'orca_session_id:')
  try {
    function ms(stamp: any): any {
      return R.int(R.dt.datetime.fromisoformat(stamp).timestamp() * 1000)
    }

    lo = ms(since)
    hi = R.nonempty(until) ? ms(until) + 999 : 2 ** 62
    filename = R.first(
      () => path,
      () => R.joinPath(R.Path(orcaProfile()), 'agent-session-domain.db'),
    )
    {
      const _scope = R.scope(
        R.contextlib.closing(
          R.sqlite3.connect(filename.resolve().as_uri() + '?mode=ro', { uri: true, timeout: 0.12 }),
        ),
      )
      con = _scope.value
      let _success = true
      try {
        con.execute('PRAGMA query_only=ON')
        rows = con.execute(
          "SELECT json_extract(payload_json,'$.observedAt'),\n                 CASE WHEN json_extract(payload_json,'$.body.exitCode')!=0 OR json_extract(payload_json,'$.body.state')='failed' OR json_extract(payload_json,'$.body.durationMs')>=20000\n                   THEN json_extract(payload_json,'$.body.input.command') END,\n                 json_extract(payload_json,'$.body.exitCode'),json_extract(payload_json,'$.body.durationMs'),\n                 substr(json_extract(payload_json,'$.body.output.head'),1,512),json_extract(payload_json,'$.body.state')\n                 FROM journal_items WHERE session_id=? AND kind='tool-call' AND hidden=0 AND json_valid(payload_json)\n                 AND json_extract(payload_json,'$.observedAt') BETWEEN ? AND ?",
          [chat, lo, hi],
        )
        return aggregate(rows)
      } catch (error) {
        _success = false
        throw error
      } finally {
        _scope.finish(_success)
      }
    }
  } catch (_caught: any) {
    if (_caught instanceof R.Exit) throw _caught
    return null
  }
  return null
}

export function progress_hint(job: any, now: any = null): any {
  let elapsed: any
  if (!R.nonempty(R.get(job, 'ref')) || !R.nonempty(R.get(job, 'progressAt'))) {
    return null
  }
  elapsed = R.subtract(
    R.first(
      () => now,
      () => R.dt.datetime.now(R.dt.timezone.utc),
    ),
    R.dt.datetime.fromisoformat(R.at(job, 'progressAt')),
  )
  if (
    R.has(['前端工程师', '后端工程师'], R.get(job, 'role')) &&
    (R.nonempty(R.get(job, 'jointCheck')) || R.nonempty(R.get(job, 'development')))
  ) {
    if (R.total_seconds(elapsed) >= 900) {
      return {
        minutes: R.int(Math.floor(R.total_seconds(elapsed) / 60)),
        advice:
          '开发或联调十五分钟未更新。核实已有差异、定向结果或具体阻塞，长构建按实际进度判断，无须重派。',
      }
    }
  }
  if (R.get(job, 'role') === '测试工程师' && R.total_seconds(elapsed) >= 300) {
    return {
      minutes: R.int(Math.floor(R.total_seconds(elapsed) / 60)),
      advice: '超过五分钟没有新检查点。核实主路径进展和阻塞，不重复派工、不自动中断。',
    }
  }
  return null
}

// Signal only on severity changes within an assignment. No scheduled work.
export function observe(job: any): any {
  let cost: any, prev: any, stats: any

  stats = probe(R.get(job, 'chat'), R.get(job, 'since'))
  if (!R.nonempty(stats)) {
    return null
  }
  cost = null
  if (
    R.nonempty(R.get(stats, 'repeatedBuild')) &&
    R.nonempty(R.get(job, 'development')) &&
    !R.nonempty(R.get(job, 'costHint'))
  ) {
    cost = job['costHint'] = { role: R.at(job, 'role'), advice: COST_TIP, ...R.at(stats, 'repeatedBuild') }
  }
  if (!R.nonempty(R.at(stats, 'errors'))) {
    return cost
  }
  prev = R.get(R.get(job, 'shellHealth', {}), 'level', 'ok')
  job['shellHealth'] = stats
  if (R.has(['hint', 'lead'], R.at(stats, 'level')) && !R.equal(R.at(stats, 'level'), prev)) {
    return { role: R.get(job, 'role'), advice: advice(stats), ...stats }
  }
  return cost
}

export function report(db: any, t: any): any {
  let chat: any, evt: any, job: any, pending: any, raw: any, run: any, runs: any, ts: any, x: any
  pending = {}
  runs = []
  for ([ts, raw] of R.items(
    db.execute(
      "SELECT ts,data FROM events WHERE item=? AND\n            json_extract(data,'$.op') in ('reserve','attach','release') ORDER BY rowid",
      [R.at(t, 'item')],
    ),
  )) {
    evt = R.json.loads(raw)
    job = R.at(evt, 'job')
    if (R.at(evt, 'op') === 'reserve') {
      pending[job] = { role: R.get(evt, 'role'), since: ts }
    } else if (R.at(evt, 'op') === 'attach' && R.has(pending, job)) {
      R.update(R.at(pending, job), { chat: R.get(evt, 'chat'), ref: R.get(evt, 'ref') })
    } else if (R.at(evt, 'op') === 'release' && R.has(pending, job)) {
      x = R.pop(pending, job)
      if (R.nonempty(R.get(x, 'ref')) && R.equal(R.get(x, 'ref'), R.get(evt, 'ref'))) {
        runs.push({ ...x, until: ts })
      }
    }
  }
  R.extend(
    runs,
    (function* (): Generator<any> {
      for (const q of R.items(R.values(pending))) {
        if (!R.nonempty(R.get(q, 'ref'))) continue
        yield q
      }
    })(),
  )
  for (run of R.items(runs)) {
    chat = R.pop(run, 'chat', null)
    run['signal'] = probe(
      R.nonempty(chat) ? R.removeprefix(chat, 'orca_session_id:') : null,
      R.at(run, 'since'),
      R.get(run, 'until'),
    )
    R.pop(run, 'ref', null)
  }
  return {
    item: R.at(t, 'item'),
    attempts: runs,
    coverage: R.sum(
      (function* (): Generator<any> {
        for (const r of R.items(runs)) {
          yield R.at(r, 'signal') !== null
        }
      })(),
    ),
    timing:
      '按派工统计各类失败。batches 与 errors 对应最高级别一组，knownFailedMs 是有记录的失败调用耗时总和，不是可节省的墙钟时间。',
  }
}
