import { equal, ensure, json, type Connection, processStamp } from './runtime'
import { createHash } from 'node:crypto'

interface Versioned {
  version: number
  candidate: string
}
interface Observation {
  pid?: number
  stamp?: bigint
  deployment?: string
  artifact?: string
  digest?: string
}
interface TestJob {
  role: string
  environmentMode?: string
  restartCase?: string
  restartObserved?: boolean
  fullRetest?: boolean
  before?: Observation
  after?: Observation
}
interface CaseResult {
  status: 'PASS' | 'FAIL' | 'BLOCKED' | 'UNTESTED'
  via: string
}
interface Receipt extends Versioned {
  ref: string
  file: string
  role: string
  scopeHash?: string
  observed: Observation
  refs: Record<string, string>
  results: Record<string, CaseResult>
}
interface Ticket extends Versioned {
  item: number
  stage: string
  previous?: string
  rounds: number
  environment?: string
  tester?: string
  testRef?: string
  workspace?: { head: string }
  criteria: string[]
  checks?: Record<string, string[]>
  verification?: unknown
  cases?: Record<string, { via: string; ac: string }>
  build?: Versioned & { head: string; environment: string; caseDesign?: boolean; validation: string }
  casePlan?: Versioned & { steps: Record<string, unknown> }
  caseReport?: Receipt
  runtimeProof?: { ref: string; candidate: string; observed: Observation }
  assessment?: Versioned & { result: string; testRef: string }
  repairAccounting?: { version: number; previous: number; excluded: string[]; reason: string }
}
export type { Ticket as FollowupTicket, Observation as RuntimeObservation }
interface PastEvent {
  event: string
  rev: number
  op: string
  result?: string
  reviewed?: boolean
  confirmed?: boolean
  completed?: boolean
  ref?: string
  results?: Record<string, CaseResult>
}
const qa = '测试工程师'
export const signature = (t: Ticket) =>
  createHash('sha256')
    .update(
      json.dumps(
        {
          cases: t.cases,
          steps: t.casePlan?.steps,
          criteria: t.criteria,
          checks: t.checks,
          build: t.build,
          environment: t.environment,
          version: t.version,
          candidate: t.candidate,
        },
        { sort_keys: true },
      ),
    )
    .digest('hex')

// A blocked verdict closes a test receipt, without destroying evidence already
// accepted for the candidate. Never use this reference to authorize a verdict.
function applicable(t: Ticket) {
  const r = t.caseReport,
    plan = t.casePlan,
    b = t.build
  if (
    !plan ||
    !r?.ref ||
    !r.file ||
    !t.candidate ||
    !b?.caseDesign ||
    b.validation !== 'runtime' ||
    t.verification ||
    !['test', 'blocked'].includes(t.stage) ||
    r.role !== qa ||
    t.tester !== qa ||
    ![r, plan, b].every((v) => v?.candidate === t.candidate && v.version === t.version) ||
    b.head !== t.workspace?.head ||
    b.environment !== t.environment ||
    !equal(Object.keys(plan.steps || {}).sort(), Object.keys(t.cases || {}).sort()) ||
    (r.scopeHash && r.scopeHash !== signature(t))
  )
    return false
  if (t.testRef === r.ref) return true
  return (
    !t.testRef &&
    t.assessment?.result === 'BLOCKED' &&
    t.assessment.testRef === r.ref &&
    t.assessment.version === t.version &&
    t.assessment.candidate === t.candidate &&
    t.runtimeProof?.ref === r.ref &&
    t.runtimeProof.candidate === t.candidate &&
    equal(t.runtimeProof.observed, r.observed) &&
    !!r.observed
  )
}
export function followup(t: Ticket) {
  if (!applicable(t) || !t.caseReport || !t.cases) return
  const r = t.caseReport,
    cases = t.cases
  const pending = Object.keys(cases).filter(
    (id) => r.results?.[id]?.status !== 'PASS' || r.results[id].via !== cases[id].via || !r.refs?.[id],
  )
  if (!pending.length) return
  const observed = r.observed
  return {
    pending,
    passed: Object.keys(t.cases).length - pending.length,
    baseline: observed?.pid
      ? { pid: observed.pid, deployment: observed.deployment, artifact: observed.artifact }
      : undefined,
    note: '仅补缺口，保留原始来源。核对实际进程与产物再上报观测。基线改变时不可沿用。',
  }
}

function observationMatches(prior: Observation, now: Observation) {
  if (equal(prior, now)) return true
  // A new observation can add an artifact digest to the same live process.
  return (
    !!prior?.pid &&
    !!prior.stamp &&
    !prior.artifact &&
    !!now?.artifact &&
    !!now.digest &&
    equal({ ...prior, artifact: now.artifact, digest: now.digest }, now)
  )
}
export function inherits(t: Ticket, j: TestJob) {
  const r = t.caseReport
  return (
    !j.fullRetest &&
    t.stage === 'test' &&
    applicable(t) &&
    !!r &&
    j.role === r.role &&
    !!j.before &&
    !!j.after &&
    observationMatches(r.observed, j.before) &&
    validPair(j)
  )
}
export function canRestart(j: TestJob, before: Observation | undefined, after: Observation | undefined) {
  return (
    !!j.restartCase &&
    j.role === qa &&
    j.environmentMode === 'exclusive' &&
    !!before?.artifact &&
    !!before.digest &&
    !!before.pid &&
    !!before.stamp &&
    !!after?.pid &&
    !!after.stamp &&
    before.stamp < after.stamp &&
    equal({ ...before, pid: after.pid, stamp: after.stamp }, after)
  )
}
export function validPair(job: TestJob) {
  return (
    !!job.before &&
    !!job.after &&
    (equal(job.before, job.after) || (job.restartObserved === true && canRestart(job, job.before, job.after)))
  )
}
export function verifyAfter(job: TestJob, after: Observation) {
  if (equal(job.before, after)) return
  if (!job.before?.pid) throw new Error('缺少重启前进程')
  ensure(
    canRestart(job, job.before, after),
    '运行版本变化。普通实测必须前后一致，指定重启仅允许同产物、同部署说明且进程更新。',
  )
  ensure(processStamp(job.before.pid) !== job.before.stamp, '原进程仍在运行，不能登记重启')
  job.restartObserved = true
}
export function validateResults(t: Ticket, j: TestJob, results: Record<string, CaseResult>) {
  if (j.restartCase && results[j.restartCase]?.status === 'PASS') {
    ensure(j.restartObserved && canRestart(j, j.before, j.after), '重启项缺同产物重启前后证据，不可判通过')
  }
  const missing = Object.keys(t.cases || {}).filter((id) => !Object.hasOwn(results, id))
  if (!missing.length) return
  const plan = followup(t)
  ensure(plan && inherits(t, j), '缺少同候选同运行基线的旧回执，不得覆盖历史。请核实版本后补全逐项结果')
  const gaps = plan!.pending.filter((id) => missing.includes(id))
  ensure(!gaps.length, '补验还缺 ' + gaps.join('、') + '，未执行填 UNTESTED，受阻填 BLOCKED')
}

// An incomplete test is not a product defect. Only reproduced failures can
// consume a development round.
export function validateFailure(t: Ticket, x: { result: string; failed?: string[] }) {
  if (!t.build?.caseDesign || t.verification || x.result !== 'FAIL') return
  const report = t.caseReport
  if (!report) throw new Error('缺少当前候选的测试回执')
  ensure(
    report?.ref &&
      t.testRef === report.ref &&
      report.candidate === t.candidate &&
      report.version === t.version,
    '缺少当前候选的测试回执',
  )
  const confirmed = new Set(
    Object.entries(t.cases || {})
      .filter(([k, c]) => report.results?.[k]?.status === 'FAIL' && report.results[k].via === c.via)
      .map(([, c]) => c.ac),
  )
  ensure(confirmed.size > 0, '本轮没有实测失败，缺证请补验或裁定 BLOCKED，不计开发返工')
  ensure(
    Array.isArray(x.failed) && x.failed.every((ac: string) => confirmed.has(ac)),
    'failed 仅可填有实测 FAIL 的验收项，阻塞和未测单列',
  )
}
// Older coordinators mixed incomplete tests with product repairs. Reconcile
// only a fully traceable set for this version when the owner resumes the card.
export function reconcileRounds(t: Ticket, db: Connection) {
  if (
    !db ||
    t.stage !== 'blocked' ||
    t.previous !== 'test' ||
    !followup(t) ||
    !t.rounds ||
    t.repairAccounting?.version === t.version
  )
    return
  const events: PastEvent[] = db
    .execute("SELECT data FROM events WHERE item=? AND json_extract(data,'$.version')=? ORDER BY rowid", [
      t.item,
      t.version,
    ])
    .map(([raw]: [string]) => json.loads(raw))
  const tests = events.filter((e) => e.op === 'verdict' && e.result === 'FAIL')
  if (tests.length !== t.rounds) return
  const excluded: string[] = []
  for (const verdict of tests) {
    const receipt = events.find(
      (e) =>
        e.op === 'release' &&
        e.rev + 1 === verdict.rev &&
        e.completed === true &&
        e.confirmed === true &&
        e.results,
    )
    if (
      !receipt ||
      !receipt.results ||
      !receipt.ref ||
      !verdict.event ||
      !verdict.reviewed ||
      !equal(Object.keys(receipt.results).sort(), Object.keys(t.cases || {}).sort())
    )
      return
    const statuses = Object.values(receipt.results).map((v) => v.status)
    if (!statuses.every((s) => ['PASS', 'BLOCKED', 'FAIL', 'UNTESTED'].includes(s))) return
    if (!statuses.includes('FAIL') && statuses.some((s) => s === 'BLOCKED' || s === 'UNTESTED'))
      excluded.push(verdict.event)
  }
  if (!excluded.length) return
  t.repairAccounting = {
    version: t.version,
    previous: t.rounds,
    excluded,
    reason: '已核对原测试回执，仅缺验证条件的轮次不计开发返工',
  }
  t.rounds -= excluded.length
}
