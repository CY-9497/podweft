import { afterEach, it, expect, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { withDb } from '../engine/store'
import { Connection, Path, CliError } from '../scheduler/runtime'
import * as host from '../scheduler/coord-host'
import { fresh } from '../scheduler/task-card'
import { attach, due, progress, record_stop, recover, resume_fields } from '../scheduler/recovery'
import * as errors from '../scheduler/action_errors'
import { inspect } from '../scheduler/turn_cleanup'
import { sandbox, insert, stamp } from './fixture'

const databases: Connection[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const db of databases.splice(0)) db.finish(false)
})
function scenario() {
  const p = sandbox(),
    db = new Connection(p.db)
  databases.push(db)
  const t = fresh({ item: 3, title: '查询', project: '测试', criteria: ['A'] }, stamp)
  Object.assign(t, {
    stage: 'build',
    rev: 4,
    run: 'run_3',
    coordinatorChat: randomUUID(),
    workspace: { mode: 'read', head: 'v1' },
  })
  t.jobs.read = {
    role: '后端工程师',
    chat: randomUUID(),
    ref: 'msg_read',
    resources: ['slot:3/read', 'service-read:local'],
    since: stamp,
  }
  return { p, t, db, job: t.jobs.read }
}
it('keeps only verified checkpoints and carries exact resources without borrowed identities', () => {
  const { t, job } = scenario()
  Object.assign(job, {
    attention: { event: 'a', at: stamp, stopReason: 'failed' },
    accountPool: 'pool',
    account: 'account:x/a',
    accounts: ['account:x/a', 'account:x/b'],
    fullRetest: false,
    scope: ['A'],
  })
  job.resources.push('account:x/a', 'account:x/b')
  const x = { job: 'read', ref: job.ref, done: '已记录', next: '复查', sideEffects: '无' }
  expect(() => progress(t, { ...x, ref: 'msg_stale' }, stamp)).toThrow('非在途')
  expect(() => progress(t, { ...x, done: '???' }, stamp)).toThrow('编码')
  expect(() => progress(t, { ...x, done: '口令：例子' }, stamp)).toThrow('脱敏')
  expect(job).toHaveProperty('attention')
  progress(t, x, stamp)
  expect(job).not.toHaveProperty('attention')
  record_stop(t, 'read', job)
  delete t.jobs.read
  const stopped = t.checkStop!.read
  recover(t, { recover: 'process-exited', note: '核实原岗已退出' }, 'read', stopped)
  const original = { job: 'read', role: job.role }
  const resume = (x: object) => resume_fields(t, { ...original, ...x }, job.role, 'read')
  expect(() => resume({ fullRetest: true })).toThrow('保留原环境')
  expect(() => resume({ accountPool: 'changed' })).toThrow('账号池')
  expect(() => resume({ chat: job.chat })).toThrow('另开')
  expect(resume({})).toMatchObject({
    accountPool: 'pool',
    scope: ['A'],
    fullRetest: false,
    chat: 'new',
    resources: ['slot:3/read', 'service-read:local'],
  })
  const next = { role: job.role, ref: 'msg_retry', resources: [] }
  attach(t, next)
  expect(next).toMatchObject({ previousRef: 'msg_read', attempts: 1, checkpoint: { done: '已记录' } })
  expect(t.handoffs).toBeUndefined()
})
it('halts automatic recovery at the retry limit and preserves an explicit decision', () => {
  const { t, job } = scenario()
  delete t.jobs.read
  const stop = { ...job, attempts: 2 }
  expect(() => recover(t, { recover: 'unconfirmed', note: '尚未核实' }, 'read', stop)).toThrow('技术中断')
  recover(t, { recover: 'context-full', note: '上下文已满' }, 'read', stop)
  expect(t).toMatchObject({
    stage: 'decision',
    previous: 'build',
    recoveryLimit: { [job.role]: { job: 'read', ref: job.ref } },
  })
  expect(() => resume_fields(t, {}, job.role, 'read')).toThrow('达到上限')
})
it('debounces unchanged patrols, limits attempts and resets when progress changes', () => {
  const { db, t, job } = scenario()
  const check = (seconds: number, claim = true) =>
    due(db, [t], new Date(Date.parse(stamp) + seconds * 1000), claim)
  expect(check(299)).toEqual([])
  expect(check(300, false)).toEqual([
    { item: 3, rev: 4, reason: 'check-running', staleJobs: ['read'], attempt: 1 },
  ])
  expect(check(300)).toMatchObject([{ attempt: 1 }])
  expect(check(899)).toEqual([])
  expect(check(900)).toMatchObject([{ attempt: 2, reason: 'check-environment' }])
  expect(check(1900)).toEqual([])
  job.progressAt = new Date(Date.parse(stamp) + 1600000).toISOString()
  expect(check(1900)).toMatchObject([{ attempt: 1, reason: 'check-running' }])
})
it('stops two identical errors only for the same coordinator, revision and operation', () => {
  const { db, t } = scenario()
  const event = { op: 'reserve', rev: 4 }
  expect(errors.check(db, t, event, 'someone')).toBeNull()
  const key = errors.check(db, t, event, t.coordinatorChat)
  expect(errors.record(db, key, t, Error('first'))).toBeNull()
  expect(errors.record(db, key, t, Error('second'))).toBeNull()
  expect(errors.record(db, key, t, Error('second'))).toContain('停止重试')
  expect(errors.stopped(db, t)).toEqual(['reserve'])
  expect(() => errors.check(db, t, event, t.coordinatorChat)).toThrow('连续两次失败')
  expect(errors.check(db, t, { ...event, correction: '条件已改变' }, t.coordinatorChat)).toBe(key)
  t.rev++
  expect(errors.stopped(db, t)).toEqual([])
  expect(errors.check(db, t, event, t.coordinatorChat)).toBeNull()
})

function cleanupScenario(writable = false) {
  const { p, t, job } = scenario()
  if (writable) job.resources.push('file:local')
  insert(p, t)
  const source = 'orca_session_id:' + t.coordinatorChat,
    dest = 'orca_session_id:' + job.chat
  const question = {
    id: job.ref,
    run_id: t.run,
    sequence: 1,
    type: 'question',
    from_handle: source,
    to_handle: dest,
  }
  const reply = {
    id: 'msg_marker',
    thread_id: job.ref,
    run_id: t.run,
    sequence: 2,
    type: 'status',
    delivered_at: stamp,
    from_handle: dest,
    to_handle: source,
    body:
      job.role +
      ' ended its turn without answering your question, so do it yourself or tell your owner that ' +
      job.role +
      " couldn't take it.",
  }
  const card = {
    number: 3,
    chat: { id: t.coordinatorChat! },
    title: t.title,
    owner: { botId: 'lead' },
    status: 'in-progress',
    updatedAt: Date.now(),
    version: 1,
  }
  const manager = vi.spyOn(host, 'manager_item').mockReturnValue(card)
  const cli = vi.spyOn(host, 'cli').mockImplementation((_exe, ...args) => {
    const command = args.slice(0, 2).join(' ')
    if (command === 'orchestration inbox')
      return {
        messages:
          args.at(-1)?.toString() === '100'
            ? Array.from({ length: 100 }, (_, i) => ({ id: 'new' + i }))
            : [question, { ...reply, payload: JSON.stringify({ botRequestNotice: job.ref }) }],
      }
    if (command === 'bot chats') return { bot: job.role, chats: [] }
    if (command === 'agent show') throw new CliError({ code: 'agent_unknown' })
    throw Error('unexpected command')
  })
  return { p, cli, manager, card, read: () => withDb(p.db, (db) => db.tickets()[0]) }
}
it('releases a lost read-only turn exactly once with an exact no-answer receipt and a verified original card', () => {
  const { p, read } = cleanupScenario()
  expect(inspect(Path(p.base), 'fake', false)).toMatchObject([
    { item: 3, job: 'read', eligible: true, native: 'in-progress' },
  ])
  expect(inspect(Path(p.base), 'fake', true)).toMatchObject([{ item: 3, job: 'read', released: true }])
  expect(read()).toMatchObject({ rev: 5, jobs: {}, checkStop: { read: { ref: 'msg_read' } } })
  expect(inspect(Path(p.base), 'fake', true)).toEqual([])
  expect(withDb(p.db, (db) => db.all('SELECT token FROM events'))).toEqual([{ token: 'orphan-msg_marker' }])
})
it('retains a write lease even with the no-answer marker and never contacts another chat', () => {
  const { p, read, cli } = cleanupScenario(true)
  expect(inspect(Path(p.base), 'fake', true)).toMatchObject([
    { inspect: expect.stringContaining('保留占用') },
  ])
  expect(cli.mock.calls.map(([, command, sub]) => [command, sub])).toEqual([
    ['orchestration', 'inbox'],
    ['orchestration', 'inbox'],
  ])
  expect(read().jobs?.read.ref).toBe('msg_read')
})

it('refuses to release a changed task after the read-only evidence check', () => {
  const { p, read, manager, card } = cleanupScenario()
  manager.mockImplementationOnce(() => {
    withDb(p.db, (db) => db.run("UPDATE tickets SET data=json_set(data,'$.rev',5) WHERE id=3"), 'write')
    return card
  })
  expect(inspect(Path(p.base), 'fake', true)).toMatchObject([{ released: false }])
  expect(read().jobs?.read.ref).toBe('msg_read')
  expect(withDb(p.db, (db) => db.all('SELECT token FROM events'))).toEqual([])
})
it('skips pressure probes below the execution limit, and treats a closed card as unverified', () => {
  const { p, read, cli, manager, card } = cleanupScenario()
  expect(inspect(Path(p.base), 'fake', true, null, true)).toEqual([])
  expect(cli).not.toHaveBeenCalled()
  manager.mockReturnValue({ ...card, status: 'done' })
  expect(inspect(Path(p.base), 'fake', true)).toMatchObject([{ released: true }])
  expect(read()).toMatchObject({ externalClosure: true, stage: 'done', jobs: {}, rev: 5, synced: 5 })
  expect(read()).not.toHaveProperty('assessment')
})
