import { it, expect } from 'vitest'
import { Connection } from '../scheduler/runtime'
import { sandbox, sample, insert } from './fixture'
import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolve, bind, focus, match, put } from '../scheduler/projects'
import { lookup, select } from '../scheduler/environments'
import * as pool from '../scheduler/account_pool'
import * as schedule from '../scheduler/schedule'
function context() {
  const p = sandbox()
  writeFileSync(
    join(p.base, 'projects.json'),
    JSON.stringify({
      projects: {
        a: { root: 'D:/Work Demo', name: '例子', aliases: ['一期'], environment: 'dev' },
        b: { name: '另一个', root: 'other', environment: 'b' },
      },
    }),
  )
  writeFileSync(
    join(p.base, 'environments.json'),
    JSON.stringify({
      environments: {
        dev: {
          mode: 'single',
          entry: 'https://app.example/path',
          services: ['app'],
          systems: { jenkins: { site: 'ci', branchParameter: 'branch', jobs: { backend: 'demo' } } },
        },
        b: { mode: 'single', entry: 'https://b.example/', services: ['b'] },
        qa: { projects: ['a'], mode: 'single', entry: 'https://qa.example/', services: ['qa'] },
      },
      systems: {
        ci: { url: 'https://ci.example/', poolRef: 'https://other.example/ci', password: 'sensitive' },
      },
    }),
  )
  insert(
    p,
    sample(11, {
      projectId: 'a',
      title: 'task A',
      coordinatorChat: 'lead-a',
      entryChat: 'main',
      jobs: { test: { role: 'qa', ref: 'msg_a' } },
    }),
    sample(12, { projectId: 'b', title: 'task B', coordinatorChat: 'lead-b', entryChat: 'main' }),
  )
  return new Connection(p.db)
}
it('routes a numeric event item to the exact requester without confusing another task', () => {
  const db = context()
  try {
    expect(resolve(db, 'main', { intent: 'event', item: 11, ref: 'msg_a', version: 1 })).toMatchObject({
      item: 11,
      coordinatorChat: 'lead-a',
    })
    expect(resolve(db, 'main', { intent: 'event', item: 12, ref: 'msg_a' })).toEqual({ ignore: true })
    expect(resolve(db, 'main', { intent: 'event', item: 11, ref: 'msg_a', version: 2 })).toEqual({
      ignore: true,
    })
    expect(resolve(db, 'main', {})).toMatchObject({ clarify: true, choices: [{ item: 11 }, { item: 12 }] })
    expect(resolve(db, 'main', { projectId: 'a' })).toMatchObject({ item: 11, projectId: 'a' })
  } finally {
    db.finish(false)
  }
})
it('preserves a fixed project, user focus and a pending intake', () => {
  const db = context()
  try {
    expect(match(db, ' d:/workdemo/')).toBe('a')
    expect(() => bind(db, 'lead-a', 'b')).toThrow()
    expect(bind(db, 'other', '一期')).toEqual({ projectId: 'a' })
    expect(resolve(db, 'other', { intent: 'new', projectId: 'b' })).toMatchObject({ clarify: true })
    expect(resolve(db, 'other', { intent: 'new' })).toMatchObject({ projectId: 'a' })
    expect(() => focus(db, 'other', 11, 'bot')).toThrow()
    focus(db, 'other', 11, 'user')
    expect(resolve(db, 'other', {})).toMatchObject({ item: 11 })
    put(db, 'focus:other', { item: 11, version: 0 })
    expect(resolve(db, 'other', {})).toMatchObject({ clarify: true })
    put(db, 'focus:other', { intakeId: 'new1', projectId: 'a' })
    expect(resolve(db, 'other', {})).toMatchObject({ pending: 'new1' })
  } finally {
    db.finish(false)
  }
})
it('exposes only the registered site and linked systems while retaining approval boundaries', () => {
  const db = context()
  try {
    expect(lookup(db, { projectId: 'a' })).toMatchObject({
      default: 'dev',
      choices: [{ environment: 'dev' }, { environment: 'qa' }],
    })
    const result = lookup(db, { projectId: 'a', entry: 'https://app.example/page', system: 'jenkins' })
    expect(result).toMatchObject({
      entry: 'https://app.example',
      systems: {
        jenkins: {
          access: 'read-only',
          mutation: 'ask-each-time',
          accountPool: 'https://other.example',
          jobs: { backend: 'demo' },
        },
      },
    })
    expect(JSON.stringify(result)).not.toContain('sensitive')
    expect(() => select(db, 'a', 'b')).toThrow()
    expect(() => lookup(db, { projectId: 'a', environment: 'qa', system: 'jenkins' })).toThrow()
    expect(() => lookup(db, { projectId: 'a', entry: 'https://app.example', environment: 'qa' })).toThrow()
  } finally {
    db.finish(false)
  }
})
it('retains a single wake per recipient, removes expired wakes and skips the local coordinator', () => {
  const db = context()
  try {
    const a = { item: 1, version: 1, coordinatorChat: 'lead', job: 'a' },
      b = { ...a, item: 2 }
    expect(schedule.notifications(db, [], [a, a, b], 2)).toEqual([a])
    expect(schedule.notifications(db, [], [a, b], 2)).toEqual([])
    expect(schedule.pending(db)).toHaveLength(1)
    expect(schedule.notifications(db, [a], [])).toEqual([])
    expect(schedule.pending(db)).toEqual([])
  } finally {
    db.finish(false)
  }
})
it('blocks held accounts until the exact hold is cleared and requeues only an online collision', () => {
  const db = context()
  try {
    const task = { item: 3, jobs: {}, next: '' }
    const a = 'account:shared/test'
    const job = { resources: [a, 'slot:1'], ref: 'm', accountPool: 'test', role: 'qa' }
    expect(() =>
      pool.release(db, task, job, { event: 'hold', job: 'test', completed: true, accountStatus: 'online' }),
    ).toThrow()
    pool.release(db, task, job, { event: 'hold', job: 'test', completed: false, accountStatus: 'online' })
    expect(task).toMatchObject({ accountWait: { test: { pool: 'test', role: 'qa', resources: ['slot:1'] } } })
    expect(() => pool.direct(db, [a])).toThrow(/待核实/)
    expect(() => pool.clear(db, a, 'earlier')).toThrow()
    pool.clear(db, a, 'hold')
    expect(pool.direct(db, [a])).toBeNull()
  } finally {
    db.finish(false)
  }
})
it('keeps policy layers independent from the CLI', () => {
  for (const f of ['projects', 'environments', 'account_pool', 'schedule'])
    expect(readFileSync('scheduler/' + f + '.ts', 'utf8')).not.toMatch(
      /import .* from ['"]\.\/(rd|ops_guard)['"]/,
    )
})
