import { it, expect, vi } from 'vitest'
import { execute, dump } from '../scheduler/rd'
import { Path, sys } from '../scheduler/runtime'
import * as coord from '../scheduler/coord'
import { withDb } from '../engine/store'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sandbox } from './fixture'
import { record, gaps } from '../scheduler/handoff'
import { submit_results } from '../scheduler/casebook'
import { apply, save_proof } from '../scheduler/rd'
import {
  followup,
  validateFailure,
  signature,
  verifyAfter,
  validPair,
  canRestart,
} from '../scheduler/followup'
import { Connection } from '../scheduler/runtime'
import { plan } from '../scheduler/schedule'

const qa = '测试工程师'
const baseline = { pid: 15, stamp: 41n, deployment: 'v1' }
const output = (status: string) => ({ status, via: 'api', actual: '观察到业务结果', evidence: '本轮比对' })
function task(): any {
  const t: any = {
    item: 1,
    title: 'test',
    version: 8,
    rounds: 3,
    stage: 'blocked',
    previous: 'test',
    jobs: {},
    candidate: 'v1',
    environment: 'dev',
    tester: qa,
    workspace: { head: 'abc' },
    criteria: ['list', 'detail'],
    cases: { list: { ac: 'list', via: 'api' }, detail: { ac: 'detail', via: 'api' } },
    casePlan: { candidate: 'v1', version: 8, steps: { list: {}, detail: {} } },
    build: {
      caseDesign: true,
      candidate: 'v1',
      head: 'abc',
      version: 8,
      environment: 'dev',
      validation: 'runtime',
    },
    runtimeProof: { candidate: 'v1', ref: 'last', observed: baseline },
    assessment: { candidate: 'v1', version: 8, result: 'BLOCKED', testRef: 'last' },
    caseReport: {
      ref: 'last',
      file: 'last.md',
      candidate: 'v1',
      version: 8,
      role: qa,
      observed: baseline,
      refs: { list: 'last', detail: 'last' },
      results: { list: output('PASS'), detail: output('BLOCKED') },
    },
  }
  t.caseReport.scopeHash = signature(t)
  return t
}
function prepare() {
  const t = task()
  apply(t, { op: 'resume', note: '条件齐备' }, [t], null)
  const j = { ref: 'new', resources: [], role: qa, chat: 'agent', before: baseline, after: baseline }
  t.jobs.qa = j
  return { t, j, event: { job: 'qa', ref: 'new', receipt: { results: { detail: output('PASS') } } } }
}
it('registers case evidence before replying via the CLI and does not send twice on replay', () => {
  const { t, j, event } = prepare(),
    p = sandbox()
  Object.assign(t, {
    rev: 3,
    synced: 3,
    priority: 'P1',
    created: '2026-01-01',
    coordinatorChat: 'lead',
    chats: { [qa]: 'agent' },
    run: 'run1',
    owner: '研发总负责人',
    mode: 'delivery',
    project: 'sample',
    next: 'review',
  })
  j.ref = 'msg_original'
  withDb(p.db, (db) => db.run('INSERT INTO tickets VALUES(?,?)', 1, dump(t)), 'write')
  const sent: string[][] = []
  const card = {
    number: 1,
    version: 1,
    title: t.title,
    chat: { id: 'lead' },
    owner: { botId: 'leadbot' },
    status: 'in-progress',
    updatedAt: Date.now(),
  }
  vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
  vi.spyOn(sys.stdin, 'read').mockReturnValue(dump(event.receipt))
  vi.spyOn(coord, 'manager_item').mockReturnValue(card)
  vi.spyOn(coord, 'cli').mockImplementation((_exe, ...args) => {
    if (args[0] === 'bot') return { bot: qa, chats: [{ id: 'agent', self: true }] }
    sent.push(args.map(String))
    if (!withDb(p.db, (db) => db.tickets()[0].jobs?.qa.receipt)) throw Error('not committed')
    return { messageId: 'msg_receipt' }
  })
  try {
    const opts = { action: 'test-results' as const, arg: j.ref, sandbox: null, orca: null }
    const registered = execute(opts)
    expect(registered).toMatchObject({ registered: true, continuation: { state: 'notified' } })
    expect(execute(opts)).toMatchObject({
      registered: true,
      rev: registered.rev,
      continuation: { state: 'notified' },
    })
    expect(withDb(p.db, (db) => db.one('SELECT count(*) AS n FROM events')?.n)).toBe(1)
    expect(sent).toHaveLength(1)
    expect(sent[0].slice(0, 4)).toEqual(['orchestration', 'reply', '--id', j.ref])
  } finally {
    vi.restoreAllMocks()
  }
})
it('resumes the same blocked plan, attributes old passes and keeps the separate new proof', () => {
  const { t, j, event } = prepare()
  expect(followup(t)).toMatchObject({ pending: ['detail'], passed: 1 })
  expect(() => submit_results(t, event, 'other')).toThrow()
  submit_results(t, event, 'agent')
  record(t, j, { completed: true, ...event.receipt })
  save_proof(t, j, true)
  expect(gaps(t)).toEqual({})
  expect(t.caseReport.refs).toEqual({ list: 'last', detail: 'new' })
  expect(t.caseReport.retested).toEqual({ detail: 'BLOCKED' })
  expect(t.rounds).toBe(3)
})
it('refuses mismatched baselines and missing evidence before replacing an existing report', () => {
  for (const change of [
    (t: any) => (t.candidate = 'v2'),
    (t: any) => (t.environment = 'prod'),
    (t: any) => (t.casePlan.steps.list.kind = '分支'),
    (t: any) => (t.cases.list.via = 'ui'),
    (t: any) => (t.assessment.testRef = 'older'),
    (t: any) => (t.jobs.qa.before = t.jobs.qa.after = { ...baseline, stamp: 52n }),
    (t: any) => (t.jobs.qa.fullRetest = true),
  ]) {
    const { t, event } = prepare()
    change(t)
    expect(() => submit_results(t, event, 'agent')).toThrow()
    expect(t.caseReport.ref).toBe('last')
  }
  const { t, j } = prepare()
  expect(() => record(t, j, { completed: true, results: { list: output('PASS') } })).toThrow(/detail/)
})
it('counts only product failures and rejects blocked or untested items in a repair', () => {
  const t = task()
  t.stage = 'test'
  t.testRef = 'last'
  const x = { result: 'FAIL', failed: ['detail'] }
  expect(() => validateFailure(t, x)).toThrow(/BLOCKED/)
  t.caseReport.results.detail.status = 'UNTESTED'
  expect(() => validateFailure(t, x)).toThrow()
  t.caseReport.results.detail.status = 'FAIL'
  expect(() => validateFailure(t, x)).not.toThrow()
  expect(() => validateFailure(t, { ...x, failed: ['list', 'detail'] })).toThrow()
})
it('a restart requires explicit scope, exclusive ownership and identical artifact', () => {
  const { j, t, event } = prepare()
  const before = { ...baseline, artifact: 'app.jar', digest: 'a' }
  const after = { ...before, pid: 16, stamp: 50n }
  const job = { ...j, before, after, restartCase: 'detail', environmentMode: 'exclusive' }
  expect(canRestart(job, before, after)).toBe(true)
  expect(validPair(job)).toBe(false)
  expect(validPair({ ...job, restartObserved: true })).toBe(true)
  expect(() => verifyAfter(j, after)).toThrow()
  expect(() => verifyAfter(job, { ...after, digest: 'b' })).toThrow()
  expect(canRestart({ ...job, environmentMode: 'read' }, before, after)).toBe(false)
  expect(canRestart(job, before, { ...after, stamp: 20n })).toBe(false)
  t.jobs.qa = { ...job, after: before }
  expect(() => submit_results(t, event, 'agent')).toThrow(/重启/)
  t.jobs.qa = { ...job, restartObserved: true }
  submit_results(t, event, 'agent')
})
it('reserves both test identities atomically and will not lend them again', () => {
  const p = sandbox(),
    db = new Connection(p.db)
  try {
    const site = 'https://example.invalid'
    writeFileSync(
      join(p.base, 'account-pools.json'),
      JSON.stringify({ authDomain: 'demo', pools: { [site]: ['aa/demo', 'bb/demo'] } }),
    )
    const request = {
      ...task(),
      stage: 'test',
      priority: 'P2',
      accountWait: { qa: { role: qa, pool: site, accountCount: 2, resources: ['slot:team/1'], since: 1 } },
    }
    const chosen = plan(db, [request])
    expect(chosen).toHaveLength(1)
    const ids = chosen[0][1]
    if (!Array.isArray(ids)) throw Error('Expected two distinct reserved identities')
    expect(new Set(ids).size).toBe(2)
    const busy = { ...task(), item: 2, stage: 'build', jobs: { work: { resources: [ids[0]] } } }
    expect(plan(db, [request, busy])).toEqual([])
  } finally {
    db.finish(false)
  }
})

import * as restart from '../scheduler/restart'
it('keeps QA in the original session, lends no account and returns directly to the same chat', () => {
  const { t, j } = prepare()
  Object.assign(t, {
    item: 42,
    mode: 'delivery',
    coordinatorChat: 'lead',
    run: 'run1',
    chats: { [qa]: 'agent', 后端工程师: 'dev' },
  })
  const q = Object.assign(j, {
    restartCase: 'detail',
    environmentMode: 'exclusive',
    resources: ['service:env/dev', 'account:only-qa'],
    before: { ...baseline, artifact: 'app.jar', digest: 'abc' },
  })
  delete t.jobs.qa.after
  const request = { job: 'ops', restartFor: 'qa', environmentMode: 'exclusive', role: '实施运维工程师' }
  expect(() => restart.assign(t, request)).toThrow()
  restart.markReady(t, q)
  expect(restart.readyTarget(t)?.job).toBe('qa')
  expect(restart.assign(t, request)).toBe(q)
  expect(restart.assign(t, { ...request, role: '后端工程师', chat: 'dev' })).toBe(q)
  expect(() => restart.assign(t, { ...request, role: '后端工程师', chat: 'unrelated' })).toThrow()
  expect(() => restart.assign(t, { ...request, accountPool: 'other' })).toThrow()
  t.jobs.ops = { ...request, restartRef: q.ref, ref: 'opsRef', resources: ['slot:42/ops'] }
  expect(() => restart.assertFree(t, 'qa')).toThrow()
  expect(() => restart.assign(t, { ...request, job: 'duplicate' })).toThrow()
  delete t.jobs.ops
  t.jobs.qa.restartResult = { ref: 'opsRef', pid: 39, role: request.role, state: 'ready' }
  const messages: string[][] = []
  const send = (...args: string[]) => {
    messages.push(args)
    return { messageId: 'notice' }
  }
  expect(restart.notify(t, 'qa', 'wrong', send)).toBeUndefined()
  expect(restart.notify(t, 'qa', 'opsRef', send)).toMatchObject({ delivered: true })
  expect(messages).toHaveLength(1)
  expect(messages[0]).toContain('agent')
  expect(messages[0]).not.toContain('account:only-qa')
  expect(
    restart.notify(t, 'qa', 'opsRef', () => {
      throw Error()
    }),
  ).toMatchObject({ pending: true })
  expect(() => restart.assign(t, request)).toThrow()
})

import { selectAccounts, slotCost } from '../engine/resource-policy'
import { available } from '../engine/queue'
it('makes identical choices in the panel and dispatcher with one slot and a paused tester', () => {
  const p = sandbox(),
    db = new Connection(p.db)
  const t = task()
  t.stage = 'test'
  t.jobs.qa = { role: qa, restartReady: true, resources: ['service:env/dev', 'account:a'] }
  t.priority = 'P1'
  t.slotWait = {
    other: { role: '后端工程师', resources: ['slot:9/other'], since: 1 },
    ops: { role: '实施运维工程师', resources: ['slot:9/ops'], since: 3, restartFor: 'qa' },
  }
  const projects = { policy: { maxExecutors: 1 } }
  writeFileSync(join(p.base, 'projects.json'), JSON.stringify(projects))
  const visible = () =>
    withDb(p.db, (store) =>
      available(
        store,
        { projects, environments: {}, 'account-pools': {} },
        { tickets: [t], held: {}, meta: {} },
      ),
    )
  try {
    expect(visible().map((w) => w.job)).toEqual(['ops'])
    expect(plan(db, [t]).map(([v]) => v.job)).toEqual(['ops'])
    expect(slotCost({ restartFor: 'absent' }, t.jobs)).toBe(1)
    t.jobs.qa.restartReady = false
    expect(visible()).toEqual([])
    expect(plan(db, [t])).toEqual([])
    expect(selectAccounts(['a', 'a', 'b', 'c', 'd'], { c: true }, [['a']], 2)).toEqual(['b', 'd'])
    expect(selectAccounts(['a', 'a'], {}, [], 2)).toBeUndefined()
  } finally {
    db.finish(false)
  }
})
