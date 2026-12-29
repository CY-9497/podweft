import * as R from './runtime'
import * as retry from './followup'
import * as delivery from './delivery'
import * as evolution from './evolution'
import * as handoff from './handoff'
import * as projects from './projects'
import * as rd from './rd'
import * as routing_policy from './routing_policy'
import * as schedule from './schedule'

export function required(t: any): any {
  return R.bool(
    R.chain(
      () => R.get(R.get(t, 'build', {}), 'caseDesign'),
      () => !R.nonempty(R.get(t, 'verification')),
    ),
  )
}

export function valid(t: any): any {
  let plan: any
  plan = R.get(t, 'casePlan', {})
  return R.bool(
    R.chain(
      () => plan,
      () => R.equal(R.at(plan, 'version'), R.at(t, 'version')),
      () => R.equal(R.at(plan, 'candidate'), R.at(t, 'candidate')),
      () => R.equal(R.set(R.at(plan, 'steps')), R.set(R.at(t, 'cases'))),
    ),
  )
}

export function cell(text: any): any {
  return R.replace(
    R.replace(R.replace(R.html.escape(R.str(text), { quote: false }), '|', '&#124;'), '\r', ''),
    '\n',
    '<br>',
  )
}

export function slug(value: any): any {
  let s: any

  s = R.first(
    () => R.strip(R.re.sub('[^\\w-]+', '-', R.str(value)), '-').slice(0, 42),
    () => 'case',
  )
  return R.plus(
    s + '-',
    R.hashlib
      .sha256(R.encode(R.str(value)))
      .hexdigest()
      .slice(0, 10),
  )
}

export function location(db: any, t: any, module: any, feature: any): any {
  let folder: any, name: any, rel: any, root: any
  for (name of [module, feature]) {
    projects.require(
      R.isKind(name, 'str') &&
        R.nonempty(R.re.fullmatch('[\\w-]{1,64}', name)) &&
        !R.nonempty(R.Path(name).is_reserved()),
      'module 和 feature 用业务模块和功能名，如 catalog、filters',
    )
  }
  root = R.Path(R.at(projects.bound(db, t), 'root')).resolve({ strict: true })
  rel = R.joinPath(R.joinPath(R.joinPath(R.Path('docs'), module), 'testing'), feature)
  folder = R.joinPath(root, rel)
  projects.require(R.equal(folder.resolve(), folder), '文档路径有重定向，核实项目')
  if (
    R.nonempty(delivery.git(root, 'ls-files', '--', rel.as_posix())) ||
    !R.nonempty(
      delivery.gitWithStatus(root, ['check-ignore', '--', R.joinPath(rel, 'cases.md').as_posix()], [0, 1]),
    ) ||
    !R.nonempty(
      delivery.gitWithStatus(
        root,
        ['check-ignore', '--', R.joinPath(rel, 'runs/example.md').as_posix()],
        [0, 1],
      ),
    )
  ) {
    folder = R.joinPath(
      R.joinPath(R.joinPath(projects.home(db).resolve(), 'projects'), R.at(t, 'projectId')),
      rel,
    )
  }
  projects.require(R.equal(folder.resolve(), folder), '用例路径有重定向')
  return folder
}

export function save(path: any, old: any, data: any): any {
  let f: any, tmp: any
  projects.require(R.equal(path.resolve(), path) && !R.nonempty(path.is_symlink()), '不写入重定向文档')
  if (R.equal(data, old)) {
    return null
  }
  path.parent.mkdir({ parents: true, exist_ok: true })
  {
    const _scope = R.scope(R.tempfile.NamedTemporaryFile({ dir: path.parent, delete: false }))
    f = _scope.value
    let _success = true
    try {
      tmp = R.Path(f.name)
      f.write(data)
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  try {
    if (old === null) {
      R.os.link(tmp, path)
    } else {
      projects.require(R.equal(path.read_bytes(), old), '文档已被其他操作更新，重新核对')
      R.os.replace(tmp, path)
    }
  } finally {
    tmp.unlink({ missing_ok: true })
  }
  return null
}

export function table(row: any): any {
  return '| ' + R.join(' | ', R.map(cell, row)) + ' |'
}

// Read only the selected definitions from the requested project and prior candidate.
export function selected(db: any, t: any, request: any): any {
  let ac: any,
    _case: any,
    cases: any,
    k: any,
    mapping: any,
    original: any,
    p: any,
    path: any,
    row: any,
    src: any,
    step: any,
    steps: any,
    text: any

  src = R.get(request, 'fromItem')
  mapping = R.get(request, 'select')
  projects.require(
    R.isKind(src, 'int') && R.isKind(mapping, 'dict') && R.nonempty(mapping),
    '按 fromItem 和 select 指定用例编号到本次验收项的映射',
  )
  row = db
    .execute("SELECT data FROM tickets WHERE id=? AND\n        json_extract(data,'$.projectId')=?", [
      src,
      R.at(t, 'projectId'),
    ])
    .fetchone()
  projects.require(R.nonempty(row), '用例来源须为本项目已有事项')

  original = R.json.loads(R.at(row, 0))
  projects.require(R.nonempty(valid(original)), '原事项没有已登记的用例，请按功能目录核实')
  p = R.at(original, 'casePlan')
  path = R.joinPath(location(db, t, R.at(p, 'module'), R.at(p, 'feature')), 'cases.md')
  projects.require(R.equal(path.resolve(), path) && R.nonempty(path.is_file()), '原功能用例文档不存在')
  text = path.read_text({ encoding: 'utf8' })
  cases = {}
  steps = {}
  for ([k, ac] of R.items(R.entries(mapping))) {
    projects.require(
      R.has(R.at(p, 'steps'), k) && R.has(R.at(t, 'criteria'), ac),
      '核对用例编号及本次验收项 ' + k,
    )
    _case = R.at(R.at(original, 'cases'), k)
    step = R.at(R.at(p, 'steps'), k)
    projects.require(R.has(text, block(k, _case, step)), '功能库中的 ' + k + ' 已变化，按新定义重新设计')
    cases[k] = { ..._case, ac: ac }
    steps[k] = step
  }
  return {
    cases: cases,
    source: {
      fromItem: src,
      module: R.at(p, 'module'),
      feature: R.at(p, 'feature'),
      steps: steps,
      ...reuse_info(t, original, request),
    },
  }
}

// Hints are opt-in, scoped to the original project, feature and environment.
export function reuse_info(t: any, original: any, request: any): any {
  let info: any, match: any, name: any, report: any, same_env: any, saved: any

  same_env = R.equal(R.get(original, 'environment'), R.get(t, 'environment'))
  info = {}
  if (R.nonempty(same_env)) {
    info['usage'] = R.record(
      (function* (): Generator<any> {
        for (const [role, row] of R.items(R.entries(R.get(original, 'usage', {})))) {
          if (
            !R.nonempty(
              R.intersect(
                R.set(R.at(row, 'ac')),
                new Set<any>(
                  (function* (): Generator<any> {
                    for (const k of R.items(R.at(request, 'select'))) {
                      yield R.at(R.at(R.at(original, 'cases'), k), 'ac')
                    }
                  })(),
                ),
              ),
            )
          )
            continue
          yield [role, R.at(row, 'text')]
        }
      })(),
    )
  }
  if (!R.has(request, 'copyFrom')) {
    return info
  }
  name = routing_policy.safe(R.at(request, 'copyFrom'), 180)
  projects.require(
    R.nonempty(same_env) &&
      R.get(original, 'stage') === 'done' &&
      R.equal(R.get(original, 'projectId'), R.get(t, 'projectId')) &&
      !R.equal(R.at(original, 'item'), R.at(t, 'item')) &&
      R.equal(R.get(R.get(original, 'caseReport', {}), 'candidate'), R.get(original, 'candidate')),
    '仅允许同项目同环境已结单且有对应记录的独立测试对象',
  )
  report = R.at(original, 'caseReport')
  saved = R.get(report, 'fixture', {})
  if (!R.nonempty(saved)) {
    match = R.re.fullmatch('QA(\\d+)-V(\\d+)-[0-9a-f]{12}-[\\w.-]+', name)
    projects.require(
      R.nonempty(match) &&
        R.equal(R.int(R.at(match, 1)), R.at(original, 'item')) &&
        R.equal(R.int(R.at(match, 2)), R.at(original, 'version')) &&
        R.any(
          (function* (): Generator<any> {
            for (const r of R.items(R.values(R.at(report, 'results')))) {
              yield R.chain(
                () => R.at(r, 'status') === 'PASS',
                () => R.re.search('(?<![\\w.-])' + R.re.escape(name) + '(?![\\w.-])', R.at(r, 'actual')),
              )
            }
          })(),
        ),
      '原回执不能证明这是已创建的测试对象，请核对或选择新建',
    )
  } else {
    projects.require(
      R.equal(R.get(saved, 'name'), name) && R.get(saved, 'retained') === true,
      '该对象不在已确认保留清单中',
    )
  }
  info['copyFrom'] = name
  return info
}

// Stage a structured receipt. The lead still verifies it and owns the verdict.
export function submit_results(t: any, x: any, actor: any): any {
  let data: any, j: any, probe: any

  j = R.get(R.at(t, 'jobs'), R.at(x, 'job'), {})
  projects.require(
    R.nonempty(required(t)) &&
      R.nonempty(valid(t)) &&
      R.at(t, 'stage') === 'test' &&
      R.equal(R.get(j, 'role'), rd.QA) &&
      R.nonempty(actor) &&
      R.equal(R.get(j, 'chat'), actor) &&
      R.equal(R.get(j, 'ref'), R.at(x, 'ref')) &&
      R.nonempty(R.get(j, 'after')) &&
      retry.validPair(j),
    '需原测试岗完成同版本前后观测',
  )
  data = R.at(x, 'receipt')
  projects.require(
    R.isKind(data, 'dict') &&
      R.within(R.set(data), new Set<any>(['results', 'accountStatus', 'fixture'])) &&
      R.isKind(R.get(data, 'results'), 'dict'),
    '只传 results、账号退出状态和可选 fixture',
  )
  if (R.nonempty(R.get(j, 'account'))) {
    projects.require(
      R.has(['logged-out', 'unused', 'unknown'], R.get(data, 'accountStatus')),
      '请按实际状态填 accountStatus',
    )
  } else {
    projects.require(!R.has(data, 'accountStatus'), '未分配账号，无须传退出状态')
  }
  retry.validateResults(t, j, data.results)

  probe = R.clone(t)
  handoff.record(probe, j, { ...data, completed: true })
  projects.require(
    !R.nonempty(R.get(j, 'receipt')) || R.equal(R.at(j, 'receipt'), data),
    '已提交，不能覆盖原回执',
  )
  j['receipt'] = data
  j['progressAt'] = rd.now()
  j['checkpoint'] = {
    at: R.at(j, 'progressAt'),
    done: '逐项实测回执已登记',
    next: '负责人核实结论',
    sideEffects: '核对本次测试对象与退出状态',
  }
  return null
}

export function disposition(t: any, rows: any): any {
  let counts: any, state: any

  projects.require(R.equal(R.set(rows), R.set(R.at(t, 'cases'))), '结果缺项，请核对本次范围')
  counts = R.Counter(
    (function* (): Generator<any> {
      for (const r of R.items(R.values(rows))) {
        yield R.at(r, 'status')
      }
    })(),
  )
  projects.require(
    !R.any(
      (function* (): Generator<any> {
        for (const [k, r] of R.items(R.entries(rows))) {
          yield R.chain(
            () => R.at(r, 'status') === 'PASS',
            () => !R.equal(R.at(r, 'via'), R.at(R.at(R.at(t, 'cases'), k), 'via')),
          )
        }
      })(),
    ),
    '证据渠道不符，核实原回执后用 review，不自动结单',
  )
  state = R.nonempty(R.at(counts, 'FAIL'))
    ? 'FAIL'
    : R.nonempty(R.at(counts, 'BLOCKED'))
      ? 'BLOCKED'
      : R.nonempty(R.at(counts, 'UNTESTED'))
        ? 'UNTESTED'
        : 'PASS'
  return {
    result: state,
    counts: { ...counts },
    issues: R.record(
      (function* (): Generator<any> {
        for (const [k, r] of R.items(R.entries(rows))) {
          if (!(R.at(r, 'status') !== 'PASS')) continue
          yield [k, R.at(r, 'status')]
        }
      })(),
    ),
  }
}

export function block(k: any, c: any, row: any): any {
  let identity: any
  identity = slug(k)
  return R.join('\n', [
    '<!-- case ' + R.str(identity) + ' -->',
    '### ' + R.str(cell(k)) + ' · ' + R.str(cell(R.at(c, 'action'))),
    '',
    table(['优先级', '类型', '渠道', '操作与输入', '预期结果']),
    '|---|---|---|---|---|',
    table([R.at(row, 'priority'), R.at(row, 'kind'), R.at(c, 'via'), R.at(row, 'input'), R.at(c, 'expect')]),
    '<!-- /case ' + R.str(identity) + ' -->',
  ])
}

export function timings(db: any, t: any): any {
  let a: any, b: any, name: any, op: any, parts: any, point: any, ref: any, times: any, ts: any

  ref = R.at(R.at(t, 'caseReport'), 'ref')
  times = {}
  for ([ts, op, point] of R.items(
    db.execute(
      "SELECT ts,json_extract(data,'$.op'),json_extract(data,'$.point')\n         FROM events WHERE item=? AND json_extract(data,'$.ref')=? ORDER BY rowid",
      [R.at(t, 'item'), ref],
    ),
  )) {
    times[op === 'observe' ? point : op] = R.dt.datetime.fromisoformat(ts)
  }
  times['report'] = R.dt.datetime.now(R.dt.timezone.utc)
  parts = []
  for ([a, b, name] of [
    ['attach', 'test-plan', '接单至用例登记'],
    ['test-plan', 'before', '运行准备'],
    ['before', 'after', '实测窗口'],
    ['after', 'report', '整理回执至出报告'],
  ]) {
    if (R.has(times, a) && R.has(times, b)) {
      parts.push(
        R.plus(name + ' ', R.str(R.round(R.total_seconds(R.subtract(R.at(times, b), R.at(times, a)))))) +
          ' 秒',
      )
    }
  }
  return R.join(' · ', parts)
}

export function catalog(path: any, t: any, p: any): any {
  let a: any,
    b: any,
    c: any,
    existing: any,
    i: any,
    identity: any,
    j: any,
    k: any,
    old: any,
    row: any,
    section: any,
    text: any,
    title: any
  projects.require(R.equal(path.resolve(), path), '用例文件路径异常')
  old = R.nonempty(path.exists()) ? path.read_bytes() : null
  title = '# ' + R.str(R.at(p, 'feature')) + ' · 可复用测试用例'
  text =
    old !== null ? R.decode(old, 'utf8') : title + '\n\n按功能维护。执行结果按事项和候选版本保存在 runs。\n'
  for ([k, c] of R.items(R.entries(R.at(t, 'cases')))) {
    row = R.at(R.at(p, 'steps'), k)
    identity = slug(k)
    ;[a, b] = ['<!-- case ' + R.str(identity) + ' -->', '<!-- /case ' + R.str(identity) + ' -->']
    section = block(k, c, row)
    projects.require(
      R.equal(R.count(text, a), R.count(text, b)) &&
        R.count(text, b) <= 1 &&
        R.within(R.find(text, a), R.find(text, b)),
      '保留已有内容，核实用例标记',
    )
    if (R.has(text, a)) {
      ;[i, j] = [R.index(text, a), R.plus(R.index(text, b), R.len(b))]
      existing = R.replace(text.slice(i, j), '\r\n', '\n')
      if (R.equal(existing, section)) {
        continue
      }
      projects.require(
        R.has(R.at(p, 'changed'), k),
        '已有同号用例内容不同，复用原定义、换稳定编号或在 changed 明确列出需更新编号：' + k,
      )
      text = R.plus(R.plus(text.slice(0, i), section), text.slice(j))
    } else {
      text = R.plus(text, '\n' + section + '\n')
    }
  }
  save(path, old, R.encode(text, 'utf8'))
  return null
}

export function publish(db: any, t: any, results: any = false): any {
  let c: any,
    counts: any,
    detail: any,
    file: any,
    fixture: any,
    folder: any,
    gaps: any,
    incomplete: any,
    k: any,
    lines: any,
    p: any,
    path: any,
    report: any,
    reused: any,
    row: any,
    run: any,
    source: any,
    state: any,
    step: any,
    tested: any,
    untested: any,
    v: any

  p = R.at(t, 'casePlan')
  folder = location(db, t, R.at(p, 'module'), R.at(p, 'feature'))
  path = R.joinPath(folder, 'cases.md')
  if (!R.nonempty(results)) {
    catalog(path, t, p)
    return R.str(path)
  }
  projects.require(R.equal(path, R.Path(R.at(p, 'file'))), '用例目录变化，核实原计划')
  report = R.at(t, 'caseReport')
  gaps = handoff.gaps(t)
  counts = R.record(
    (function* (): Generator<any> {
      for (const s of ['PASS', 'FAIL', 'BLOCKED']) {
        yield [
          s,
          R.sum(
            (function* (): Generator<any> {
              for (const k of R.items(R.at(t, 'cases'))) {
                yield R.equal(R.get(gaps, k, 'PASS'), s)
              }
            })(),
          ),
        ]
      }
    })(),
  )
  untested = R.sum(
    (function* (): Generator<any> {
      for (const k of R.items(R.at(t, 'cases'))) {
        yield R.has(['UNTESTED', '缺结果'], R.get(gaps, k))
      }
    })(),
  )
  incomplete = R.subtract(R.subtract(R.len(R.at(t, 'cases')), R.sum(R.values(counts))), untested)
  tested = R.plus(R.plus(R.at(counts, 'PASS'), R.at(counts, 'FAIL')), incomplete)
  run = R.joinPath(
    R.joinPath(R.joinPath(folder, 'runs'), R.str(R.at(t, 'item'))),
    R.plus('v' + R.str(R.at(t, 'version')) + '-', slug(R.at(t, 'candidate'))),
  )

  file = R.joinPath(
    run,
    '验收-' +
      R.hashlib
        .sha256(R.encode(R.at(report, 'ref')))
        .hexdigest()
        .slice(0, 12) +
      '.md',
  )
  fixture = R.get(report, 'fixture', {})
  reused = R.sum(
    (function* (): Generator<any> {
      for (const ref of R.items(R.values(R.at(report, 'refs')))) {
        if (!!R.equal(ref, R.at(report, 'ref'))) continue
        yield 1
      }
    })(),
  )
  source = R.get(t, 'caseSource', {})
  lines = [
    '# ' + R.str(cell(R.at(t, 'title'))) + ' · 独立验收',
    '',
    R.nonempty(source)
      ? '用例来源 · #' + R.str(R.at(source, 'fromItem')) + '，仅复用步骤，结果按本轮证据判定。'
      : '',
    '',
    (R.nonempty(gaps) ? '**本轮仍有未通过项**' : '**所选范围全部通过**') +
      (' · 本轮实测 ' + R.str(R.subtract(tested, reused)) + ' · 同版沿用 ' + R.str(reused)),
    '',
    R.nonempty(fixture)
      ? '测试对象 · ' +
        R.str(cell(R.at(fixture, 'name'))) +
        ' · ' +
        R.str(cell(R.at(fixture, 'method'))) +
        ' · ' +
        R.str(cell(R.at(fixture, 'note')))
      : '',
    '',
    '事项 #' +
      R.str(R.at(t, 'item')) +
      ' · 需求 v' +
      R.str(R.at(t, 'version')) +
      ' · ' +
      R.str(cell(R.at(t, 'candidate'))) +
      ' · ' +
      R.str(cell(R.at(t, 'environment'))) +
      ' · ' +
      R.str(cell(R.at(R.at(t, 'build'), 'head').slice(0, 12))),
    '',
    '登记时间 ' + R.str(rd.now()) + ' · [功能用例](../../../cases.md)',
    '',
    '执行范围 · ' + R.str(R.at(p, 'scope')) + ' · ' + R.str(cell(R.at(p, 'limits'))),
    '',
    '前置与数据 · ' + R.str(cell(R.at(p, 'preconditions'))),
    '',
    timings(db, t),
    ...(report.restart
      ? ['', '同一产物已按计划重启，验证用例 ' + cell(report.restart.case) + '。重启前后进程已分别核对。']
      : []),
    '',
    '耗时按调度事件统计，包含操作和等待，不等于产品接口响应时间。',
    '',
    '通过 ' +
      R.str(R.at(counts, 'PASS')) +
      ' · 失败 ' +
      R.str(R.at(counts, 'FAIL')) +
      ' · 阻塞 ' +
      R.str(R.at(counts, 'BLOCKED')) +
      ' · 未测 ' +
      R.str(untested) +
      ' · 渠道不符 ' +
      R.str(incomplete),
    '',
    '已执行 ' +
      R.str(tested) +
      '/' +
      R.str(R.len(R.at(t, 'cases'))) +
      ' 项。' +
      (R.nonempty(gaps) ? '存在未通过项，不能判定整体通过。' : '本次选中范围逐项通过。'),
    '## 逐项结果',
    '',
    '| 编号 | 优先级 | 渠道 | 结果 | 实际表现 | 证据 |',
    '|---|---|---|---|---|---|',
  ]
  detail = []
  for ([k, c] of R.items(R.entries(R.at(t, 'cases')))) {
    row = R.get(R.at(report, 'results'), k, {})
    state = R.nonempty(row) ? R.get(gaps, k, 'PASS') : 'UNTESTED'
    if (R.has(R.get(report, 'retested', {}), k)) {
      state = R.plus(state, '（前次 ' + R.at(R.at(report, 'retested'), k) + '）')
    }
    if (R.nonempty(row) && !R.equal(R.at(R.at(report, 'refs'), k), R.at(report, 'ref'))) {
      state = state + '（同版沿用）'
    }
    step = R.at(R.at(p, 'steps'), k)
    lines.push(
      table([
        k,
        R.at(step, 'priority'),
        R.get(row, 'via', '—'),
        state,
        R.get(row, 'actual', '未回传'),
        R.get(row, 'evidence', '—'),
      ]),
    )
    detail.push(table([k, R.at(c, 'ac'), R.at(c, 'action'), R.at(step, 'input'), R.at(c, 'expect')]))
  }
  if (R.nonempty(gaps)) {
    R.extend(lines, ['', '## 未完成项与复验范围', ''])
    for ([k, v] of R.items(R.entries(gaps))) {
      lines.push(
        '- ' +
          R.str(cell(k)) +
          ' · ' +
          R.str(cell(v)) +
          ' · ' +
          R.str(cell(R.at(R.at(R.at(t, 'cases'), k), 'expect'))),
      )
    }
  }
  R.extend(lines, [
    '',
    '## 本轮判定依据',
    '',
    '| 编号 | 验收项 | 操作 | 输入与条件 | 预期 |',
    '|---|---|---|---|---|',
    ...R.items(detail),
  ])
  save(file, null, R.encode(R.join('\n', lines) + '\n', 'utf8'))
  return R.str(file)
}

const priorities = ['P0', 'P1', 'P2', 'P3']
const kinds = ['主路径', '分支', '边界', '异常', '回归', '状态转换', '交接']
const encoding =
  'Windows PowerShell 管道先设 $OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)。'
export const stepHelp =
  'steps 按编号填 priority（' +
  priorities.join('/') +
  '）、kind（' +
  kinds.join('、') +
  '）、input（脱敏操作输入）。' +
  encoding

// Return all failing groups at once. Never echo sample inputs or unexpected values.
export function validateSteps(ids: string[], steps: unknown) {
  if (!steps || typeof steps !== 'object' || Array.isArray(steps))
    throw new R.ValueError('steps 需要对象。' + stepHelp)
  const errors = new Map<string, string[]>()
  const add = (msg: string, key: string) => {
    const list = errors.get(msg) ?? []
    list.push(key.slice(0, 24))
    errors.set(msg, list)
  }
  const allowed = new Set(ids)
  let lostEncoding = false
  for (const key of ids) if (!Object.hasOwn(steps, key)) add('缺少步骤', key)
  for (const [key, row] of Object.entries(steps)) {
    if (!allowed.has(key)) {
      add('多余步骤，请核对编号或 extra', key)
      continue
    }
    if (
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row) ||
      Object.keys(row).some((f) => !['priority', 'kind', 'input'].includes(f))
    ) {
      add('每项只能有 priority、kind、input 三个字段', key)
      continue
    }
    if (!priorities.includes(row.priority)) add('priority 可选 ' + priorities.join('/'), key)
    if (!kinds.includes(row.kind)) {
      if (typeof row.kind === 'string' && /[?�]/.test(row.kind)) lostEncoding = true
      add('kind 可选 ' + kinds.join('、'), key)
    }
    try {
      routing_policy.safe(row.input, 2000)
    } catch {
      add('input 需要 1 至 2000 字脱敏文本', key)
    }
  }
  if (errors.size) {
    const summary = Array.from(
      errors,
      ([message, keys]) =>
        keys.slice(0, 5).join('、') + (keys.length > 5 ? ' 等 ' + keys.length + ' 项' : '') + ' 的' + message,
    )
    throw new R.ValueError((lostEncoding ? '中文传输可能丢失。' + encoding : '') + summary.join('。'))
  }
}

export function submit(db: any, t: any, x: any, actor: any): any {
  let c: any,
    cases: any,
    changed: any,
    j: any,
    key: any,
    kinds: any,
    p: any,
    row: any,
    scope: any,
    seen: any,
    signature: any,
    source: any,
    spec: any,
    steps: any

  j = R.get(R.at(t, 'jobs'), R.at(x, 'job'), {})
  projects.require(
    R.nonempty(required(t)) &&
      R.at(t, 'stage') === 'test' &&
      R.nonempty(schedule.allowed(db, t)) &&
      R.equal(R.get(j, 'role'), rd.QA) &&
      R.nonempty(actor) &&
      R.equal(R.get(j, 'chat'), actor) &&
      R.equal(R.get(j, 'ref'), R.at(x, 'ref')) &&
      !R.nonempty(R.get(j, 'before')),
    '仅已绑定的测试工程师在实测前登记用例',
  )
  projects.require(!R.nonempty(R.get(t, 'casePlan')), '本候选已有用例，请读 context.casePlan，不重复写入')
  delivery.verify(db, t, true)
  spec = R.at(x, 'plan')
  source = R.get(t, 'caseSource')
  if (R.nonempty(source) && R.isKind(spec, 'dict')) {
    projects.require(
      R.equal(R.get(spec, 'module', R.at(source, 'module')), R.at(source, 'module')) &&
        R.equal(R.get(spec, 'feature', R.at(source, 'feature')), R.at(source, 'feature')),
      '沿用原功能目录，不能把其他功能材料混入',
    )
    spec = {
      ...spec,
      module: R.at(source, 'module'),
      feature: R.at(source, 'feature'),
      steps: { ...R.at(source, 'steps'), ...R.get(spec, 'steps', {}) },
    }
  }
  projects.require(
    R.isKind(spec, 'dict') &&
      R.within(
        R.set(spec),
        new Set<any>(['module', 'feature', 'scope', 'changed', 'preconditions', 'steps', 'limits', 'extra']),
      ),
    '请传 module、feature、scope、preconditions、steps、limits，可附 extra 和 changed',
  )
  if (R.has(spec, 'extra')) {
    projects.require(
      R.isKind(R.at(spec, 'extra'), 'dict') &&
        R.all(
          (function* (): Generator<any> {
            for (const c of R.items(R.values(R.at(spec, 'extra')))) {
              yield R.chain(
                () => R.isKind(c, 'dict'),
                () => !R.has(['mock', 'source'], R.get(c, 'via')),
              )
            }
          })(),
        ),
      '独立黑盒新增用例须按实际渠道验证',
    )
    handoff.define(t, { cases: R.at(spec, 'extra') })
  }
  cases = R.at(t, 'cases')
  projects.require(
    R.all(
      (function* (): Generator<any> {
        for (const c of R.items(R.values(cases))) {
          yield !R.has(['source', 'mock'], R.at(c, 'via'))
        }
      })(),
    ),
    '黑盒验收不接受源码或模拟结果作为实测',
  )
  projects.require(
    R.equal(
      new Set<any>(
        (function* (): Generator<any> {
          for (const c of R.items(R.values(cases))) {
            yield R.at(c, 'ac')
          }
        })(),
      ),
      R.set(R.at(t, 'criteria')),
    ),
    '用例未覆盖全部验收项',
  )
  steps = R.get(spec, 'steps')
  validateSteps(Object.keys(cases), steps)
  seen = R.set()
  for ([key, row] of R.items(R.entries(steps))) {
    c = R.at(cases, key)
    signature = [R.at(c, 'action'), R.at(c, 'expect'), R.strip(R.at(row, 'input'))]
    projects.require(!R.has(seen, signature), '重复用例，请区分输入与预期')
    R.add(seen, signature)
  }
  kinds = new Set<any>(
    (function* (): Generator<any> {
      for (const r of R.items(R.values(steps))) {
        yield R.at(r, 'kind')
      }
    })(),
  )
  scope = R.get(spec, 'scope', 'impact')
  projects.require(R.has(['full', 'impact', 'retest'], scope), 'scope 用 full、impact 或 retest')
  if (scope === 'full') {
    projects.require(
      R.has(kinds, '主路径') && R.nonempty(R.subtract(kinds, new Set<any>(['主路径', '交接']))),
      '全量验收须有主路径及分支、边界或回归',
    )
  } else {
    projects.require(R.nonempty(R.subtract(kinds, new Set<any>(['交接']))), '至少需要一项真实业务操作')
  }
  changed = R.get(spec, 'changed', [])
  projects.require(
    R.isKind(changed, 'list') && R.within(R.set(changed), R.set(cases)),
    'changed 只能填写本次确认变更的用例编号',
  )
  p = {
    module: R.get(spec, 'module'),
    feature: R.get(spec, 'feature'),
    scope: scope,
    changed: changed,
    preconditions: routing_policy.safe(R.get(spec, 'preconditions'), 2000),
    limits: routing_policy.safe(R.get(spec, 'limits'), 2000),
    steps: steps,
    candidate: R.at(t, 'candidate'),
    version: R.at(t, 'version'),
    ref: R.at(j, 'ref'),
  }
  t['casePlan'] = p
  p['file'] = publish(db, t)
  j['progressAt'] = rd.now()
  j['checkpoint'] = {
    at: R.at(j, 'progressAt'),
    done: '已登记 ' + R.str(R.len(cases)) + ' 项用例',
    next: '按用例实测',
    sideEffects: '仅更新测试用例文档',
  }
  return null
}

// Check a delivered report independently of the product verdict.
export function blocked_report(t: any): any {
  let assessment: any, issues: any, ref: any, report: any

  assessment = R.get(t, 'assessment', {})
  report = R.get(t, 'caseReport', {})
  ref = R.get(report, 'ref')
  projects.require(
    R.get(R.get(t, 'strategy', {}), 'workType') === 'verify' || R.get(t, 'mode') === 'report',
    '研发交付的阻塞仍需复验，不能仅凭报告关闭',
  )
  projects.require(
    R.nonempty(required(t)) &&
      R.nonempty(valid(t)) &&
      R.get(assessment, 'result') === 'BLOCKED' &&
      R.equal(R.get(assessment, 'candidate'), R.at(t, 'candidate')) &&
      R.equal(R.at(t, 'candidate'), R.get(report, 'candidate')) &&
      R.equal(R.get(assessment, 'version'), R.get(report, 'version')) &&
      R.equal(R.get(report, 'version'), R.at(t, 'version')) &&
      R.nonempty(ref) &&
      R.equal(ref, R.get(assessment, 'testRef')) &&
      R.equal(R.get(assessment, 'testRef'), R.get(R.get(t, 'runtimeProof', {}), 'ref')) &&
      R.equal(R.get(R.get(t, 'runtimeProof', {}), 'candidate'), R.at(t, 'candidate')) &&
      R.equal(R.set(R.get(report, 'results', {})), R.set(R.at(t, 'cases'))) &&
      R.nonempty(R.Path(R.get(report, 'file', '')).is_file()),
    '仅核对有完整逐项结果、实测版本和报告的阻塞交付',
  )
  issues = handoff.gaps({ ...t, stage: 'test', testRef: ref })
  projects.require(R.nonempty(issues) && R.has(R.values(issues), 'BLOCKED'), '缺少与裁决一致的阻塞项')
  R.update(t, {
    stage: 'done',
    owner: '研发总负责人',
    reportedFailures: R.sorted(
      [
        new Set<any>(
          (function* (): Generator<any> {
            for (const k of R.items(issues)) {
              yield R.at(R.at(R.at(t, 'cases'), k), 'ac')
            }
          })(),
        ),
      ],
      {},
    ),
    next: '报告已交付，产品未全通过',
    testRef: ref,
    reportGaps: issues,
  })
  R.pop(t, 'previous', null)
  return null
}

export function reconcile(db: any, t: any, x: any, ts: any): any {
  let rec: any

  rec = schedule.native(db, R.at(t, 'item'))
  projects.require(
    R.at(t, 'stage') === 'blocked' &&
      R.get(t, 'previous') === 'test' &&
      R.nonempty(R.get(t, 'coordinatorChat')) &&
      !R.nonempty(R.at(t, 'jobs')) &&
      !R.nonempty(rd.waits(t)) &&
      !R.any(
        (function* (): Generator<any> {
          for (const k of [
            'approval',
            'handoffs',
            'checkStop',
            'repair',
            'nextBatch',
            'changeDraft',
            'workspaceWait',
            'verification',
          ]) {
            yield R.get(t, k)
          }
        })(),
      ) &&
      R.get(rec, 'status') === 'done' &&
      R.equal(R.get(rec, 'chat'), R.at(t, 'coordinatorChat')) &&
      R.equal(R.get(rec, 'title'), R.at(t, 'title')) &&
      R.get(x, 'reviewed') === true &&
      R.equal(R.get(x, 'candidate'), R.at(t, 'candidate')) &&
      R.get(x, 'reportOnly') === true,
    '仅同步已确认报告交付且原生卡已经关闭的独立核查，不改产品裁决',
  )
  blocked_report(t)
  R.update(t, {
    mode: 'report',
    scopeReason: rd.val(x, 'note'),
    synced: R.at(t, 'rev') + 1,
    nativeVersion: R.at(rec, 'nativeVersion'),
  })

  evolution.record(
    db,
    t,
    {
      version: R.at(t, 'version'),
      result: 'BLOCKED',
      candidate: R.at(t, 'candidate'),
      evidence: R.at(t, 'evidence'),
    },
    ts,
  )
  return null
}
