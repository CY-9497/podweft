import { DomainError } from '../engine/domain-error'
import { ensure, equal, nonempty } from './collections'
import { define } from './handoff'
import { current, kind } from './check-baseline'
export { matchesSmoke } from './check-baseline'
import type { Connection } from './runtime'
import { encodeLedger, decodeLedger } from '../engine/codec'
import { randomUUID } from 'node:crypto'

export type Case = { ac: string; action: string; via: string; expect: string }
type Cases = Record<string, Case>
interface Plan {
  criteria: string[]
  cases?: Cases
  affected?: string[]
  checks?: Record<string, string[]>
  verification?: unknown
  integration?: string
  build?: { validation?: string }
}
const invalidChannels = new Set(['mock', 'source'])
export function inspectCoverage(t: Plan) {
  const cases = Object.entries(t.cases || {})
  const covered = new Set(cases.map(([, v]) => v.ac))
  const missing = t.criteria.filter((ac) => !covered.has(ac))
  const obsolete = cases.filter(([, v]) => !t.criteria.includes(v.ac)).map(([k]) => k)
  const incompatible = cases.filter(([, v]) => invalidChannels.has(v.via)).map(([k]) => k)
  if (!missing.length && !obsolete.length && !incompatible.length) return null
  const reason = [
    missing.length ? '缺少用例的验收项 ' + missing.join('、') : '',
    obsolete.length ? '超出本轮范围 ' + obsolete.join('、') : '',
    incompatible.length ? '独立黑盒不接受 source 或 mock 渠道 ' + incompatible.join('、') : '',
  ]
    .filter(Boolean)
    .join('。')
  return { missing, obsolete, incompatible, reason }
}
export function requireCoverage(t: Plan) {
  const issue = inspectCoverage(t)
  if (issue)
    throw new DomainError(
      issue.reason + '。按真实可观测方式更正 cases。仅有模拟证据时保留未验证，不得改标签充当实测。',
    )
}
// Old definitions survive for unaffected criteria. An edited stable ID must
// belong to the declared impact on both sides of the change.
function merged(t: Plan, p: Plan) {
  const affected = new Set(p.affected || [])
  const keep = Object.fromEntries(
    Object.entries(t.cases || {}).filter(([, c]) => p.criteria.includes(c.ac) && !affected.has(c.ac)),
  )
  const candidate = { ...t, checks: { ...t.checks, ...p.checks }, criteria: p.criteria, cases: keep }
  if (p.cases !== undefined) {
    ensure(
      p.cases && typeof p.cases === 'object' && !Array.isArray(p.cases) && nonempty(p.cases),
      '变更用例应按稳定编号提供',
    )
    for (const [k, c] of Object.entries(p.cases!)) {
      const prior = t.cases?.[k]
      if (!prior) ensure(affected.has(c?.ac), k + ' 新增用例不在变更范围')
      if (prior && !equal(prior, c))
        ensure(affected.has(prior.ac) && affected.has(c?.ac), k + ' 不在本次变更范围')
    }
    define(candidate, { cases: p.cases })
  }
  return candidate
}
export function validate(t: Plan, p: Plan) {
  const next = merged(t, p)
  if (p.cases && !t.verification && t.integration !== 'source' && t.build?.validation !== 'source')
    requireCoverage(next)
}
export function install(t: Plan, p: Plan) {
  if (p.cases) define(t, { cases: p.cases })
}
interface Changed {
  version: number
  criteria: string[]
  prior: string[]
  affected: string[]
}
interface ArchivedPlan extends Plan {
  item: number
  version: number
  rev: number
  stage: string
  updated: string
  next: string
  jobs?: unknown
  handoffs?: unknown
  checkStop?: unknown
  slotWait?: unknown
  accountWait?: unknown
  opsRunning?: unknown
  workspaceWait?: unknown
  candidate?: string
  casePlan?: unknown
  caseReport?: unknown
  approval?: unknown
  changeDraft?: unknown
  changes?: Changed[]
  smoke?: import('./check-baseline').Smoke
  lastSmoke?: { ref: string; status: string }
  caseRestoration?: { version: number; cases?: Cases }
}
interface EvidenceRow {
  event: string
  op: string
  item: number
  version: number
  rev: number
  reviewed?: boolean
  risk?: string
  required?: boolean
  cases?: Cases
}
export function repairDefinition(t: ArchivedPlan, history: EvidenceRow[]) {
  const change = t.changes?.at(-1)
  ensure(
    !t.candidate &&
      !t.casePlan &&
      !t.caseReport &&
      !t.approval &&
      !t.changeDraft &&
      ['build', 'fix'].includes(t.stage),
    '仅修复尚未提交候选的既有变更',
  )
  ensure(
    ![t.jobs, t.handoffs, t.checkStop, t.slotWait, t.accountWait, t.opsRunning, t.workspaceWait].some(
      nonempty,
    ),
    '存在待核对任务，不写入',
  )
  ensure(
    change &&
      change.version + 1 === t.version &&
      equal(change.criteria, t.criteria) &&
      equal(change.prior, t.criteria),
    '未找到对应版本的原始变更',
  )
  if (!change) throw new DomainError('未找到对应版本的原始变更')
  const matches = history.filter(
    (e) =>
      e.op === 'change' &&
      e.item === t.item &&
      e.version === change.version &&
      e.reviewed === true &&
      e.risk === 'low' &&
      !e.required &&
      e.cases &&
      ['origin', 'criteria', 'affected', 'note', 'impact'].every((k) =>
        equal(Reflect.get(e, k), Reflect.get(change, k)),
      ),
  )
  const last = matches.at(-1)
  if (!last?.cases) throw new DomainError('变更未核实或同版本有冲突，不能自动恢复')
  ensure(
    matches.every((e) => equal(e.cases, last.cases)),
    '变更未核实或同版本有冲突，不能自动恢复',
  )
  const prior = history
    .filter(
      (e) =>
        e.item === t.item &&
        e.version === change.version &&
        e.cases &&
        ['build', 'candidate'].includes(e.op) &&
        e.rev < last.rev,
    )
    .at(-1)
  if (!prior?.cases) throw new DomainError('原用例集合不一致')
  ensure(equal(Object.keys(prior.cases).sort(), Object.keys(last.cases).sort()), '原用例集合不一致')
  const restored: string[] = [],
    cases: Cases = structuredClone(t.cases || {})
  for (const [id, c] of Object.entries(last.cases as Cases)) {
    if (cases[id]) {
      ensure(equal(cases[id], c) && equal(prior.cases[id], c), '现有定义不一致，停止修复')
      continue
    }
    ensure(
      change.affected.includes(c.ac) &&
        invalidChannels.has(prior.cases[id].via) &&
        !invalidChannels.has(c.via) &&
        equal({ ...prior.cases[id], via: c.via }, c),
      '仅允许恢复原变更已明确的渠道更正',
    )
    restored.push(id)
    cases[id] = c
  }
  ensure(Object.keys(cases).length === Object.keys(last.cases).length, '范围已有新增内容')
  const updated: ArchivedPlan = { ...t, cases }
  define(updated, { cases })
  requireCoverage(updated)
  return { updated, restored, origin: last.event }
}
export function recoverCases(db: Connection, item: number, rev: number, apply = false) {
  const row = db.one('SELECT data FROM tickets WHERE id=?', item)
  if (!row) throw new DomainError('原事项不存在')
  const t = decodeLedger<ArchivedPlan>(row.data)
  if (t.caseRestoration?.version === t.version && !inspectCoverage(t))
    return { item, unchanged: true, rev: t.rev, cases: Object.keys(t.cases ?? {}).length }
  ensure(t.rev === rev, '事项版本变化，请重新读取')
  const events = db
    .all(
      "SELECT data FROM events WHERE item=? AND json_extract(data,'$.version')=? ORDER BY rowid",
      item,
      t.version - 1,
    )
    .map((r) => decodeLedger<EvidenceRow>(r.data))
  const { updated, restored, origin } = repairDefinition(t, events)
  ensure(restored.length, '没有需要修复的定义')
  const saved = t.smoke
  const preserve =
    saved?.via === 'ui' &&
    restored.every((id) => updated.cases![id].via === 'api') &&
    saved.ref === t.lastSmoke?.ref &&
    t.lastSmoke?.status === 'PASS' &&
    equal(saved.baseline, current(t)) &&
    saved.via === kind(updated) &&
    saved.via === kind(t)
  const result = {
    item,
    version: t.version,
    rev: t.rev,
    restored,
    cases: Object.keys(updated.cases!).length,
    keepSmoke: preserve,
  }
  if (!apply) return result
  const at = new Date().toISOString(),
    token = randomUUID(),
    audit = {
      op: 'restore-case-definitions',
      event: token,
      item,
      rev: t.rev,
      version: t.version,
      restored,
      origin,
      smokeRef: preserve ? saved.ref : null,
    }
  updated.caseRestoration = { ...audit, cases: structuredClone(updated.cases) }
  updated.rev++
  updated.updated = at
  updated.next = '已按核实过的原始变更恢复用例，独立验收尚未执行。先核实原卡状态和运行基线。'
  ensure(
    db.run(
      'UPDATE tickets SET data=? WHERE id=? AND data=?',
      encodeLedger(updated, { escapeUnicode: false, sortKeys: true }),
      item,
      row.data,
    ).changes === 1,
    '事项已变化',
  )
  db.run('INSERT INTO events(token,item,ts,data) VALUES(?,?,?,?)', token, item, at, encodeLedger(audit))
  return { ...result, rev: updated.rev }
}
