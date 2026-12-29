import { createHash, randomUUID } from 'node:crypto'
import { closeSync, linkSync, openSync, renameSync, writeFileSync } from 'node:fs'
import {
  at,
  decode,
  ensure,
  equal,
  git,
  gitWithStatus,
  html,
  isKind,
  joinPath,
  json,
  nonempty,
  Path,
  str,
  type Connection,
  type FilePath,
  ValueError,
} from './runtime'
import type { Case } from './case_changes'
import {
  valid,
  type Cases,
  type CaseTask,
  type Hints,
  type Plan,
  type Selection,
  type SourceTask,
  type Step,
  type Steps,
} from './casebook-model'
import * as projects from './projects'
import { safeText as safe } from './collections'

export function cell(text: unknown) {
  return html.escape(str(text)).replaceAll('|', '&#124;').replaceAll('\r', '').replaceAll('\n', '<br>')
}
export function table(row: readonly unknown[]) {
  return '| ' + row.map(cell).join(' | ') + ' |'
}
export function slug(value: unknown) {
  const text = str(value)
  const label =
    text
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 42) || 'case'
  return label + '-' + createHash('sha256').update(text).digest('hex').slice(0, 10)
}

export function directoryName(name: unknown) {
  if (typeof name !== 'string' || !/^[\p{L}\p{N}_-]{1,64}$/u.test(name) || Path(name).is_reserved()) {
    throw new ValueError('module 和 feature 用业务模块和功能名，如 catalog、filters')
  }
  return name
}

export function location(db: Connection | null, t: CaseTask, module: string, feature: string) {
  directoryName(module)
  directoryName(feature)
  const root = Path(at(projects.bound(db, t), 'root')).resolve({ strict: true })
  const rel = Path('docs/' + module + '/testing/' + feature)
  let folder = joinPath(root, rel)
  ensure(equal(folder.resolve(), folder), '文档路径有重定向，核实项目')
  // Reports stay outside the repository unless both catalog and runs are
  // ignored and nothing in this directory is tracked.
  const ignored = (part: string) =>
    gitWithStatus(root, ['check-ignore', '--', joinPath(rel, part).as_posix()], [0, 1])
  if (git(root, 'ls-files', '--', rel.as_posix()) || !ignored('cases.md') || !ignored('runs/example.md')) {
    const base = joinPath(joinPath(projects.home(db).resolve(), 'projects'), at(t, 'projectId'))
    folder = joinPath(base, rel)
  }
  ensure(equal(folder.resolve(), folder), '用例路径有重定向')
  return folder
}

// Publish a new report without clobbering an existing reference. Updating a
// catalog additionally checks that the bytes read before editing still match.
export function save(path: FilePath, old: Buffer | null, data: Buffer): null {
  ensure(equal(path.resolve(), path) && !path.is_symlink(), '不写入重定向文档')
  if (old?.equals(data)) return null
  path.parent.mkdir()
  const tmp = joinPath(path.parent, '.rd-' + randomUUID() + '.tmp')
  const fd = openSync(String(tmp), 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, data)
    } finally {
      closeSync(fd)
    }
    if (old === null) {
      linkSync(String(tmp), String(path))
    } else {
      ensure(path.read_bytes().equals(old), '文档已被其他操作更新，重新核对')
      renameSync(String(tmp), String(path))
    }
  } finally {
    tmp.unlink({ missing_ok: true })
  }
  return null
}

function markers(id: string) {
  const slugged = slug(id)
  return ['<!-- case ' + slugged + ' -->', '<!-- /case ' + slugged + ' -->']
}

export function block(id: string, c: Case, row: Step) {
  const [start, end] = markers(id)
  return [
    start,
    '### ' + cell(id) + ' · ' + cell(at(c, 'action')),
    '',
    table(['优先级', '类型', '渠道', '操作与输入', '预期结果']),
    '|---|---|---|---|---|',
    table([at(row, 'priority'), at(row, 'kind'), at(c, 'via'), at(row, 'input'), at(c, 'expect')]),
    end,
  ].join('\n')
}

export function catalog(path: FilePath, t: CaseTask, p: Pick<Plan, 'feature' | 'steps' | 'changed'>): null {
  ensure(equal(path.resolve(), path), '用例文件路径异常')
  const old = path.exists() ? path.read_bytes() : null
  let text =
    old === null
      ? '# ' + at(p, 'feature') + ' · 可复用测试用例\n\n按功能维护。执行结果按事项和候选版本保存在 runs。\n'
      : decode(old)
  const cases: Cases = at(t, 'cases')
  for (const [id, c] of Object.entries(cases)) {
    const [start, end] = markers(id)
    const section = block(id, c, at(p.steps, id))
    const left = text.indexOf(start),
      right = text.indexOf(end)
    ensure(
      (left === -1 && right === -1) ||
        (left >= 0 && right > left && text.lastIndexOf(start) === left && text.lastIndexOf(end) === right),
      '保留已有内容，核实用例标记',
    )
    if (left < 0) {
      text += '\n' + section + '\n'
      continue
    }
    const stop = right + end.length
    if (text.slice(left, stop).replaceAll('\r\n', '\n') === section) continue
    ensure(
      p.changed.includes(id),
      '已有同号用例内容不同，复用原定义、换稳定编号或在 changed 明确列出需更新编号：' + id,
    )
    text = text.slice(0, left) + section + text.slice(stop)
  }
  return save(path, old, Buffer.from(text))
}

// Hints are opt-in, scoped to the original project, feature and environment.
export function reuse_info(t: CaseTask, original: SourceTask, request: Selection): Hints {
  const sameEnv = original.environment === t.environment
  const info: Hints = {}
  if (sameEnv) {
    const used = new Set(
      Object.keys(request.select ?? {}).map((id): string => at(at(original.cases, id), 'ac')),
    )
    info.usage = Object.fromEntries(
      Object.entries(original.usage ?? {})
        .filter(([, row]) => row.ac.some((ac) => used.has(ac)))
        .map(([role, row]) => [role, at(row, 'text')]),
    )
  }
  if (!Object.hasOwn(request, 'copyFrom')) return info
  const name = safe(request.copyFrom, 180)
  ensure(
    sameEnv &&
      original.stage === 'done' &&
      original.projectId === t.projectId &&
      at(original, 'item') !== at(t, 'item') &&
      original.caseReport?.candidate === original.candidate,
    '仅允许同项目同环境已结单且有对应记录的独立测试对象',
  )
  const report = at(original, 'caseReport')
  const saved = report.fixture
  if (nonempty(saved)) {
    ensure(saved?.name === name && saved.retained === true, '该对象不在已确认保留清单中')
  } else {
    const match = /^QA(\d+)-V(\d+)-[0-9a-f]{12}-[\p{L}\p{N}_.-]+$/u.exec(name)
    const escaped = name.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')
    const exact = new RegExp('(?<![\\p{L}\\p{N}_.-])' + escaped + '(?![\\p{L}\\p{N}_.-])', 'u')
    ensure(
      match &&
        Number(match[1]) === original.item &&
        Number(match[2]) === at(original, 'version') &&
        Object.values(report.results).some(
          (row) => at(row, 'status') === 'PASS' && exact.test(at(row, 'actual')),
        ),
      '原回执不能证明这是已创建的测试对象，请核对或选择新建',
    )
  }
  info.copyFrom = name
  return info
}

// Read only the selected definitions from the requested project and prior candidate.
export function selected(db: Connection | null, t: CaseTask, request: Selection) {
  const { fromItem, select } = request
  if (
    fromItem === undefined ||
    !isKind(fromItem, 'int') ||
    !select ||
    !isKind(select, 'dict') ||
    !nonempty(select)
  ) {
    throw new ValueError('按 fromItem 和 select 指定用例编号到本次验收项的映射')
  }
  const row: [string] | null = db
    ?.execute("SELECT data FROM tickets WHERE id=? AND json_extract(data,'$.projectId')=?", [
      fromItem,
      at(t, 'projectId'),
    ])
    .fetchone()
  if (!row) throw new ValueError('用例来源须为本项目已有事项')
  const original = json.loads<SourceTask & { casePlan: Plan }>(row[0])
  ensure(valid(original), '原事项没有已登记的用例，请按功能目录核实')
  const p: Plan = at(original, 'casePlan')
  const path = joinPath(location(db, t, at(p, 'module'), at(p, 'feature')), 'cases.md')
  ensure(equal(path.resolve(), path) && path.is_file(), '原功能用例文档不存在')
  const text = path.read_text()
  const cases: Cases = {}
  const steps: Steps = {}
  for (const [id, ac] of Object.entries(select)) {
    ensure(Object.hasOwn(p.steps, id) && t.criteria.includes(ac), '核对用例编号及本次验收项 ' + id)
    const c: Case = at(original.cases, id)
    const step = p.steps[id]
    ensure(text.includes(block(id, c, step)), '功能库中的 ' + id + ' 已变化，按新定义重新设计')
    cases[id] = { ...c, ac }
    steps[id] = step
  }
  return {
    cases,
    source: { fromItem, module: p.module, feature: p.feature, steps, ...reuse_info(t, original, request) },
  }
}
