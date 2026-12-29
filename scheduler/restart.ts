import { ensure, processStamp, fileDigest, Path } from './runtime'
import type { RuntimeObservation } from './followup'

interface Artifact extends RuntimeObservation {
  pid: number
  stamp: bigint
  artifact: string
  digest: string
}
interface RestartResult {
  ref: string
  pid: number
  role: string
  state: string
}
interface Job {
  role: string
  ref: string
  chat?: string
  environmentMode?: string
  resources: string[]
  restartCase?: string
  restartFor?: string
  restartRef?: string
  restartReady?: boolean
  restartResult?: RestartResult
  before?: Artifact | (RuntimeObservation & { artifact?: never })
  after?: unknown
  receipt?: unknown
}
type LinkedJob = Pick<Job, 'role' | 'restartFor'>
export type { Job as RestartJob }
interface Request {
  stage: string
  mode: string
  item: number
  coordinatorChat?: string
  run: string
  version: number
  candidate: string
  environment?: string
  build?: { candidate: string; version: number; head: string; environment: string }
  workspace?: { head: string }
  jobs: Record<string, Job>
  slotWait?: Record<string, LinkedJob>
  checkStop?: Record<string, LinkedJob>
  handoffs?: Record<string, LinkedJob>
  chats?: Record<string, string>
  services?: Record<string, { stamp: bigint }>
}
interface Dispatch {
  job: string
  role: string
  restartFor: string
  chat?: string
  environmentMode?: string
  resources?: string[]
  buildTool?: string
  accountPool?: string
  system?: string
  dataMode?: string
  testData?: unknown
  parentRef?: string
  jointCheck?: boolean
}
interface Completion {
  completed: boolean
  services: Record<string, { action: string; pid: number; state: string }>
}

const qa = '测试工程师'
const maintainers = ['实施运维工程师', '前端工程师', '后端工程师']

// The test job keeps the lease and both browser identities. Its child receives
// only permission to restart the pinned local artifact, never the identities.
export function markReady(t: Request, j: Job) {
  ensure(
    t.stage === 'test' &&
      j.role === qa &&
      j.environmentMode === 'exclusive' &&
      j.restartCase &&
      j.before?.digest &&
      j.before?.stamp &&
      j.chat &&
      j.ref &&
      !j.after &&
      !j.receipt &&
      !j.restartResult,
    '先在原测试派工记录本机产物与运行进程，只在准备好重启时交接',
  )
  j.restartReady = true
}

function linked(t: Request, job: string) {
  return [
    ...Object.values(t.jobs),
    ...Object.values(t.slotWait ?? {}),
    ...Object.values(t.checkStop ?? {}),
    ...Object.values(t.handoffs ?? {}),
  ].some((child) => child.restartFor === job)
}

export function assertFree(t: Request, job: string) {
  ensure(!linked(t, job), '原测试岗须等待重启执行人交付或核实停止，不能提前释放或登记后测')
}

export function assign(t: Request, x: Dispatch) {
  const q = t.jobs[x.restartFor]
  ensure(
    t.stage === 'test' &&
      t.mode === 'delivery' &&
      t.build?.candidate === t.candidate &&
      t.build.version === t.version &&
      t.build.head === t.workspace?.head &&
      t.build.environment === t.environment &&
      t.coordinatorChat &&
      q?.role === qa &&
      q.restartReady &&
      q.ref &&
      q.chat &&
      q.restartCase &&
      q.before?.artifact &&
      q.before.digest &&
      q.before.pid &&
      q.before.stamp &&
      q.environmentMode === 'exclusive' &&
      !q.after &&
      !q.receipt &&
      !q.restartResult,
    '重启须关联同一事项下已就绪的测试 job 和已核实的运行基线',
  )
  ensure(
    maintainers.includes(x.role) &&
      x.environmentMode === 'exclusive' &&
      !x.resources &&
      !x.buildTool &&
      !x.accountPool &&
      !x.system &&
      !x.dataMode &&
      !x.testData &&
      !x.parentRef &&
      !x.jointCheck,
    '只允许负责人指定原开发岗或实施运维岗执行本机同产物重启，不得附加资源、远程操作或构建',
  )
  ensure(
    x.role === maintainers[0] || (t.chats?.[x.role] && t.chats[x.role] === x.chat),
    '仅可交原开发岗或实施运维岗',
  )
  for (const bag of [t.jobs, t.slotWait, t.checkStop, t.handoffs]) {
    for (const [k, v] of Object.entries<LinkedJob>(bag || {})) {
      if (v.restartFor === x.restartFor)
        ensure(k === x.job && v.role === x.role && !t.jobs[k], '已有重启派工，先核实原回执')
    }
  }
  ensure(
    q.resources.some((k: string) => k.startsWith('service:')),
    '原验收没有服务独占权',
  )
  return q
}

export function currentTarget(t: Request, j: Job) {
  const q = j.restartFor ? t.jobs[j.restartFor] : undefined
  ensure(
    q?.restartReady && q.before?.artifact && q.ref === j.restartRef && !q.after && !q.restartResult,
    '原测试任务已变化，请先核对',
  )
  if (!q?.before?.artifact) throw new Error('缺少重启前观测')
  return { ...q, before: q.before, source: q }
}

export function pinned(t: Request, j: Job) {
  const q = currentTarget(t, j)
  const { artifact, digest, pid, stamp } = q.before
  ensure(
    processStamp(pid) === stamp && fileDigest([Path(artifact)]) === digest,
    '交接后进程或产物已变化，核对是否已重启，禁止再次执行',
  )
  return {
    case: q.restartCase,
    artifact,
    pid,
    only: '原进程相同启动参数的本机同产物重启，不改代码、配置或远端，不重打包。回传 services 并核实新进程与业务就绪状态。',
  }
}
export function readyTarget(t: Request) {
  for (const [job, q] of Object.entries<Job>(t.jobs || {})) {
    if (q.restartReady && q.role === qa && !q.after && !q.receipt && !linked(t, job)) {
      if (q.restartResult)
        return {
          job,
          ref: q.ref,
          chat: q.chat,
          action: '核实唤醒结果，原测试会话续验，不得重派或再次重启',
          result: q.restartResult,
        }
      return {
        job,
        ref: q.ref,
        case: q.restartCase,
        action:
          '负责人选实施运维岗或原开发岗。用 dispatch 传 restartFor 等于本测试 job，environmentMode=exclusive。原测试岗继续持有环境和账号。',
      }
    }
  }
}
export function complete(t: Request, j: Job, x: Completion) {
  const parent = currentTarget(t, j)
  const rows = Object.values(x.services || {})
  ensure(rows.length === 1, '仅交本轮指定服务的重启结果')
  const row = rows[0]
  if (!x.completed || row.action === 'failed') return
  const started = t.services?.[Object.keys(x.services)[0]]?.stamp
  ensure(
    row.action === 'restarted' &&
      row.pid &&
      ['ready', 'degraded'].includes(row.state) &&
      started !== undefined &&
      started > parent.before.stamp &&
      processStamp(row.pid) === started,
    '需要新的进程、实际健康状态和重启依据',
  )
  ensure(
    processStamp(parent.before.pid) !== parent.before.stamp &&
      fileDigest([Path(parent.before.artifact)]) === parent.before.digest,
    '旧进程仍运行或产物已变化，不能通知继续实测',
  )
  parent.source.restartResult = { ref: j.ref, pid: row.pid, role: j.role, state: row.state }
}
export function notify(
  t: Request,
  job: string,
  ref: string,
  send: (...argv: string[]) => { messageId?: string },
) {
  const q = t.jobs?.[job]
  if (
    t.stage !== 'test' ||
    !ref ||
    !q?.chat ||
    !q.ref ||
    q.after ||
    q.role !== qa ||
    q.restartResult?.ref !== ref ||
    !t.run ||
    q.chat !== t.chats?.[qa]
  )
    return
  const subject = '#' + t.item + ' · 原测试派工续验 · ' + job
  const body =
    '同一产物重启已回执，当前 PID ' +
    q.restartResult.pid +
    '，状态 ' +
    q.restartResult.state +
    '。核对进程与实际业务就绪后继续原 job ' +
    job +
    '、ref ' +
    q.ref +
    '，验证重启现象、observe after、清理、提交 test-results，终态回到原需求负责人。勿新建派工、重复重启。'
  try {
    const sent = send(
      'orchestration',
      'send',
      '--run',
      t.run,
      '--type',
      'question',
      '--to',
      'bot:' + qa,
      '--chat',
      q.chat,
      '--subject',
      subject,
      '--body',
      body,
    )
    if (sent?.messageId) return { job, delivered: true, messageId: sent.messageId }
  } catch {}
  return {
    job,
    pending: true,
    subject,
    note: '重启回执已保存，核对原测试会话消息。仅补缺失通知，不重启不重派',
  }
}
