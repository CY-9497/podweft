import type { TransitionEvent } from '../scheduler/transition-types'
import { it, expect, afterEach } from 'vitest'
import { start, deactivate } from '../worker.js'
import { sandbox } from './fixture'
import { mutate } from '../scheduler/rd'
import { status } from '../scheduler/actions'
import { Connection } from '../scheduler/runtime'
import { withDb, type Row } from '../engine/store'
import { readCards } from '../engine/ledger'
import { recordStep, workflowSettings, pinStep, completePinned } from '../engine/workflow'
afterEach(() => deactivate())
const step = (label: string, owner: string, kind = 0) => ({
  label,
  owner,
  kind,
  work: '按验收范围实施',
  fail: 1,
})
function scenario() {
  const p = sandbox()
  const roles = [
    { name: '前端工程师', id: 'front', on: true },
    { name: '后端工程师', id: 'back', on: true },
    { name: '测试工程师', id: 'qa', on: true },
  ]
  const flow = {
    name: '首批联调',
    steps: [
      [step('界面', 'front'), step('接口', 'back')],
      [step('业务确认', 'lead', 1)],
      [step('独立验收', 'qa', 2)],
    ],
  }
  const team = { roles, defs: [flow] }
  const saved = { version: 1, settings: { teams: ['模拟团队'], templates: [team] } }
  const handlers = new Map<string, (payload?: unknown) => Promise<Row>>()
  const store = new Map<string, unknown>([['configuration', saved]])
  start(
    {
      storage: {
        async get(k) {
          return store.get(k)
        },
        async set(k, v) {
          store.set(k, v)
        },
        async delete(k) {
          store.delete(k)
        },
      },
      commands: { register() {} },
      panels: {
        handle(k, fn) {
          handlers.set(k, async (v) => (await fn(v)) as Row)
        },
        post() {},
      },
      log() {},
    },
    p,
    async () => {
      throw Error('must not call Orca')
    },
  )
  const call = (input?: Row) => handlers.get('pw.workflow')!(input)
  const set = (revision: string, enabled = true) =>
    call({ team: 0, flow: 0, version: saved.version, enabled, confirmed: true, revision })
  const create = (item: number, extra: Row = {}) => {
    const db = new Connection(p.db)
    try {
      mutate(db, {
        op: 'new',
        event: 'new' + item,
        title: 'demo',
        project: 'sample',
        criteria: ['one'],
        item,
        ...extra,
      })
    } finally {
      db.finish(false)
    }
    return withDb(p.db, (db) => db.tickets().find((t) => t.item === item)!)
  }
  return { p, saved, flow, call, set, create, roles }
}
it('requires confirmed activation, freezes each new delivery, ignores report-only work and detects stale edits', async () => {
  const { p, saved, flow, call, set, create, roles } = scenario()
  const initial = await call()
  expect(initial.active).toBeNull()
  expect(create(1).workflow).toBeUndefined()
  expect((await call({ enabled: true, revision: initial.revision })).active).toBeNull()
  const on = await set(initial.revision)
  expect(on.active).toMatchObject({ name: flow.name, team: '模拟团队' })
  expect((await set(initial.revision, false)).error).toBeTruthy()
  const second = create(2)
  expect(status(second).workflow!.tasks.map((s: Row) => s.role)).toEqual(['前端工程师', '后端工程师'])
  expect(create(3, { mode: 'report', scopeReason: '只读核查' }).workflow).toBeUndefined()
  flow.name = '后续版本'
  saved.version++
  roles[0].name = '架构师'
  const updated = await set(on.revision)
  expect(updated.active.revision).not.toEqual(on.active.revision)
  expect(create(4).workflow.name).toBe('后续版本')
  expect((await set(updated.revision, false)).active).toBeNull()
  expect(create(5).workflow).toBeUndefined()
  expect(readCards(p, 'run', 2)).toMatchObject({ workflow: { name: '首批联调', team: '模拟团队' } })
  expect(readCards(p, 'run', 1)).not.toHaveProperty('workflow')
})
it('advances parallel stages only with matching completed handoffs, and waits for a verified human approval', async () => {
  const { create, set, call, p } = scenario()
  await set((await call()).revision)
  const t = create(1)
  const flow = t.workflow
  recordStep(flow, { op: 'release', completed: false }, '前端工程师')
  recordStep(flow, { op: 'release', completed: true }, '后端工程师')
  recordStep(flow, { op: 'release', completed: true }, '测试工程师')
  expect(status(t).workflow!.tasks.map((s: Row) => s.label)).toEqual(['界面'])
  recordStep(flow, { op: 'release', completed: true }, '前端工程师')
  t.run = 'r1'
  t.stage = 'plan'
  expect(status(t).workflow!.reviewStep).toBe('workflow')
  const db = new Connection(p.db)
  try {
    db.execute('UPDATE tickets SET data=? WHERE id=1', [JSON.stringify(t)])
    const update = (
      event: string,
      x: Omit<TransitionEvent<'review'>, 'note'> | Omit<TransitionEvent<'answer'>, 'note'>,
    ) => {
      const { version, rev } = JSON.parse(db.execute('SELECT data FROM tickets WHERE id=1').fetchone()[0])
      return mutate(db, { event, item: 1, version, rev, note: '测试确认', ...x })
    }
    const ask = { op: 'review', step: 'workflow', artifact: '交付物' } as const
    const answer = { op: 'answer', replyRef: 'human1', choice: 'revise', verified: true } as const
    const r1 = update('ask1', ask).approval!.id
    expect(() => update('unverified', { ...answer, verified: false, request: r1 })).toThrow()
    update('revise', { ...answer, request: r1 })
    const r2 = update('ask2', ask).approval!.id
    expect(() => update('late', { ...answer, request: r1, replyRef: 'human2' })).toThrow()
    update('accept', { ...answer, request: r2, replyRef: 'human3', choice: 'approve' })
    const done = JSON.parse(db.execute('SELECT data FROM tickets WHERE id=1').fetchone()[0])
    expect(status(done).workflow!.tasks[0].label).toBe('独立验收')
    expect(done.stage).toBe('plan')
    expect(done.verdict).toBeUndefined()
  } finally {
    db.finish(false)
  }
})
it('does not activate a disabled role or replace an existing flow after a stale settings revision', async () => {
  const { call, set, saved, roles } = scenario()
  const initial = await call()
  roles[0].on = false
  expect((await set(initial.revision)).error).toBeTruthy()
  roles[0].on = true
  roles[0].name = '未映射的岗位'
  expect((await set(initial.revision)).error).toBeTruthy()
  saved.version = 2
  expect(
    (await call({ confirmed: true, version: 1, revision: initial.revision, flow: 0, team: 0, enabled: true }))
      .active,
  ).toBeNull()
})
it('allows deactivation after losing plugin settings, but checks the revision', async () => {
  const { p, set, call } = scenario()
  const on = await set((await call()).revision)
  const input = { team: 0, flow: 0, version: 0, enabled: false, confirmed: true, revision: on.revision }
  expect(workflowSettings(p.db, undefined, { ...input, revision: '0' }).active).toBeTruthy()
  expect(workflowSettings(p.db, undefined, input).active).toBeNull()
})
it('keeps early, unrelated and later re-dispatched work out of another stage', async () => {
  const { flow, set, call, create } = scenario()
  flow.steps = [[step('服务', 'back')], [step('实现', 'front')], [step('修改', 'front')]]
  await set((await call()).revision)
  const t = create(1)
  const work = { op: 'release', completed: true }
  const server = { role: '后端工程师' }
  const first = { role: '前端工程师' }
  const actual = { role: '前端工程师' }
  const assist = { role: '前端工程师', restartFor: 'qa' }
  pinStep(t.workflow, server)
  pinStep(t.workflow, first)
  completePinned(t.workflow, work, server)
  pinStep(t.workflow, assist)
  completePinned(t.workflow, work, first)
  completePinned(t.workflow, work, assist)
  expect(t.workflow.current).toBe(1)
  pinStep(t.workflow, actual)
  completePinned(t.workflow, work, actual)
  completePinned(t.workflow, work, actual)
  expect(t.workflow.current).toBe(2)
})
it('keeps QA failures in the current stage and checks manual approvals before the final verdict', async () => {
  const { create, set, call, p, flow } = scenario()
  flow.steps = [[step('验收', 'qa', 2)], [step('验收签字', 'lead', 1)]]
  await set((await call()).revision)
  const t = create(1)
  Object.assign(t, { stage: 'test', run: 'r1', candidate: 'v1', tester: '测试工程师', testRef: 'ok' })
  for (const result of ['FAIL', 'BLOCKED', 'UNTESTED']) {
    recordStep(
      t.workflow,
      { op: 'release', completed: true, results: { A: { status: result } } },
      '测试工程师',
    )
    expect(t.workflow.current).toBe(0)
  }
  recordStep(t.workflow, { op: 'release', completed: true, results: { A: { status: 'PASS' } } }, '测试工程师')
  expect(status(t)).toMatchObject({ nextAction: 'prepare-review', reviewStep: 'workflow' })
  const db = new Connection(p.db)
  try {
    db.execute('UPDATE tickets SET data=? WHERE id=1', [JSON.stringify(t)])
    expect(() =>
      mutate(db, {
        op: 'verdict',
        item: 1,
        version: 1,
        rev: t.rev,
        event: 'ev',
        candidate: 'v1',
        passed: ['one'],
        result: 'PASS',
        independent: true,
        evidence: 'done',
      }),
    ).toThrow(/流程确认/)
  } finally {
    db.finish(false)
  }
})
