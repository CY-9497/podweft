import { createHash } from 'node:crypto'
import type { Connection } from './runtime'
import { ensure, safeText } from './collections'
import { get, put } from './projects'

export const OPS = [
  'plan',
  'workspace',
  'reserve',
  'build',
  'candidate',
  'reopen',
  'revise',
  'review',
  'verdict',
  'change',
  'release',
]
interface Task {
  item: number
  coordinatorChat?: string
  rev: number
}
interface Attempt {
  op?: string
  rev?: number
  correction?: string
}
interface Failure {
  rev: number
  reason: string
  count: number
}
const prefix = (t: Task) => 'action-errors:' + t.item + ':'
export function key(t: Task | null | undefined, ev: Attempt, actor?: string | null) {
  if (!t || !actor || t.coordinatorChat !== actor || t.rev !== ev.rev || !ev.op || !OPS.includes(ev.op))
    return null
  return prefix(t) + ev.op
}
export function check(db: Connection, t: Task | null | undefined, ev: Attempt, actor?: string | null) {
  const name = key(t, ev, actor)
  if (!name || !t) return null
  const seen = get<Failure>(db, name)
  if (seen?.rev === t.rev && seen.count >= 2) {
    ensure(
      ev.correction,
      '连续两次失败，已停止该动作。向当前会话报告原因，不改全局配置、不代审批。仅在条件确已改变后传 correction 说明变化。',
      'action_stopped',
    )
    safeText(ev.correction, 240)
  }
  return name
}
export function record(db: Connection, name: string | null, t: Task, error: unknown) {
  if (!name) return null
  const old = get<Failure>(db, name)
  const reason = createHash('sha256')
    .update(error instanceof Error ? error.message : String(error))
    .digest('hex')
  const count = old?.rev === t.rev && old.reason === reason ? old.count + 1 : 1
  put(db, name, { reason, rev: t.rev, count })
  return count >= 2 ? '连续两次同类失败，停止重试并反馈负责人。不要读内部脚本、改项目配置或代审批。' : null
}
export function stopped(db: Connection, t: Task) {
  return OPS.filter((op) => {
    const row = get<Failure>(db, prefix(t) + op)
    return row?.rev === t.rev && row.count >= 2
  })
}
