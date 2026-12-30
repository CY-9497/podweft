import { it, expect, vi, afterEach } from 'vitest'
import { sandbox, insert, sample, stamp } from './fixture'
import { withDb } from '../engine/store'
import { pending, notifications } from '../engine/queue'
import { withLedger } from '../scheduler/ledger'
import { fresh } from '../scheduler/task-card'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const cli = vi.hoisted(() => vi.fn())
vi.mock('../host/cli', () => ({ runOrcaSync: cli }))
afterEach(() => {
  vi.restoreAllMocks()
  cli.mockReset()
})

async function fixture(step?: 'workspace' | 'integrate') {
  const p = sandbox()
  vi.resetModules()
  const { Path } = await import('../scheduler/paths')
  vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
  const schedule = await import('../scheduler/schedule')
  const { HOME } = await import('../scheduler/coord-host')
  expect(String(HOME)).toBe(p.base)
  const route = {
    coordinatorChat: 'child',
    item: 7,
    version: 1,
    job: step ?? 'dev',
    ...(step ? { step } : {}),
  }
  const extra =
    step === 'workspace'
      ? { workspaceWait: { mode: 'write' } }
      : step === 'integrate'
        ? { stage: 'integrate' }
        : { slotWait: { dev: { resources: [], since: 1 } } }
  writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ projects: { demo: { root: p.home } } }))
  insert(p, sample(7, { projectId: 'demo', priority: 'P1', coordinatorChat: 'child', ...extra }))
  withDb(p.db, (db) => notifications(db, [], [route]), 'write')
  const deliver = () => schedule.deliver(HOME, null, route)
  const read = () => withDb(p.db, pending)
  cli.mockReturnValueOnce({ chats: [{ id: 'home', self: true, home: true }, { id: 'child' }] })
  return { read, deliver, p, schedule }
}
it.each([{}, { messageId: ' ' }, { messageId: 42 }])(
  'never confirms an ambiguous mailbox response %j',
  async (receipt) => {
    const { read, deliver } = await fixture()
    cli.mockReturnValueOnce(receipt)
    expect(() => deliver()).toThrow(expect.objectContaining({ reason: 'orca_unconfirmed' }))
    expect(read()[0].status).toBe('verify')
    expect(deliver()).toMatch(/其他事件/)
    expect(cli).toHaveBeenCalledTimes(2)
  },
)
it('drops an obsolete unsent wake when the target version has changed', async () => {
  const { p, deliver, read } = await fixture()
  withDb(p.db, (db) => db.run("UPDATE tickets SET data=json_set(data,'$.version',2)"), 'write')
  expect(deliver()).toMatch(/已变化/)
  expect(read()).toEqual([])
  expect(cli).toHaveBeenCalledOnce()
})
it.each(['workspace', 'integrate'] as const)(
  'commits one claim before notifying a %s waiter',
  async (step) => {
    const { deliver, read } = await fixture(step)
    cli.mockImplementationOnce(() => {
      expect(read()[0].status).toBe('verify')
      expect(deliver()).toMatch(/其他事件/)
      return { messageId: 'msg_ok' }
    })
    expect(deliver()).toBe('已通知')
    expect(read()[0].status).toBe('sent')
    expect(cli).toHaveBeenCalledTimes(2)
  },
)
it('preserves uncertainty on timeout and never automatically retries it', async () => {
  const { deliver, read, p, schedule } = await fixture()
  cli.mockImplementationOnce(() => {
    throw Error('timeout')
  })
  expect(deliver).toThrow('timeout')
  expect(read()[0].status).toBe('verify')
  withLedger(p.base, true, schedule.reconcile)
  expect(deliver()).toMatch(/其他事件/)
  expect(cli).toHaveBeenCalledTimes(2)
})
it('does not defer a new version of a job because the previous version timed out', async () => {
  const { deliver, read, p, schedule } = await fixture()
  cli.mockReturnValueOnce({ messageId: 'msg_old' })
  deliver()
  withDb(
    p.db,
    (db) => {
      db.run("UPDATE config SET data=json_set(data,'$.since',0) WHERE name LIKE 'wake:%'")
      db.run("UPDATE tickets SET data=json_set(data,'$.version',2)")
    },
    'write',
  )
  withLedger(p.base, true, schedule.reconcile)
  expect(read()).toEqual([])
  expect(withDb(p.db, (db) => db.tickets()[0].slotWait.dev)).not.toHaveProperty('deferred')
})
it('expires a confirmed wake once without deleting its job', async () => {
  const { deliver, read, p, schedule } = await fixture()
  cli.mockReturnValueOnce({ messageId: 'msg_ok' })
  deliver()
  withDb(
    p.db,
    (db) => db.run("UPDATE config SET data=json_set(data,'$.since',0) WHERE name LIKE 'wake:%'"),
    'write',
  )
  withLedger(p.base, true, schedule.reconcile)
  expect(read()[0].status).toBe('verify')
  const [task] = withDb(p.db, (db) => db.tickets())
  expect(task.slotWait.dev.deferred).toBe(true)
  expect(withLedger(p.base, true, schedule.reconcile)).toEqual(read())
  expect(cli).toHaveBeenCalledTimes(2)
})
it('queues the entire pair when one identity is busy and preserves its order on retry', async () => {
  const p = sandbox()
  const pool = 'https://demo.invalid'
  const accounts = (users: string[]) =>
    writeFileSync(
      join(p.base, 'account-pools.json'),
      JSON.stringify({ authDomain: 'local', pools: { [pool]: users.map((user) => user + '/fixture') } }),
    )
  const { request } = await import('../scheduler/schedule')
  const { inventory } = await import('../scheduler/account-source')
  const t = fresh({ item: 1, project: 'demo', criteria: ['check'], title: 'task' }, stamp)
  const reserve = {
    op: 'reserve',
    job: 'verify',
    role: '测试工程师',
    note: 'check',
    accountPool: pool,
    accountCount: 2,
  } as const
  withLedger(p.base, true, (db) => {
    const choose = (resources: string[] = []) =>
      request(db, [t], t, reserve, 'verify', reserve.role, resources)
    accounts(['one'])
    expect(() => choose()).toThrow(/独立测试身份/)
    expect(() => choose(['account:other'])).toThrow(/重复指定/)
    accounts(['one', 'two'])
    const [one, two] = inventory(db)[pool]
    db.put('hold:' + one, { reason: 'unknown' })
    expect(choose()).toEqual([false, null])
    const wait = t.accountWait?.verify
    expect(wait?.accountCount).toBe(2)
    expect(choose()).toEqual([false, null])
    expect(t.accountWait?.verify.since).toBe(wait?.since)
    db.run('DELETE FROM config WHERE name=?', 'hold:' + one)
    expect(choose()).toEqual([true, [one, two]])
    expect(t.waitingGrant).toBe(true)
  })
})
it('preserves the previous dependency set on missing or cyclic prerequisites', async () => {
  const { depend, prerequisites } = await import('../scheduler/schedule')
  const make = (item: number) => fresh({ item, title: 'ticket', project: 'demo', criteria: ['work'] }, stamp)
  const a = make(1),
    b = make(2),
    c = make(3),
    all = [a, b, c]
  depend(a, { items: [2, 2] }, all)
  expect(a.dependsOn).toEqual([2])
  b.stage = 'done'
  expect(prerequisites(a, all)).toEqual([])
  b.version++
  expect(prerequisites(a, all)).toEqual([2])
  c.dependsOn = [1]
  for (const id of [3, 4]) {
    expect(() => depend(a, { items: [id] }, all)).toThrow(/循环/)
    expect(a.dependsOn).toEqual([2])
  }
})
