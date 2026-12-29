import { randomUUID } from 'node:crypto'
import { it, expect, afterEach, vi } from 'vitest'
import { execute, fresh } from '../scheduler/rd'
import { Path, sys } from '../scheduler/runtime'
import { insert, sandbox, stamp } from './fixture'
import * as coord from '../scheduler/coord'
import { withDb } from '../engine/store'

afterEach(() => vi.restoreAllMocks())

function scenario() {
  const p = sandbox()
  const input = vi.spyOn(sys.stdin, 'read')
  const request = (action: string, arg: string | null = null) =>
    execute({ action, arg, orca: null, sandbox: Path(p.base) })
  const change = (op: string, rev: number, fields: object = {}) =>
    request('apply', JSON.stringify({ op, item: 1, version: 1, rev, event: randomUUID(), ...fields }))
  const mirror = (status: string, version: number, title = 'task') => {
    input.mockReturnValue(
      JSON.stringify({
        botId: 'boss',
        items: [{ number: 1, owner: { botId: 'boss' }, title, status, version, updatedAt: Date.now() }],
      }),
    )
    return request('import-native')
  }
  return { p, input, change, request, mirror }
}
const create = { project: 'demo', title: 'task', criteria: ['open'] }

it('syncs only the current native revision, without advancing the local business revision', () => {
  const { change, mirror, request } = scenario()
  change('new', 0, create)
  mirror('planned', 2)
  expect(() => change('sync', 1, { nativeVersion: 1 })).toThrow('nativeVersion')
  expect(change('sync', 1, { nativeVersion: 2 })).toMatchObject({ rev: 1, pending: false })
  change('plan', 1, { note: 'scope' })
  mirror('in_progress', 3, 'other')
  expect(() => change('sync', 2, { nativeVersion: 3 })).toThrow('标题')
  expect(request('show', '1')).toMatchObject({ rev: 2, synced: 1, nativeVersion: 2 })
  mirror('in_progress', 4)
  expect(change('sync', 2, { nativeVersion: 4 })).toMatchObject({ rev: 2, pending: false })
  expect(request('show', '1')).toMatchObject({ startedNative: true, nativeVersion: 4 })
  expect(request('history', '1')).toHaveLength(4)
})

it('preserves the queued scope during a manual pause and blocks dispatch on a closed native item', () => {
  const { change, mirror, request } = scenario()
  change('new', 0, create)
  change('plan', 1, { note: 'scope' })
  change('paused', 2, { note: 'pause' })
  mirror('planned', 3)
  expect(() => change('resume', 3, { note: 'continue' })).toThrow('恢复原生卡')
  mirror('in_progress', 4)
  change('resume', 3, { note: 'continue' })
  mirror('done', 5)
  expect(() => change('reserve', 4, { job: 'd', role: '架构师', note: 'check' })).toThrow('原生卡')
  expect(request('show', '1')).toMatchObject({ stage: 'plan', rev: 4, jobs: {} })
  expect(request('history', '1')).toHaveLength(4)
})

it('binds progress to one active assignment and refuses evidence carried to another ticket', () => {
  const { p, input, change, request } = scenario()
  const base = { ...fresh({ item: 1, ...create }, stamp), stage: 'plan', rev: 2, run: 'demo' }
  const dispatch = { role: '架构师', ref: 'msg_one', resources: [] }
  insert(p, { ...base, jobs: { a: dispatch } })
  input.mockReturnValue(JSON.stringify({ done: 'scope', next: 'review', sideEffects: 'none' }))
  expect(request('checkpoint', 'msg_one')).toMatchObject({ saved: true, item: 1, job: 'a' })
  expect(request('show', '1')).toMatchObject({ rev: 2, jobs: { a: { checkpoint: { done: 'scope' } } } })
  input.mockReturnValue(JSON.stringify({ done: 'next', next: 'finish', sideEffects: 'none', job: 'b' }))
  expect(() => request('checkpoint', 'msg_one')).toThrow('字段')
  expect(() => change('release', 2, { job: 'a', confirmed: true, ref: 'msg_old', note: 'wrong' })).toThrow(
    '派工引用',
  )
  insert(p, { ...base, item: 2, jobs: { b: dispatch } })
  expect(() => request('checkpoint', 'msg_one')).toThrow('在途')
  expect(request('history', '1')).toHaveLength(1)
  expect(request('history', '2')).toEqual([])
})

it('retains a locally saved review if the host update fails and rejects previously used replies', () => {
  const { p } = scenario(),
    lead = randomUUID()
  const task = {
    ...fresh({ item: 1, ...create }, stamp),
    stage: 'plan',
    run: 'run',
    rev: 1,
    coordinatorChat: lead,
    requestRef: 'intake',
    review: { steps: ['requirements'], accepted: {} },
  }
  insert(p, task)
  vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
  vi.spyOn(coord, 'identity').mockReturnValue([{ id: lead, home: false }, new Set([lead])])
  const card = {
    number: 1,
    owner: { botId: 'lead' },
    chat: { id: lead },
    version: 3,
    updatedAt: Date.now(),
    title: 'task',
    status: 'in_progress',
  }
  const host = vi.spyOn(coord, 'cli').mockImplementation((_exe, ...args) => {
    if (args[2] === 'show') return { item: card }
    if (args[2] === 'set' && args.includes('--ask')) throw Error('offline')
    if (args[2] === 'set') return { item: card }
    throw Error('unexpected host action')
  })
  const apply = (x: object) =>
    execute({
      action: 'apply',
      arg: JSON.stringify({ event: randomUUID(), item: 1, version: 1, ...x }),
      orca: null,
      sandbox: null,
    })
  const review = {
    op: 'review',
    event: 'first',
    rev: 1,
    step: 'requirements',
    artifact: 'scope.md',
    note: 'review',
  }
  expect(apply(review)).toMatchObject({ rev: 2, cardNotice: expect.stringContaining('offline') })
  expect(apply(review)).toEqual({ duplicate: true, item: 1 })
  expect(host.mock.calls.filter((a) => a.includes('--ask'))).toHaveLength(1)
  const request = withDb(p.db, (db) => db.tickets()[0].approval.id)
  expect(() => apply({ op: 'checked', rev: 2 })).toThrow(/等待本次明确答复/)
  Object.assign(card, { status: 'needs_you', version: 4 })
  const answer = { op: 'answer', rev: 2, request, verified: true, choice: 'approve', note: 'confirmed' }
  expect(() => apply({ ...answer, replyRef: 'intake' })).toThrow('审批回复')
  expect(apply({ ...answer, replyRef: 'user_1', choice: 'hold' })).toMatchObject({
    rev: 3,
    approval: { id: request },
  })
  expect(() => apply({ ...answer, rev: 3, replyRef: 'user_1' })).toThrow('复用')
  expect(apply({ ...answer, rev: 3, replyRef: 'user_2' })).toMatchObject({
    rev: 4,
    cardUpdate: '已记录审批结论',
  })
  expect(withDb(p.db, (db) => db.tickets()[0])).toMatchObject({
    stage: 'plan',
    review: { accepted: { requirements: { request } } },
  })
})
