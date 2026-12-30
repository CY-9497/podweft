import { createHash } from 'node:crypto'
import { at, equal, joinPath, nonempty, Path, type Connection, ValueError } from './runtime'
import { now } from './task-helpers'
import { gaps as reportGaps } from './handoff'
import { catalog, cell, location, save, slug, table } from './casebook-catalog'
import type { CaseTask, Cases, Plan, Report } from './casebook-model'

export function timings(db: Connection, t: CaseTask) {
  const events = db.all(
    "SELECT ts,json_extract(data,'$.op') op,json_extract(data,'$.point') point FROM events " +
      "WHERE item=? AND json_extract(data,'$.ref')=? ORDER BY rowid",
    at(t, 'item'),
    at(at(t, 'caseReport'), 'ref'),
  )
  const times = new Map<string, number>()
  for (const { ts, op, point } of events) {
    const time = Date.parse(ts)
    if (!Number.isFinite(time)) throw new ValueError('日期格式不正确')
    times.set(op === 'observe' ? point : op, time)
  }
  times.set('report', Date.now())
  const parts: string[] = []
  for (const [a, b, name] of [
    ['attach', 'test-plan', '接单至用例登记'],
    ['test-plan', 'before', '运行准备'],
    ['before', 'after', '实测窗口'],
    ['after', 'report', '整理回执至出报告'],
  ]) {
    const start = times.get(a),
      end = times.get(b)
    if (start !== undefined && end !== undefined)
      parts.push(name + ' ' + Math.round((end - start) / 1000) + ' 秒')
  }
  return parts.join(' · ')
}

function summary(cases: Cases, report: Report, gaps: Record<string, string>) {
  const counts = { PASS: 0, FAIL: 0, BLOCKED: 0, untested: 0, incomplete: 0 }
  for (const id of Object.keys(cases)) {
    const status = Object.hasOwn(gaps, id) ? gaps[id] : 'PASS'
    if (status === 'PASS' || status === 'FAIL' || status === 'BLOCKED') counts[status]++
    else if (status === 'UNTESTED' || status === '缺结果') counts.untested++
    else counts.incomplete++
  }
  // A mismatched channel still records actual effort but never a pass.
  const tested = counts.PASS + counts.FAIL + counts.incomplete
  const reused = Object.values(report.refs).filter((ref) => ref !== report.ref).length
  return { ...counts, tested, reused }
}

function reportText(db: Connection, t: CaseTask, plan: Plan, report: Report) {
  const cases: Cases = at(t, 'cases')
  const gaps: Record<string, string> = reportGaps(t)
  const counts = summary(cases, report, gaps)
  const { tested, reused } = counts
  const source = t.caseSource
  const fixture = report.fixture
  const lines = [
    '# ' + cell(at(t, 'title')) + ' · 独立验收',
    '',
    nonempty(source) ? '用例来源 · #' + at(source, 'fromItem') + '，仅复用步骤，结果按本轮证据判定。' : '',
    '',
    (nonempty(gaps) ? '**本轮仍有未通过项**' : '**所选范围全部通过**') +
      ' · 本轮实测 ' +
      (tested - reused) +
      ' · 同版沿用 ' +
      reused,
    '',
    nonempty(fixture)
      ? '测试对象 · ' +
        cell(at(fixture, 'name')) +
        ' · ' +
        cell(at(fixture, 'method')) +
        ' · ' +
        cell(at(fixture, 'note'))
      : '',
    '',
    '事项 #' +
      t.item +
      ' · 需求 v' +
      t.version +
      ' · ' +
      cell(t.candidate) +
      ' · ' +
      cell(at(t, 'environment')) +
      ' · ' +
      cell(at(at(t, 'build'), 'head').slice(0, 12)),
    '',
    '登记时间 ' + now() + ' · [功能用例](../../../cases.md)',
    '',
    '执行范围 · ' + at(plan, 'scope') + ' · ' + cell(at(plan, 'limits')),
    '',
    '前置与数据 · ' + cell(at(plan, 'preconditions')),
    '',
    timings(db, t),
    ...(report.restart
      ? ['', '同一产物已按计划重启，验证用例 ' + cell(report.restart.case) + '。重启前后进程已分别核对。']
      : []),
    '',
    '耗时按调度事件统计，包含操作和等待，不等于产品接口响应时间。',
    '',
    '通过 ' +
      counts.PASS +
      ' · 失败 ' +
      counts.FAIL +
      ' · 阻塞 ' +
      counts.BLOCKED +
      ' · 未测 ' +
      counts.untested +
      ' · 渠道不符 ' +
      counts.incomplete,
    '',
    '已执行 ' +
      tested +
      '/' +
      Object.keys(cases).length +
      ' 项。' +
      (nonempty(gaps) ? '存在未通过项，不能判定整体通过。' : '本次选中范围逐项通过。'),
    '## 逐项结果',
    '',
    '| 编号 | 优先级 | 渠道 | 结果 | 实际表现 | 证据 |',
    '|---|---|---|---|---|---|',
  ]
  const detail: string[] = []
  for (const [id, c] of Object.entries(cases)) {
    const row = Object.hasOwn(report.results, id) ? report.results[id] : undefined
    let state = nonempty(row) ? (Object.hasOwn(gaps, id) ? gaps[id] : 'PASS') : 'UNTESTED'
    if (report.retested && Object.hasOwn(report.retested, id)) state += '（前次 ' + report.retested[id] + '）'
    if (nonempty(row) && at(report.refs, id) !== report.ref) state += '（同版沿用）'
    const step = plan.steps[id]
    lines.push(
      table([
        id,
        at(step, 'priority'),
        row?.via ?? '—',
        state,
        row?.actual ?? '未回传',
        row?.evidence ?? '—',
      ]),
    )
    detail.push(table([id, at(c, 'ac'), at(c, 'action'), at(step, 'input'), at(c, 'expect')]))
  }
  if (nonempty(gaps)) {
    lines.push('', '## 未完成项与复验范围', '')
    for (const [id, gap] of Object.entries(gaps)) {
      lines.push('- ' + cell(id) + ' · ' + cell(gap) + ' · ' + cell(at(cases[id], 'expect')))
    }
  }
  lines.push(
    '',
    '## 本轮判定依据',
    '',
    '| 编号 | 验收项 | 操作 | 输入与条件 | 预期 |',
    '|---|---|---|---|---|',
    ...detail,
  )
  return lines.join('\n') + '\n'
}

export function publish(db: Connection | null, t: CaseTask, results = false) {
  const plan = at(t, 'casePlan') as Plan
  const folder = location(db, t, at(plan, 'module'), at(plan, 'feature'))
  const path = joinPath(folder, 'cases.md')
  if (!results) {
    catalog(path, t, plan)
    return String(path)
  }
  if (!db || !equal(path, Path(at(plan, 'file')))) throw new ValueError('用例目录变化，核实原计划')
  const report = at(t, 'caseReport') as Report
  const run = joinPath(
    joinPath(joinPath(folder, 'runs'), String(at(t, 'item'))),
    'v' + at(t, 'version') + '-' + slug(at(t, 'candidate')),
  )
  const ref = createHash('sha256').update(at(report, 'ref')).digest('hex').slice(0, 12)
  const file = joinPath(run, '验收-' + ref + '.md')
  save(file, null, Buffer.from(reportText(db, t, plan, report)))
  return String(file)
}
