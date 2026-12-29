import { isDeepStrictEqual } from 'node:util'
import { iso } from '../engine/store'
import { ready as readyAccounts } from './account_pool'
import { ensure, nonempty, ValueError } from './collections'
import { get, put } from './projects'
import { markReady } from './restart'
import type { Connection } from './runtime'
import type { DispatchJob, Placement, TransitionTask, WaitingJob } from './transition-types'

export const MAX_RECOVERIES = 2
export const PLACEMENT_FIELDS = [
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
] as const satisfies readonly (keyof Placement)[]
export const REASONS = new Set(['chat-unavailable', 'process-exited', 'context-full', 'transport-restored'])
export const SENSITIVE =
  /(?:bearer\s+\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\s*[:=：]|https?:\/\/[^/\s]*@)/i
export function check(expr: unknown, err: string) {
  ensure(expr, err)
  return null
}

interface Progress {
  op?: string
  job?: string
  ref?: string
  done?: string
  next?: string
  sideEffects?: string
  evidence?: string
  restartReady?: boolean
}
const checkpointFields = new Set([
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
function checkpointText(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > 400 || SENSITIVE.test(value))
    throw new ValueError('检查点须为脱敏短文本，填写 done、next、sideEffects，可附 evidence')
  ensure(
    !/\?{3,}|\ufffd/.test(value),
    '检查点疑似编码丢失，按 context-manager 用 UTF-8 重记本条进度，不要重发业务请求',
  )
  return value.trim()
}
export function progress(t: TransitionTask, x: Progress, ts: string) {
  ensure(
    Object.keys(x).every((k) => checkpointFields.has(k)),
    '检查点仅接受简明进展字段',
  )
  const job = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : undefined
  if (!job?.ref || job.ref !== x.ref) throw new ValueError('非在途派工，不能更新检查点')
  const entry = {
    done: checkpointText(x.done),
    next: checkpointText(x.next),
    sideEffects: checkpointText(x.sideEffects),
    ...(Object.hasOwn(x, 'evidence') ? { evidence: checkpointText(x.evidence) } : {}),
    at: ts,
  }
  if (x.restartReady === true) markReady(t, job)
  job.checkpoint = entry
  job.progressAt = ts
  delete job.attention
  return null
}

type Interrupted = DispatchJob & { attempts?: number; flowStage?: number; flowRevision?: string }
type Handoff = WaitingJob & {
  attempts?: number
  taskId?: string
  checkpoint?: DispatchJob['checkpoint']
  ref?: string
  reason?: string
}
const stopFields = [
  'chat',
  'before',
  'restartRef',
  'flowStage',
  'flowRevision',
  'after',
  'smokeBaseline',
  'reviewReport',
  'accountPool',
  'accounts',
  'checkpoint',
  'account',
  'attempts',
  'taskId',
  'parentRef',
  ...PLACEMENT_FIELDS,
] as const
export function record_stop(t: TransitionTask, key: string, j: Interrupted) {
  const stop: Interrupted = { role: j.role, ref: j.ref, resources: j.resources }
  for (const field of stopFields) if (Object.hasOwn(j, field)) Object.assign(stop, { [field]: j[field] })
  const stops = (t.checkStop ??= {})
  Object.defineProperty(stops, key, { value: stop, writable: true, enumerable: true, configurable: true })
  return null
}

export function recover(
  t: TransitionTask,
  x: { recover?: string; completed?: boolean; note: string },
  job: string,
  stop: Interrupted,
) {
  ensure(['plan', 'build', 'diagnose', 'fix', 'test'].includes(t.stage), '暂停期间不能自动接管')
  ensure(x.recover && REASONS.has(x.recover), '仅限已核实的技术中断，授权、安全限制或结果未知请单独处理')
  ensure(!x.completed, '已完成的任务不能另派接管')
  ensure(stop.resources?.length, '缺少原资源记录，先核对原派工')
  ensure(x.note?.trim(), '先核实实际落盘和副作用')
  const { role, ref, attempts = 0 } = stop
  if (attempts >= MAX_RECOVERIES) {
    const limits = (t.recoveryLimit ??= {})
    limits[role] = { job, ref }
    t.next = '连续技术接管已达上限，请负责人核实并报告，不再自动派工'
    if (!nonempty(t.jobs)) {
      t.previous = t.stage
      t.stage = 'decision'
    }
    return null
  }
  const resources = stop.resources.filter((a) => a !== stop.account && !stop.accounts?.includes(a))
  const fields = ['checkpoint', 'accountPool', 'taskId', 'parentRef', ...PLACEMENT_FIELDS] as const
  const carry = Object.fromEntries(fields.filter((k) => Object.hasOwn(stop, k)).map((k) => [k, stop[k]]))
  // An auxiliary worker deliberately persists a null chat, since it keeps the original Task.
  const handoff = {
    ...carry,
    job,
    role,
    ref,
    resources,
    attempts: attempts + 1,
    reason: x.recover,
    chat: stop.chat ? 'new' : null,
    verified: x.note,
  }
  const handoffs = (t.handoffs ??= {})
  Object.assign(handoffs, { [role]: handoff })
  return null
}
interface Reservation extends Placement {
  job?: string
  role?: string
  parentRef?: string
  chat?: string
  replacementReason?: string
  accountPool?: string
  resources?: string[]
}
export function resume_fields<T extends Reservation>(t: TransitionTask, x: T, role: string, job: string): T {
  const h: Handoff | undefined = t.handoffs?.[role]
  ensure(!Object.hasOwn(t.recoveryLimit ?? {}, role), '技术接管达到上限，需要明确决定')
  ensure(!Object.entries(t.handoffs ?? {}).some(([r, v]) => v.job === job && r !== role), '请按原岗位接管')
  if (!h) return x
  ensure(h.job === job, '技术接管沿用原任务号')
  const result = { ...x }
  if (h.parentRef) {
    if (!Object.hasOwn(result, 'parentRef')) result.parentRef = h.parentRef
    ensure(result.parentRef === h.parentRef, '辅助任务接管不得更换岗位派工')
  }
  if (h.chat) {
    ensure(!Object.hasOwn(result, 'chat') || result.chat === 'new', '技术接管请另开同岗位聊天')
    result.chat = 'new'
    result.replacementReason = h.reason
  } else ensure(!Object.hasOwn(result, 'chat'), 'Worker 在原 Task 按 Orca 的重试规则续跑')
  for (const field of PLACEMENT_FIELDS) {
    if (!Object.hasOwn(h, field)) continue
    if (!Object.hasOwn(result, field)) Object.assign(result, { [field]: h[field] })
    ensure(isDeepStrictEqual(result[field], h[field]), '技术接管必须保留原环境、数据与构建条件')
  }
  if (h.accountPool && !Object.hasOwn(result, 'accountPool')) result.accountPool = h.accountPool
  ensure((h.accountPool ?? null) === (result.accountPool ?? null), '不能更换原账号池')
  if (h.resources?.length && !Object.hasOwn(result, 'resources')) result.resources = h.resources
  return result
}

export function attach(t: TransitionTask, job: Interrupted) {
  const h: Handoff | undefined = t.handoffs?.[job.role]
  if (h) {
    if (h.taskId) ensure(job.taskId === h.taskId && !job.chat, 'Worker 接管须关联原 Task')
    job.attempts = h.attempts
    job.previousRef = h.ref
    if (h.checkpoint) job.checkpoint = h.checkpoint
    delete t.handoffs?.[job.role]
  }
  if (!nonempty(t.handoffs)) delete t.handoffs
  return null
}

const handoverFields = [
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
] as const
export function handover(t: object): Record<string, unknown> {
  return Object.fromEntries(
    handoverFields.filter((k) => Object.hasOwn(t, k)).map((k) => [k, Reflect.get(t, k)]),
  )
}

interface PatrolMemo {
  signature: unknown
  count: number
  at: string
}
type Task = TransitionTask & { updated: string }
// Never read the message queue. Debounce unchanged cases and limit wake-ups.
export function due(db: Connection, rows: readonly Task[], now: { valueOf(): number }, claim = false) {
  const ready = new Set(readyAccounts(db, rows))
  const out = []
  function age(stamp?: string) {
    const then = Date.parse(stamp ?? '')
    if (!Number.isFinite(then)) throw new ValueError('日期格式不正确')
    return Math.max(0, Math.trunc((now.valueOf() - then) / 1000))
  }
  for (const t of rows) {
    const { item, rev, stage, jobs } = t
    if (
      ['done', 'canceled', 'decision', 'paused'].includes(stage) ||
      (nonempty(t.recoveryLimit) && !nonempty(jobs))
    )
      continue
    const slow = Object.entries(jobs)
      .map(([key, j]) => ({
        key,
        ref: j.ref,
        at: j.progressAt ?? j.since,
        seconds: age(j.progressAt ?? j.since),
      }))
      .filter((j) => j.seconds >= 300)
    let reason: string
    if (slow.length) reason = slow.some((j) => j.seconds >= 900) ? 'check-environment' : 'check-running'
    else if (ready.has(item)) reason = 'recheck-queue'
    else if (nonempty(jobs) || age(t.updated) < 300) continue
    else if (nonempty(t.checkStop)) reason = 'verify-stop'
    else if (stage === 'blocked') reason = 'check-dependency'
    else if (nonempty(t.accountWait)) continue
    else reason = 'check-coordinator'
    const name = 'patrol:' + item
    const memo = get<PatrolMemo>(db, name)
    const markers = slow
      .map((j) => [j.key, j.ref, j.at] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    const signature = [t.version, stage, markers.length ? markers : rev]
    const count = memo && isDeepStrictEqual(memo.signature, signature) ? memo.count : 0
    if (count >= 2 || (count && age(memo?.at) < 600)) continue
    if (claim) put(db, name, { signature, count: count + 1, at: iso(now.valueOf()) })
    out.push({ item, rev, reason, staleJobs: slow.map((j) => j.key), attempt: count + 1 })
  }
  return out
}
