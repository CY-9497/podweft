import type { QueueTicket, Destination } from '../engine/model'
import { pending as pendingRecords, notifications as recordNotifications, mirror } from '../engine/queue'
import { permits, unmet } from '../engine/queue-policy'
import { signal } from './coord-signal'
import { available, plan } from './queue-snapshot'
import { inventory, allocate } from './account_pool'
import { requireConnection, config } from './registry'
import { get, put } from './projects'
import { val } from './fields'
import { dump } from './task-helpers'
import { readTasks } from './read-tasks'
import { waits } from './assignment'
import { equal, ensure, at, nonempty, ValueError } from './collections'
import { type FilePath, type Connection } from './runtime'
import { withLedger } from './ledger'
import type { WaitingJob, TransitionTask, TransitionEvent } from './transition-types'
export { fences } from '../engine/queue-policy'
export { available, plan }
export const native = (db: Connection, n: number) => mirror(db, n) ?? {}
export const allowed = (db: Connection, t: QueueTicket) => permits(t, native(db, t.item))
export const prerequisites = (t: QueueTicket, data: readonly QueueTicket[]) =>
  unmet(t, new Map(data.map((d) => [d.item, d])))
export function depend(t: QueueTicket, x: { items: number[] }, data: readonly QueueTicket[]) {
  const targets = at(x, 'items') as number[]
  ensure(
    Array.isArray(targets) && targets.every(Number.isInteger) && !nonempty(t.jobs),
    '依赖使用事项编号数组，先结束在途工作',
  )
  const byId = new Map(data.map((o) => [o.item, o]))
  const pending = [...targets],
    seen = new Set<number>()
  while (pending.length) {
    const id = pending.pop()!,
      ticket = byId.get(id)
    if (!ticket || id === t.item) throw new ValueError('依赖不存在或形成循环')
    if (!seen.has(id)) {
      seen.add(id)
      pending.push(...(ticket.dependsOn ?? []))
    }
  }
  t.dependsOn = [...new Set(targets)].sort((a, b) => a - b)
  t.dependencyVersions = Object.fromEntries(targets.map((id) => [String(id), at(byId.get(id), 'version')]))
  return null
}
export function policy(db: Connection | null) {
  return { maxExecutors: 3, offerSeconds: 180, agingMinutes: 30, ...config(db).policy }
}
export function request(
  db: Connection | null,
  data: readonly TransitionTask[],
  t: TransitionTask,
  x: TransitionEvent<'reserve'>,
  job: string,
  role: string,
  resources: string[],
): [boolean, string | string[] | null] {
  const conn = requireConnection(db),
    old = waits(t)[job],
    local = policy(conn).localHosts ?? []
  for (const [i, a] of resources.entries()) {
    const match = /^(service(?:-read)?):([^/]+)\/(.*)$/.exec(a)
    if (match && local.includes(match[2])) resources[i] = match[1] + ':localhost/' + match[3]
  }
  const w: WaitingJob & { note: string } = {
    role,
    resources: [...resources],
    note: val(x, 'note'),
    since: old?.since ?? Date.now() / 1000,
  }
  for (const k of [
    'jointCheck',
    'accountCount',
    'restartCase',
    'restartFor',
    'fullRetest',
    'sharedLogic',
    'environmentMode',
    'chat',
    'replacementReason',
    'parentRef',
    'dataMode',
    'testData',
    'buildTool',
    'scope',
    'include',
  ])
    if (Object.hasOwn(x, k)) Reflect.set(w, k, Reflect.get(x, k))
  if (Object.hasOwn(x, 'accountPool')) {
    const pool = val(x, 'accountPool', 350)
    w.pool = pool
    ensure(!resources.some((a) => a.startsWith('account:')), '不能重复指定身份')
    allocate(conn, data, pool)
    if (w.accountCount === 2)
      ensure(
        new Set(inventory(conn)[pool]).size >= 2,
        '该站点未登记足够的独立测试身份，请保留跨身份缺口，不轮换试用',
      )
  }
  const choice = plan(conn, data, [t.item, job, w]).find(([d]) => d.item === t.item && d.job === job)
  if (!choice) {
    const queue = w.pool ? 'accountWait' : 'slotWait'
    ;(t[queue] ??= {})[job] = w
    const deps = prerequisites(t, data)
    t.next = deps.length ? '等待前置事项 ' + String(deps) : '等待执行名额或共享资源，释放后按原任务续派'
    return [false, null]
  }
  if (nonempty(old)) t.waitingGrant = true
  return [true, choice[1]]
}
export const pending = (db: Connection) => pendingRecords(db)
export function notifications(
  db: Connection,
  before: readonly Destination[],
  after: readonly Destination[],
  local: number | null = null,
) {
  return recordNotifications(db, before, after, local)
}

// Claim before leaving SQLite. An ambiguous host response must never trigger a second send.
export function deliver(home: FilePath, exe: string | null, dest: Destination) {
  const record = withLedger(home, true, (db) => {
    const record = pending(db).find((r) => r.status === 'pending' && equal(r.target, dest))
    if (!record) return
    record.status = 'verify'
    put(db, 'wake:' + record.id, record)
    return record
  })
  if (!record) return '已由其他事件处理'
  const sent = signal(exe, dest, (db) => available(db, readTasks(db)))
  withLedger(home, true, (db) => {
    const key = 'wake:' + record.id
    // The queue may have changed while the host was answering. Never
    // recreate a removed wake or overwrite a separately reviewed claim.
    if (!equal(get(db, key), record)) return
    if (sent) put(db, key, { ...record, status: 'sent' })
    else db.run('DELETE FROM config WHERE name=?', key)
  })
  return sent ? '已通知' : '已变化，无需唤醒'
}
export function reconcile(db: Connection) {
  const data = readTasks(db),
    before = available(db, data)
  const ttl = policy(db).offerSeconds
  for (const record of pending(db)) {
    if (record.status !== 'sent' || Date.now() / 1000 - record.since < ttl) continue
    const target = record.target,
      t = data.find((t) => t.item === target.item)
    if (!t || target.step || t.version !== target.version || t.coordinatorChat !== target.coordinatorChat)
      continue
    const w = waits(t)[target.job]
    if (w && !w.deferred) {
      Object.assign(w, { since: Date.now() / 1000, deferred: true })
      db.run('UPDATE tickets SET data=? WHERE id=?', dump(t), t.item)
      put(db, 'wake:' + record.id, { ...record, status: 'verify' })
    }
  }
  notifications(db, before, available(db, data))
  return pending(db)
}
