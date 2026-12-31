import { check_chat, val } from './fields'
import { scopeKey } from './session-policy'
import { acceptTransfer } from './transfer'
import { HOLD } from '../engine/queue-policy'
import { now, save_proof } from './task-helpers'
import { QA, REVIEWER } from './roles'
import { finishReview } from './code-review'
import { waits } from './assignment'
import { at, ensure, equal, nonempty, type Connection } from './runtime'
import * as accounts from './account_pool'
import * as casebook from './casebook'
import * as delivery from './delivery-evidence'
import { validPair } from './followup'
import * as receipt from './handoff'
import * as recovery from './recovery'
import * as restart from './restart'
import { track_scope } from './routing_policy'
import type { DispatchJob, TransitionEvent, TransitionTask, WaitingJob } from './transition-types'

type Attach = TransitionEvent<'attach'>
type Release = TransitionEvent<'release'>

export function checked(t: TransitionTask, event: TransitionEvent<'checked'>): null {
  const key: string = val(event, 'job')
  const stops = t.checkStop
  ensure(stops && Object.hasOwn(stops, key), '缺少对应中断记录')
  const job: DispatchJob = at(stops, key)
  ensure(job.ref === val(event, 'ref'), '原派工引用不符')
  t.next = val(event, 'note')
  if (job.reviewReport) ensure(event.completed === true, '已登记的代码审查回执须核实后保留，不得丢弃或另派')
  if (Object.hasOwn(event, 'recover')) recovery.recover(t, event, key, job)
  if (event.completed === true) {
    ensure(!HOLD.has(t.stage), '暂停或阻塞期间不得补记交付，恢复后重新核验')
    if (nonempty(t.verification) && (t.stage === 'build' || t.stage === 'fix')) {
      delivery.inline_release(t, job, event)
    }
    if (job.role === REVIEWER) finishReview(t, job)
    acceptTransfer(t, job)
    receipt.record(t, job, event)
    if (job.restartFor) restart.complete(t, job, { completed: true, services: event.services ?? {} })
    save_proof(t, job, true)
  }
  delete stops?.[key]
  if (!nonempty(stops)) delete t.checkStop
  return null
}

const escalationFields = new Set([
  'op',
  'event',
  'item',
  'version',
  'rev',
  'run',
  'job',
  'taskId',
  'ref',
  'stopReason',
])

export function escalation(t: TransitionTask, event: TransitionEvent<'escalation'>): null {
  ensure(
    Object.keys(event).every((key) => escalationFields.has(key)),
    '异常事件只登记关联标识和原因，不收原始输出',
  )
  const key: string = val(event, 'job')
  const job = t.jobs[key]
  ensure(
    Object.hasOwn(t.jobs, key) &&
      nonempty(job) &&
      !Object.hasOwn(job, 'chat') &&
      job.ref === val(event, 'ref') &&
      val(event, 'run') === t.run &&
      val(event, 'taskId') === job.taskId,
    '非本次在途 Worker 事件，先核实原 Run、任务和派工',
  )
  const stopReason: string = val(event, 'stopReason', 64)
  ensure(/^[a-zA-Z0-9_-]+$/.test(stopReason) && /[a-zA-Z0-9]/.test(stopReason), '无效的停止原因')
  job.attention = { event: at(event, 'event'), stopReason, at: now() }
  return null
}

function attachChat(t: TransitionTask, event: Attach, rows: readonly TransitionTask[], job: DispatchJob) {
  const chat: string = check_chat(t, job.role, val(event, 'chat'), rows, job)
  const routes = (t.chats ??= {})
  ensure(
    !Object.hasOwn(job, 'target') || job.target === 'new' || job.target === chat,
    '回执目标与预留聊天不符',
  )
  if (job.target === 'new') {
    ensure(!t.usedChats?.includes(chat), '新会话回执指向已用聊天，请核实真实收件人')
  }
  if (Object.hasOwn(routes, job.role) && routes[job.role] !== chat && !job.replacementReason) {
    val(event, 'replacementReason')
  }
  job.chat = chat
  routes[job.role] = chat
  ;(t.chatScopes ??= {})[job.role] = { key: scopeKey(t), version: t.version }
  t.usedChats = [...new Set([...(t.usedChats ?? []), chat])].sort()
}

export function attach(t: TransitionTask, event: Attach, rows: readonly TransitionTask[]): null {
  const key: string = val(event, 'job')
  ensure(Object.hasOwn(t.jobs, key), '找不到该任务，核对旧回执')
  const job = t.jobs[key]
  const ref: string = val(event, 'ref')
  ensure(
    !job.ref && !rows.some((row) => Object.values(row.jobs).some((other) => other.ref === ref)),
    '重复派工引用',
  )
  if (job.parentRef) {
    ensure(
      !Object.hasOwn(event, 'chat') && Object.hasOwn(event, 'taskId') && !ref.startsWith('msg_'),
      '辅助任务请关联真实 Task 和 Dispatch',
    )
  } else if (t.coordinatorChat && Object.hasOwn(job, 'target')) {
    ensure(!ref.startsWith('ctx_') && !ref.startsWith('dispatch:'), '岗位派工必须关联原始 Bot 消息')
  }
  if (Object.hasOwn(event, 'chat') || Object.hasOwn(job, 'target')) attachChat(t, event, rows, job)
  if (Object.hasOwn(event, 'taskId')) {
    ensure(!Object.hasOwn(job, 'chat'), '定向 Bot 关联原消息，Worker 关联 Task')
    job.taskId = val(event, 'taskId')
  }
  t.attemptCount = (t.attemptCount ?? 0) + 1
  job.ref = ref
  delete job.sendFailed
  delete job.dispatchEvent
  job.progressAt = now()
  track_scope(t, job)
  recovery.attach(t, job)
  if (!job.previousRef) {
    const checkpoint: NonNullable<DispatchJob['checkpoint']> = at(job, 'checkpoint')
    checkpoint.at = now()
    checkpoint.done = '已派工，等待执行证据'
  }
  return null
}

function requireStopped(t: TransitionTask, event: Release, key: string, job: DispatchJob) {
  ensure(
    typeof job.ref === 'string' && job.ref === event.ref && event.confirmed === true,
    '核对派工引用及实际停止证据',
  )
  if (job.chat) {
    const pending: Record<string, WaitingJob> = waits(t)
    const groups = [t.jobs, pending, t.checkStop ?? {}, t.handoffs ?? {}]
    ensure(
      !groups.some((group) =>
        Object.values<DispatchJob | WaitingJob>(group).some((child) => child.parentRef === job.ref),
      ),
      '先核实并结束关联辅助任务，再释放岗位派工',
    )
  }
  restart.assertFree(t, key)
  if (job.restartFor) restart.currentTarget(t, job)
}

function recordCompleted(t: TransitionTask, event: Release, job: DispatchJob) {
  acceptTransfer(t, job, event.transfer)
  const runtimeTest = t.build?.validation === 'runtime' && t.stage === 'test' && job.role === at(t, 'tester')
  if (runtimeTest) ensure(validPair(job), '缺少本次运行验收的前后观测，未完成请如实停操')
  if (nonempty(t.verification) && (t.stage === 'build' || t.stage === 'fix')) {
    delivery.inline_release(t, job, event)
  }
  if (job.receipt) {
    ensure(
      Object.entries(job.receipt).every(([key, value]) =>
        equal(Object.hasOwn(event, key) ? Reflect.get(event, key) : null, value),
      ),
      '必须沿用原测试岗已登记的逐项回执',
    )
  }
  if (t.stage === 'test' && job.role === QA && casebook.required(t)) {
    ensure(casebook.valid(t) && nonempty(event.results), '需已冻结用例和逐项 results，未执行用 UNTESTED')
  }
  if (job.role === REVIEWER) finishReview(t, job)
  // A partial retest merges the previous proof, so only replace it afterwards.
  receipt.record(t, job, event)
  if (job.restartFor) restart.complete(t, job, { completed: true, services: event.services ?? {} })
  if (runtimeTest && job.after) {
    t.runtimeProof = { ref: job.ref, observed: job.after, candidate: t.candidate }
  }
}

export function release(t: TransitionTask, event: Release, db: Connection | null): null {
  const key: string = val(event, 'job')
  ensure(Object.hasOwn(t.jobs, key), '找不到该任务，核对旧回执')
  const job = t.jobs[key]
  requireStopped(t, event, key, job)
  t.next = val(event, 'note')
  const completed = Object.hasOwn(event, 'completed') ? event.completed : false
  ensure(typeof completed === 'boolean' && (!completed || job.ref), '交付必须有实际派工引用和布尔完成标记')
  if (job.receipt && t.stage === 'test')
    ensure(completed, '已登记的实测结果须原样接收。未通过或未测按真实结果裁决，不可丢弃回执')
  if (completed) recordCompleted(t, event, job)
  else receipt.record(t, job, event)
  accounts.release(db, t, job, event)
  if (job.ref) {
    if (!completed && !(job.accountPool && event.accountStatus === 'online'))
      recovery.record_stop(t, key, job)
    t.lastStep = {
      job: key,
      role: job.role,
      ref: job.ref,
      stage: t.stage,
      candidate: t.candidate,
      checkpoint: job.checkpoint ?? null,
      completed: completed === true,
      note: t.next,
    }
  }
  save_proof(t, job, completed)
  if (completed && t.stage === 'test' && job.role === QA && casebook.required(t)) {
    const report: NonNullable<TransitionTask['caseReport']> = at(t, 'caseReport')
    report.file = casebook.publish(db, t, true)
  }
  delete t.jobs[key]
  return null
}
