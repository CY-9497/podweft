import { type QueueTicket, type Wait } from '../engine/model'
import { Store } from '../engine/store'
import { ValueError, at, nonempty } from './collections'
import { requireConnection } from './registry'
import { plan } from './queue-snapshot'
import { holds, inventory } from './account-source'
import type { Connection } from './runtime'
import { encodeLedger } from '../engine/codec'
export { canonical, load, inventory, holds, assigned_login } from './account-source'

export function clear(db: Connection, account: string, event: string) {
  if (!account.startsWith('account:')) throw new ValueError('需给出原账号资源键')
  if (!event || holds(db)[account]?.event !== event) throw new ValueError('待核实记录已变更，请重新核实')
  db.execute('DELETE FROM config WHERE name=?', ['hold:' + account])
  return null
}
export function busy(data: readonly QueueTicket[]) {
  const result: Record<string, { item: number; job: string }> = {}
  for (const t of data)
    for (const [job, j] of Object.entries(t.jobs ?? {}))
      for (const a of j.resources ?? []) {
        if (a.startsWith('account:')) result[a] = { item: t.item, job }
      }
  return result
}
export function direct(db: Connection | null, resources: string[]) {
  const keys = resources.filter((s) => s.startsWith('account:'))
  if (!keys.length) return null
  const conn = requireConnection(db),
    blocked = holds(conn),
    pools = inventory(conn)
  const managed = new Set(Object.values(pools).flat())
  const domains = new Set(
    Object.entries(pools)
      .filter(([k]) => k.includes('://'))
      .flatMap(([, ids]) => ids.map((a) => a.split('/')[0])),
  )
  for (const a of keys) {
    if (Object.hasOwn(blocked, a)) throw new ValueError('账号待核实，不可直接使用')
    if (managed.has(a) || domains.has(a.split('/')[0]))
      throw new ValueError('池内身份请按权限范围使用 accountPool 申请')
  }
  return null
}
export function allocate(db: Connection | null, data: readonly QueueTicket[], name: string) {
  const conn = requireConnection(db),
    ids = inventory(conn)[name]
  if (!ids?.length) throw new ValueError('没有该范围的专用账号，请核实配置与权限，不改用其他身份')
  const unavailable = new Set([...Object.keys(busy(data)), ...Object.keys(holds(conn))])
  return ids.find((a) => !unavailable.has(a)) ?? null
}
type Task = { item: number; next: string; accountWait?: Record<string, Wait> }
type Job = { role: string; resources: string[]; ref: string; accountPool?: string }
export function release(
  db: Connection | null,
  t: Task,
  job: Job,
  x: { accountStatus?: string; event?: string; job: string; completed?: boolean },
) {
  const keys = job.resources.filter((a) => a.startsWith('account:'))
  if (!keys.length) return null
  const status = x.accountStatus === undefined ? (job.ref ? 'unknown' : 'unused') : x.accountStatus
  if (!['unused', 'logged-out', 'online', 'unknown'].includes(status))
    throw new ValueError('需说明本次账号退出情况')
  if (status === 'online' && (x.completed || !job.ref)) throw new ValueError('登录冲突不能当成交付')
  if (status === 'unknown' || status === 'online') {
    const store = new Store(requireConnection(db).db)
    for (const a of keys)
      store.run(
        'INSERT OR REPLACE INTO config VALUES(?,?)',
        'hold:' + a,
        encodeLedger({ event: at(x, 'event'), item: t.item, reason: status }),
      )
  }
  if (status === 'online' && job.accountPool)
    wait(
      t,
      x.job.trim(),
      job.accountPool,
      job.role,
      job.resources.filter((a) => !keys.includes(a)),
    )
  return null
}
export function wait(t: Task, job: string, pool: string, role: string, resources: string[]) {
  ;(t.accountWait ??= {})[job] = { pool, role, resources }
  t.next = '等待匹配的测试账号，释放或核实后重查'
  return null
}
export function clear_wait(t: Task, job: string) {
  if (t.accountWait) delete t.accountWait[job]
  if (!nonempty(t.accountWait)) delete t.accountWait
  return null
}
export function ready(db: Connection, data: readonly QueueTicket[]) {
  if (!data.some((t) => nonempty(t.accountWait))) return []
  const byId = new Map(data.map((t) => [t.item, t]))
  return [
    ...new Set(
      plan(db, data)
        .filter(([d]) => byId.get(d.item)?.accountWait?.[d.job])
        .map(([d]) => d.item),
    ),
  ]
}
export function status(db: Connection, data: readonly QueueTicket[]) {
  const pools = inventory(db),
    pending = holds(db),
    taken = busy(data)
  const keys = new Set([...Object.keys(pending), ...Object.keys(taken), ...Object.values(pools).flat()])
  const accounts = Object.fromEntries(
    [...keys]
      .sort()
      .map((key) => [
        key,
        taken[key]
          ? { state: 'busy', ...taken[key] }
          : pending[key]
            ? { state: 'verify', hold: pending[key] }
            : { state: 'free' },
      ]),
  )
  return {
    pools,
    accounts,
    ready: ready(db, data),
    waiting: data.filter((t) => nonempty(t.accountWait)).map((t) => t.item),
  }
}
