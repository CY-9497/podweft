export interface Notice {
  kind: 'results' | 'restart'
  state: 'pending' | 'unknown' | 'notified' | 'delivered'
  ref: string
  question: string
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
}
interface Work {
  stage: string
  jobs?: Record<string, TrackedJob>
  lastStep?: { completed: boolean; role: string }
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
    action: 'review',
    job,
    role: j.role,
    reason: '实测已登记，先核实原岗位已停止操作，再复核原回执',
    summary: summarize(j),
  }
}
// The panel only gets display states. Never include a message body, ref or login.
export function health(t: Work) {
  const jobs = Object.entries(t.jobs ?? {})
  const rows = jobs
    .map(([id, j]) => {
      const role = j.role
      if (!role) return
      if (j.attention) return { role, code: 'attention' }
      if (j.notice && (j.notice.kind === 'results' ? j.receipt : !j.after))
        return { role, code: j.notice.state }
      if (j.receipt) return { role, code: 'registered' }
      if (!j.ref && j.target) return { role, code: 'unbound' }
      if (j.restartReady && !j.after && !jobs.some(([, child]) => child.restartFor === id))
        return { role, code: j.restartResult ? 'unknown' : 'restart' }
    })
    .filter((r) => !!r)
  if (!jobs.length && t.lastStep?.completed) rows.push({ role: t.lastStep.role, code: 'reviewed' })
  else if (!rows.length && t.stage === 'blocked') rows.push({ role: '研发总负责人', code: 'blocked' })
  return rows
}
