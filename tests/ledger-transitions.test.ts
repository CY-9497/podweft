import * as schedule from '../scheduler/schedule'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { fingerprint } from '../scheduler/projects'
import { randomUUID } from 'node:crypto'
import { it, expect, afterEach, vi } from 'vitest'
import { execute, fresh, mutate } from '../scheduler/rd'
import { withLedger } from '../scheduler/ledger'
import { Path, stdin } from '../scheduler/runtime'
import { insert, sandbox, stamp } from './fixture'
import * as coord from '../scheduler/coord'
import { withDb } from '../engine/store'

afterEach(() => vi.restoreAllMocks())

function scenario() {
  const p = sandbox()
  const input = vi.spyOn(stdin, 'read')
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

function liveTask(extra: object) {
  const p = sandbox(),
    lead = randomUUID()
  const task = {
    ...fresh({ item: 1, ...create }, stamp),
    stage: 'plan',
    run: 'run',
    rev: 1,
    coordinatorChat: lead,
    ...extra,
  }
  insert(p, task)
  vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
  vi.spyOn(coord, 'identity').mockReturnValue([{ id: lead, home: false }, new Set([lead])])
  const card = {
    number: 1,
    owner: { botId: 'lead' },
    chat: { id: lead },
    version: 4,
    updatedAt: Date.now(),
    title: 'task',
    status: 'in_progress',
    doneMeans: 'open',
  }
  vi.spyOn(coord, 'manager_item').mockReturnValue(card)
  const calls = vi.spyOn(coord, 'cli').mockImplementation((_exe, ...args) => {
    if (args[2] === 'show') return { item: card }
    throw Error('unexpected command')
  })
  const apply = (fields: object) =>
    execute({
      action: 'apply',
      arg: JSON.stringify({ event: 'unique', item: 1, version: 1, rev: 1, note: 'scope', ...fields }),
      orca: null,
      sandbox: null,
    })
  const read = () =>
    withDb(p.db, (db) => ({ task: db.tickets()[0], events: db.all('SELECT token FROM events') }))
  return { p, calls, apply, read, card }
}
it('commits exactly one promotion when the native phase comment fails after PASS', () => {
  const { read, apply } = liveTask({
    stage: 'test',
    tester: '测试工程师',
    candidate: 'v1',
    testRef: 'msg_proof',
    currentPhase: 'A',
    phaseQueue: [
      { label: 'B', criteria: ['second'] },
      { label: 'C', criteria: ['third'] },
    ],
  })
  const update = vi.spyOn(coord, 'update_phase').mockImplementation(() => {
    expect(read().task.currentPhase).toBe('B')
    throw Error('timeout')
  })
  const request = {
    op: 'verdict',
    candidate: 'v1',
    result: 'PASS',
    passed: ['open'],
    independent: true,
    evidence: 'verified',
  }
  expect(apply(request)).toMatchObject({ version: 2, cardNotice: expect.stringContaining('勿重复更新') })
  expect(apply(request)).toMatchObject({ duplicate: true })
  expect(update).toHaveBeenCalledOnce()
  expect(read()).toMatchObject({
    task: { version: 2, criteria: ['second'], phaseQueue: [{ label: 'C' }] },
    events: [{ token: 'unique' }],
  })
})
it.each([false, true])('keeps the correct batch after an unconfirmed card update (deferred %s)', (defer) => {
  const { read, apply } = liveTask({ smallBatch: true, projectId: 'demo' })
  const update = vi.spyOn(coord, 'update_batch').mockImplementation(() => {
    throw Error('offline')
  })
  const request = { op: 'append', criteria: ['export'], projectId: 'demo', risk: 'low', defer }
  const batch = { criteria: defer ? ['open'] : ['open', 'export'], nextBatch: defer ? ['export'] : [] }
  expect(apply(request)).toMatchObject({
    batch,
    placement: defer ? 'next' : 'current',
    cardNotice: expect.stringContaining('不重复追加'),
  })
  expect(apply(request)).toMatchObject({ duplicate: true })
  expect(update).toHaveBeenCalledOnce()
  expect(read().events).toHaveLength(1)
  expect(read().task.criteria).toEqual(batch.criteria)
})
it('stops repeated invalid verdicts and accepts one corrected result on the current revision', () => {
  const { read, apply } = liveTask({
    stage: 'test',
    tester: '测试工程师',
    candidate: 'v2',
    testRef: 'msg_proof',
  })
  const request = {
    op: 'verdict',
    candidate: 'v1',
    result: 'PASS',
    passed: ['open'],
    independent: true,
    evidence: 'verified',
  }
  expect(() => apply(request)).toThrow(/当前待验收/)
  expect(() => apply(request)).toThrow(expect.objectContaining({ reason: 'action_stopped' }))
  expect(() => apply({ ...request, candidate: 'v2' })).toThrow(/correction/)
  expect(read()).toMatchObject({ task: { stage: 'test', rev: 1 }, events: [] })
  expect(apply({ ...request, candidate: 'v2', correction: 'checked candidate v2' })).toMatchObject({ rev: 2 })
  expect(read()).toMatchObject({ task: { stage: 'done' }, events: [{ token: 'unique' }] })
})

it('freezes in-flight work during a scope change and applies a verified addition only once', () => {
  const change = {
    op: 'change',
    criteria: ['open', 'save'],
    affected: ['save'],
    risk: 'low',
    reviewed: true,
    origin: 'user',
    impact: 'extra check',
  }
  const busy = liveTask({
    projectId: 'demo',
    jobs: { dev: { role: '前端工程师', resources: [], ref: 'msg_old' } },
  })
  expect(busy.apply(change)).toMatchObject({ deferred: true, version: 1 })
  expect(busy.read().task).toMatchObject({
    criteria: ['open'],
    changeDraft: { proposal: { affected: ['save'] } },
  })
  vi.restoreAllMocks()
  const idle = liveTask({ projectId: 'demo' })
  expect(idle.apply(change)).toMatchObject({
    version: 2,
    scopeUpdate: { affected: ['save'], criteria: ['open', 'save'] },
  })
  expect(idle.apply(change)).toMatchObject({ duplicate: true })
  expect(idle.read().task.changes).toHaveLength(1)
})
it('leaves temporary trees and the prior revision intact until reclamation is verified', () => {
  const { read, apply } = liveTask({
    projectId: 'demo',
    stage: 'done',
    temporary: { kind: 'temporary', removed: false },
  })
  expect(() => apply({ op: 'reopen', criteria: ['second'] })).toThrow(/回收/)
  expect(read()).toMatchObject({
    task: { version: 1, stage: 'done', temporary: { removed: false } },
    events: [],
  })
})

it('retains the closed native revision when cleanup cannot confirm the registered project', () => {
  const { read, apply, card } = liveTask({
    stage: 'done',
    projectId: 'demo',
    temporary: { kind: 'temporary', removed: false },
  })
  card.status = 'done'
  const sync = { op: 'sync', nativeVersion: card.version }
  expect(apply(sync)).toMatchObject({ cleanupNotice: expect.stringContaining('回收需核实') })
  expect(apply(sync)).toMatchObject({ duplicate: true })
  expect(read()).toMatchObject({
    task: { synced: 1, stage: 'done', nativeVersion: 4, temporary: { removed: false } },
    events: [{ token: 'unique' }],
  })
})
it('keeps the local dependency completion after an unavailable wake and never repeats the verdict', () => {
  const { p, read, apply } = liveTask({
    stage: 'test',
    candidate: 'v1',
    tester: '测试工程师',
    testRef: 'msg_qa',
  })
  insert(p, {
    ...fresh({ item: 2, ...create }, stamp),
    stage: 'plan',
    coordinatorChat: randomUUID(),
    dependsOn: [1],
    dependencyVersions: { 1: 1 },
    slotWait: { dev: { resources: [] } },
  })
  const deliver = vi.spyOn(schedule, 'deliver').mockImplementation(() => {
    throw Error('offline')
  })
  const verdict = {
    op: 'verdict',
    candidate: 'v1',
    result: 'PASS',
    independent: true,
    passed: ['open'],
    evidence: 'tested',
  }
  expect(apply(verdict)).toMatchObject({
    wake: [{ item: 2, delivery: expect.stringContaining('原操作已保存') }],
  })
  expect(apply(verdict)).toMatchObject({ duplicate: true })
  expect(deliver).toHaveBeenCalledOnce()
  expect(read().task.stage).toBe('done')
})
it('keeps project guides pinned until explicit review, and records the old scope on revision', () => {
  const { p, read, apply } = liveTask({
    stage: 'plan',
    projectId: 'demo',
    environment: 'dev',
    candidate: 'v1',
    testRef: 'msg_prior',
  })
  const project = {
    name: 'demo',
    root: p.home,
    personalBranch: 'dev',
    integrationBranch: 'main',
    environment: 'dev',
  }
  const runtime = { mode: 'single', services: ['localhost/9111'] }
  writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ projects: { demo: project } }))
  writeFileSync(join(p.base, 'environments.json'), JSON.stringify({ environments: { dev: runtime } }))
  const hash = fingerprint({ ...project, id: 'demo', runtime })
  withDb(p.db, (db) => db.run("UPDATE tickets SET data=json_set(data,'$.policyHash',?)", hash), 'write')
  expect(() => apply({ op: 'guides' })).toThrow(/先核实/)
  expect(read().events).toEqual([])
  expect(apply({ op: 'guides', reviewed: true })).toMatchObject({ rev: 2 })
  expect(read().task.skillVersion).toBeDefined()
  expect(apply({ event: 'revise', op: 'revise', rev: 2, criteria: ['new'], impact: 'retest' })).toMatchObject(
    { version: 2 },
  )
  expect(read().task.changes).toMatchObject([{ prior: ['open'], candidate: 'v1', testRef: 'msg_prior' }])
})

it('accepts only a bound small batch, and rejects reusing its coordinator for another request', () => {
  const p = sandbox(),
    lead = randomUUID()
  writeFileSync(
    join(p.base, 'projects.json'),
    JSON.stringify({
      projects: {
        demo: {
          name: 'demo',
          root: p.home,
          environment: 'dev',
          personalBranch: 'mine',
          integrationBranch: 'main',
        },
      },
    }),
  )
  writeFileSync(
    join(p.base, 'environments.json'),
    JSON.stringify({ environments: { dev: { mode: 'single', services: ['localhost/9600'] } } }),
  )
  const base = { op: 'new' as const, ...create, smallBatch: true, projectId: 'demo', item: 1, event: 'new' }
  const add = (coordinatorChat?: string, item = 1) =>
    withLedger(p.base, true, (db) =>
      mutate(
        db,
        { ...base, item, event: 'batch' + item, ...(coordinatorChat ? { coordinatorChat } : {}) },
        coordinatorChat ?? null,
      ),
    )
  expect(() => add()).toThrow(/小项/)
  expect(add(lead)).toMatchObject({ rev: 1, batch: { criteria: ['open'], passed: 0 } })
  expect(() => add(lead, 2)).toThrow(/已用于/)
  expect(withDb(p.db, (db) => db.tickets())).toHaveLength(1)
})
it('keeps an approved operation locked on replay and consumes one local permit only', () => {
  const { p, read, apply } = liveTask({ stage: 'build', projectId: 'demo' })
  writeFileSync(
    join(p.base, 'projects.json'),
    JSON.stringify({
      projects: {
        demo: { environment: 'sit', root: p.home, personalBranch: 'mine', integrationBranch: 'main' },
      },
    }),
  )
  writeFileSync(
    join(p.base, 'environments.json'),
    JSON.stringify({
      environments: {
        sit: {
          mode: 'single',
          entry: 'https://site.invalid',
          services: ['site/app'],
          systems: { jenkins: { site: 'ci', jobs: { backend: '/job/build/' } } },
        },
      },
      systems: { ci: { url: 'https://ci.invalid', access: 'read-only' } },
    }),
  )
  const target = {
    targetEnv: 'sit',
    system: 'jenkins',
    component: 'backend',
    operation: 'deploy',
    revision: 'a'.repeat(40),
    change: 'test',
    impact: 'test only',
  }
  const act = (op: string, rev: number, fields: object = {}) =>
    apply({ op, event: op, rev, note: undefined, ...fields })
  act('ops-review', 1, target)
  const request = read().task.approval.id
  act('answer', 2, { request, choice: 'approve', replyRef: 'msg_once', note: 'ok', verified: true })
  const take = () => act('ops-take', 3, { ...target, request })
  expect(take()).toMatchObject({ permit: { request, singleUse: true } })
  expect(take()).toEqual({ duplicate: true, item: 1 })
  expect(() => act('ops-result', 4, { request, outcome: 'unknown', note: 'check' })).toThrow()
  expect(read().task.opsRunning.request).toBe(request)
  act('ops-result', 4, { request, outcome: 'not-started', note: 'simulation only' })
  expect(read().task.opsRunning).toBeUndefined()
})

it.each([
  { status: 'done' },
  { status: 'waiting' },
  { status: 'needs_you' },
  { version: 5 },
  { chat: { id: randomUUID() } },
  { owner: { botId: 'other' } },
  { title: 'renamed' },
])('skips the progress comment if the native item changes after the local PASS (%j)', (change) => {
  const { apply, card, read } = liveTask({
    stage: 'test',
    tester: '测试工程师',
    candidate: 'v1',
    testRef: 'msg_proof',
    currentPhase: 'A',
    phaseQueue: [{ label: 'B', criteria: ['second'] }],
  })
  vi.mocked(coord.manager_item).mockReturnValue({ ...card, ...change })
  const write = vi.spyOn(coord, 'update_phase').mockReturnValue('sent')
  const verdict = {
    op: 'verdict',
    candidate: 'v1',
    result: 'PASS',
    passed: ['open'],
    independent: true,
    evidence: 'verified',
  }
  expect(apply(verdict)).toMatchObject({ version: 2, cardNotice: expect.stringContaining('原生卡') })
  expect(apply(verdict)).toMatchObject({ duplicate: true })
  expect(write).not.toHaveBeenCalled()
  expect(read().task.currentPhase).toBe('B')
})
