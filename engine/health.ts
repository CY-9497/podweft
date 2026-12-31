import type { Ticket } from './store'
export interface Notice {
  kind: 'results' | 'restart'
  state: 'pending' | 'unknown' | 'notified' | 'delivered'
  ref: string
  question: string
  marker?: string
  replyTo?: string
  from: string
  to: string
  version: number
  run: string
  candidate: string
  messageId?: string
}
export interface TrackedJob {
  role: string
  chat?: string
  ref?: string
  receipt?: { results?: Record<string, { status: string }> }
  notice?: Notice
  restartReady?: boolean
  restartResult?: { ref: string }
  restartFor?: string
  attention?: unknown
  after?: unknown
  taskId?: string
  target?: string
  since?: string
  sendFailed?: boolean
}
export interface PendingNotice {
  action: 'resume-notice'
  job: string
  ref: string
  role: string
}
interface Work {
  stage: string
  mode?: string
  slotWait?: Record<string, { restartFor?: string }>
  checkStop?: Record<string, { restartFor?: string }>
  handoffs?: Record<string, { restartFor?: string }>
  jobs?: Record<string, TrackedJob>
  lastStep?: { completed: boolean; role: string }
}
export function linked(t: Work, job: string) {
  return [t.jobs, t.slotWait, t.checkStop, t.handoffs].some((bag) =>
    Object.values(bag ?? {}).some((child) => child.restartFor === job),
  )
}
export function summarize(j: TrackedJob) {
  const values = Object.values(j.receipt?.results ?? {})
  const count = (s: string) => values.filter((row) => row?.status === s).length
  return {
    passed: count('PASS'),
    failed: count('FAIL'),
    blocked: count('BLOCKED'),
    untested: count('UNTESTED'),
  }
}
export function decision(t: Work) {
  if (t.stage !== 'test') return
  const pair = Object.entries(t.jobs ?? {}).find(([, job]) => job.receipt?.results)
  if (!pair) return
  const [job, j] = pair
  return {
    action:
      t.mode === 'report' && Object.keys(t.jobs ?? {}).length === 1 && !summarize(j).untested
        ? 'report'
        : 'review',
    job,
    role: j.role,
    reason: '实测已登记，先核实原岗位已停止操作，再复核原回执',
    summary: summarize(j),
  }
}
export function serviceState(r: { health?: string; state?: string }) {
  return /\b(?:DOWN|503|OUT_OF_SERVICE)\b/i.test(r.health ?? '') ? 'down' : (r.state ?? 'unknown')
}

// A reservation is durable before Orca sends and links the message. Only a
// valid, recent reservation can justify delaying an unlinked-message warning.
const linkWindow = 30_000
export function dispatchDeadline(j: TrackedJob, now: number) {
  if (!j.role || !j.target || j.ref || j.sendFailed || j.attention || j.receipt || !j.since) return
  const since = Date.parse(j.since)
  if (since <= now && now < since + linkWindow) return since + linkWindow
}
export function jobHealth(t: Work, id: string, j: TrackedJob, now = Date.now()) {
  if (!j.role) return
  if (j.attention) return 'attention'
  if (j.notice && (j.notice.kind === 'results' ? j.receipt : !j.after)) return j.notice.state
  if (j.receipt) return 'registered'
  if (!j.ref && j.target) {
    if (j.sendFailed) return 'sendFailed'
    return dispatchDeadline(j, now) !== undefined ? 'dispatching' : 'unbound'
  }
  if (j.restartReady && !j.after && !linked(t, id)) return j.restartResult ? 'unknown' : 'restart'
}

// The panel only gets display states. Never include a message body, ref or login.
export function health(t: Work, now = Date.now()) {
  const jobs = Object.entries(t.jobs ?? {})
  const rows = jobs
    .map(([id, j]) => {
      const code: string | undefined = jobHealth(t, id, j, now)
      if (code) return { role: j.role, code }
    })
    .filter((r) => !!r)
  if (!jobs.length && t.lastStep?.completed) rows.push({ role: t.lastStep.role, code: 'reviewed' })
  if (t.stage === 'blocked') rows.push({ role: '研发总负责人', code: 'blocked' })
  return rows
}
// Persist the intent in the same transaction as the result. A new job or a
// changed identity invalidates the intent, even if a human reuses a job name.
export function noticeTarget(t: Ticket, job: string, kind: Notice['kind'], ref: string): Notice | undefined {
  const j: TrackedJob | undefined = t.jobs?.[job]
  const lead = t.coordinatorChat
  if (
    !lead ||
    !t.run ||
    !t.version ||
    t.stage !== 'test' ||
    j?.role !== '测试工程师' ||
    !j.chat ||
    j.chat === lead ||
    t.chats?.[j.role] !== j.chat ||
    !j.ref ||
    !/^msg_[\w-]+$/.test(j.ref)
  )
    return
  const qa = kind === 'results'
  if (
    qa
      ? !j.receipt?.results || j.ref !== ref
      : !j.restartReady || j.after || j.receipt || j.restartResult?.ref !== ref
  )
    return
  return {
    kind,
    ref,
    question: j.ref,
    from: qa ? j.chat : lead,
    to: qa ? lead : j.chat,
    version: t.version,
    run: t.run,
    candidate: t.candidate,
    state: 'pending',
  }
}
export function matchesNotice(a: Notice, b: Notice) {
  return (
    a.kind === b.kind &&
    a.question === b.question &&
    a.ref === b.ref &&
    a.from === b.from &&
    a.to === b.to &&
    a.version === b.version &&
    a.run === b.run &&
    a.candidate === b.candidate
  )
}
export function currentNotice(t: Ticket, job: string): Notice | undefined {
  const notice: Notice | undefined = t.jobs?.[job]?.notice
  if (!notice || !['results', 'restart'].includes(notice.kind)) return
  const current = noticeTarget(t, job, notice.kind, notice.ref)
  if (current && matchesNotice(notice, current)) return notice
}
export function pendingNotice(t: Ticket): PendingNotice | undefined {
  if (t.stage !== 'test') return
  for (const job of Object.keys(t.jobs ?? {})) {
    const notice = currentNotice(t, job)
    if (notice?.state === 'pending')
      return {
        action: 'resume-notice',
        job,
        ref: notice.ref,
        role: notice.kind === 'restart' ? '研发总负责人' : '测试工程师',
      }
  }
}
