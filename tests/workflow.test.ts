import type { TransitionEvent } from '../scheduler/transition-types'
import { it, expect, afterEach } from 'vitest'
import { start, deactivate } from '../worker.js'
import { sandbox } from './fixture'
import { mutate } from '../scheduler/rd'
import { status } from '../scheduler/actions'
import { Connection } from '../scheduler/runtime'
import { withDb, type Row } from '../engine/store'
import { readCards } from '../engine/ledger'
import { applyFailurePolicy } from '../scheduler/workflow-failure'
import { revisionRoles } from '../scheduler/workflow-guard'
import {
  workflowTask,
  type Workflow,
  recordStep,
  workflowSettings,
  pinStep,
  completePinned,
} from '../engine/workflow'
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
    db.run('UPDATE tickets SET data=? WHERE id=1', JSON.stringify(t))
    const update = (
      event: string,
      x: Omit<TransitionEvent<'review'>, 'note'> | Omit<TransitionEvent<'answer'>, 'note'>,
    ) => {
      const { version, rev } = JSON.parse(db.one('SELECT data FROM tickets WHERE id=1')!.data)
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
    const done = JSON.parse(db.one('SELECT data FROM tickets WHERE id=1')!.data)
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
    db.run('UPDATE tickets SET data=? WHERE id=1', JSON.stringify(t))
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

// Exercise the ledger entry point used by both CLI and coordinator. Native
// replies below belong to a disposable database, never to the user's team.
async function running(mode: 'guided' | 'strict', steps?: ReturnType<typeof step>[][]) {
  const s = scenario()
  if (steps) s.flow.steps = steps
  const on = await s.call({
    team: 0,
    flow: 0,
    version: 1,
    enabled: true,
    confirmed: true,
    revision: '0',
    mode,
  })
  s.create(1)
  let serial = 0
  const read = () => withDb(s.p.db, (db) => db.tickets()[0])
  const send = (input: Row) => {
    const { rev, version } = read()
    const db = new Connection(s.p.db)
    try {
      return mutate(db, {
        item: 1,
        rev,
        version,
        event: 'step' + ++serial,
        note: '核实本次交付',
        ...input,
      } as Parameters<typeof mutate>[1])
    } finally {
      db.finish(false)
    }
  }
  send({ op: 'bind', run: 'run1' })
  send({ op: 'plan', cases: { C: { ac: 'one', action: '查看', expect: '有值', via: 'ui' } } })
  send({ op: 'build' })
  const done = (job: string, role: string, id: number) => {
    const ref = 'msg_' + job
    send({ op: 'reserve', role, job, scope: ['one'] })
    send({ op: 'attach', job, ref, chat: '00000000-0000-4000-8000-00000000000' + id })
    send({
      op: 'release',
      job,
      ref,
      confirmed: true,
      completed: true,
      ...(role === '测试工程师'
        ? { results: { C: { status: 'PASS', via: 'ui', actual: '有值', evidence: 'checked' } } }
        : {}),
    })
  }
  return { ...s, on, send, read, done }
}
const candidate = { op: 'candidate', candidate: 'v1' }
const pass = {
  op: 'verdict',
  candidate: 'v1',
  passed: ['one'],
  result: 'PASS',
  independent: true,
  evidence: '核验完成',
}
const skip = { op: 'workflow-skip', workflowIndex: 0, role: '前端工程师', note: '仅修改接口，页面不变' }
it.each(['strict', 'guided'] as const)(
  'blocks early candidate and PASS even before reaching a human step (%s)',
  async (mode) => {
    const { p, send, read, done } = await running(mode)
    expect(() => send(candidate)).toThrow(/流程/)
    done('ui', '前端工程师', 1)
    expect(() => send(candidate)).toThrow(/接口/)
    // An old build may already have admitted the candidate. Verify the last line of defense.
    const ticket = { ...read(), stage: 'test', candidate: 'v1', tester: '测试工程师', testRef: 'prior' }
    withDb(p.db, (db) => db.run('update tickets set data=? where id=1', JSON.stringify(ticket)), 'write')
    expect(() => send(pass)).toThrow(/流程/)
    expect(read().stage).toBe('test')
  },
)
it('enforces strict order, parallel receipts, native approval and independent verification', async () => {
  const { send, read, done } = await running('strict')
  expect(() => send({ op: 'reserve', job: 'extra', role: '架构师' })).toThrow(/流程/)
  done('web', '前端工程师', 1)
  expect(() => send({ op: 'reserve', job: 'repeat', role: '前端工程师' })).toThrow(/流程/)
  done('api', '后端工程师', 2)
  expect(() => send(candidate)).toThrow(/流程确认/)
  expect(() => send({ ...skip, workflowIndex: 1, role: '用户' })).toThrow()
  const request = send({ op: 'review', step: 'workflow', artifact: '两个交付物' }).approval!.id
  send({ op: 'answer', choice: 'approve', replyRef: 'reply', verified: true, request })
  expect(() => send({ op: 'reserve', job: 'early', role: '测试工程师' })).toThrow(/候选/)
  send(candidate)
  expect(() => send(pass)).toThrow(/实测回执/)
  done('qa', '测试工程师', 3)
  send(pass)
  expect(read()).toMatchObject({ stage: 'done', workflow: { mode: 'strict', current: 3 } })
})
it('requires a separate human decision to waive exactly one ordinary role in strict mode', async () => {
  const { send, read } = await running('strict')
  const ask = send(skip).approval!
  expect(ask.summary).toMatch(/跳过.*界面/)
  expect(read().workflow.completed).toEqual([])
  const yes = { op: 'answer', choice: 'approve', replyRef: 'answer-1', verified: true, request: ask.id }
  expect(() => send({ ...yes, verified: false })).toThrow()
  send({ ...yes, choice: 'revise' })
  expect(read().workflow.completed).toEqual([])
  const ask2 = send(skip).approval!
  expect(() => send(yes)).toThrow()
  send({ ...yes, replyRef: 'answer-2', request: ask2.id })
  expect(read().workflow.completed).toEqual([0])
  expect(read().workflow.skipped).toMatchObject([{ role: '前端工程师', reason: skip.note, request: ask2.id }])
  expect(() => send(skip)).toThrow()
})
it('guided permits extra work but requires a reason to omit an ordinary task and never skips QA', async () => {
  const { send, read, done } = await running('guided', [[step('前端', 'front')], [step('验收', 'qa', 2)]])
  send({ op: 'reserve', role: '后端工程师', job: 'extra' })
  expect(() => send(skip)).toThrow()
  send({ op: 'release', job: 'extra', confirmed: true, ref: '', completed: false })
  expect(() => send({ ...skip, note: ' ' })).toThrow()
  expect(() => send({ ...skip, workflowIndex: 1 })).toThrow()
  send(skip)
  expect(read().workflow.skipped[0]).toMatchObject({ reason: skip.note })
  expect(() => send({ ...skip, workflowIndex: 1, role: '测试工程师' })).toThrow()
  send(candidate)
  done('qa', '测试工程师', 3)
  send(pass)
  expect(read().stage).toBe('done')
})
it('freezes team defaults and scenario overrides without rebinding old work', async () => {
  const { call, create, flow } = scenario()
  const select = (revision: string, scope: string, mode: string, enabled = true) =>
    call({ team: 0, flow: 0, version: 1, enabled, confirmed: true, revision, scope, mode })
  const def = await select('0', 'default', 'guided')
  flow.name = '小改流程'
  const rule = await select(def.revision, 'small', 'strict')
  expect(rule.active.name).toBe('首批联调')
  expect(rule.routes.small).toMatchObject({ name: '小改流程', mode: 'strict' })
  expect(create(1, { size: 'S' }).workflow).toMatchObject({
    name: '小改流程',
    mode: 'strict',
    scope: 'small',
  })
  expect(create(2, { size: 'L' }).workflow.name).toBe('首批联调')
  const special = await select(rule.revision, 'verify', 'guided')
  expect(create(3, { mode: 'report', scopeReason: '实测', workType: 'verify' }).workflow.scope).toBe('verify')
  expect(create(4, { mode: 'report', scopeReason: '常规报告' }).workflow).toBeUndefined()
  const off = await select(special.revision, 'small', 'smart')
  expect(create(5, { size: 'S' }).workflow).toBeUndefined()
  expect((await select(special.revision, 'small', 'guided')).error).toBeTruthy()
  await select(off.revision, 'small', 'guided', false)
  expect(create(6, { size: 'S' }).workflow.name).toBe('首批联调')
  expect(create(7, { workType: 'research' }).workflow).toBeUndefined()
})
it('rejects unfinishable workflows without replacing the active revision', async () => {
  const { flow, set } = scenario()
  const active = await set('0')
  for (const steps of [
    [[step('验收', 'qa', 2)], [step('开发', 'front')]],
    [[step('一次', 'front'), step('二次', 'front')]],
  ]) {
    flow.steps = steps
    expect(await set(active.revision)).toMatchObject({ code: 'workflow_order', revision: active.revision })
  }
})

it('matches explicit design and API work, keeping high-risk and general reports separate', async () => {
  const { call, flow, create } = scenario()
  let revision = '0'
  for (const scope of ['large', 'api', 'prototype', 'small']) {
    flow.name = scope
    revision = (
      await call({
        team: 0,
        flow: 0,
        version: 1,
        enabled: true,
        confirmed: true,
        revision,
        scope,
        mode: 'guided',
      })
    ).revision
  }
  expect(create(1, { workflowKind: 'prototype' }).workflow.scope).toBe('prototype')
  expect(create(2, { workflowKind: 'api', size: 'S' }).workflow.scope).toBe('api')
  expect(create(3, { workflowKind: 'api', exposure: 'high' }).workflow.scope).toBe('large')
  expect(create(4, { mode: 'report', scopeReason: '专项', workType: 'verify' }).workflow).toBeUndefined()
  expect(create(5, { workType: 'amend', hasUI: false }).workflow.scope).toBe('api')
  expect(create(6, { workType: 'diagnose' }).workflow).toBeUndefined()
  expect(() => create(7, { workflowKind: 'invalid' })).toThrow()
})
it('lets a returned handoff be revised in strict mode without consuming the approval', async () => {
  const { send, read, done } = await running('strict')
  done('ui', '前端工程师', 1)
  done('api', '后端工程师', 2)
  const { id } = send({ op: 'review', step: 'workflow', artifact: '页面原型' }).approval!
  send({ op: 'answer', request: id, verified: true, choice: 'revise', replyRef: 'denied' })
  expect(() => send({ op: 'reserve', role: '架构师', job: 'unrelated' })).toThrow()
  done('updated', '前端工程师', 1)
  expect(read().workflow.current).toBe(1)
  expect(() => send(candidate)).toThrow()
  const revision = send({ op: 'review', step: 'workflow', artifact: '修订后' }).approval!
  send({ op: 'answer', request: revision.id, verified: true, choice: 'approve', replyRef: 'approved' })
  send(candidate)
  expect(read().stage).toBe('test')
})
it('requires real results before moving a verification stage and permits repairs for the current tester', async () => {
  const { send, read, done } = await running('strict', [[step('独立核验', 'qa', 2)]])
  send(candidate)
  send({ op: 'reserve', role: '测试工程师', job: 'check' })
  send({ op: 'attach', job: 'check', ref: 'msg_check', chat: '00000000-0000-4000-8000-000000000003' })
  send({
    op: 'release',
    job: 'check',
    ref: 'msg_check',
    confirmed: true,
    completed: true,
    results: { C: { status: 'FAIL', via: 'ui', actual: 'empty', evidence: 'blank' } },
  })
  expect(read().workflow.current).toBe(0)
  send({
    op: 'verdict',
    result: 'FAIL',
    candidate: 'v1',
    failed: ['one'],
    cause: '空白',
    owner: '前端工程师',
    evidence: '页面空白',
  })
  expect(read().stage).toBe('fix')
  done('repair', '前端工程师', 1)
  send({ ...candidate, candidate: 'v2' })
  done('second', '测试工程师', 3)
  send({ ...pass, candidate: 'v2' })
  expect(read().stage).toBe('done')
})

it('does not mark an old local completion as accepted in Orca while workflow steps remain', async () => {
  const { read } = await running('guided')
  const t = { ...read(), stage: 'done' }
  const { finish } = await import('../scheduler/actions-validation')
  const { Path } = await import('../scheduler/runtime')
  expect(() => finish(Path('.'), null, t as Parameters<typeof finish>[2], {})).toThrow(/流程/)
})
it('prevents a guided side task from satisfying the future QA requirement', async () => {
  const { send, read, done } = await running('guided', [[step('前端', 'front')], [step('验收', 'qa', 2)]])
  done('early', '后端工程师', 2)
  expect(read().workflow.current).toBe(0)
  done('ui', '前端工程师', 1)
  expect(status(read()).suggestedRoles ?? []).not.toContain('测试工程师')
  send(candidate)
  done('qa', '测试工程师', 3)
  send(pass)
  send({ op: 'reopen', criteria: ['two'] })
  expect(read().workflow).toMatchObject({ current: 0, completed: [] })
})
it('refuses to satisfy an ordinary development step with a read-only joint check', async () => {
  const { flow, set, call, create } = scenario()
  flow.steps = [[step('后端', 'back')], [step('验收', 'qa', 2)]]
  await set((await call()).revision)
  const t = create(1)
  const joint = { role: '后端工程师', jointCheck: true }
  pinStep(t.workflow, joint)
  completePinned(t.workflow, { op: 'release', completed: true, smokeStatus: 'PASS' }, joint)
  expect(t.workflow.current).toBe(0)
  t.workflow.stages[0][0].acceptJoint = true
  pinStep(t.workflow, joint)
  completePinned(t.workflow, { op: 'release', completed: true, smokeStatus: 'PASS' }, joint)
  expect(t.workflow.current).toBe(1)
})

function editorialFlow(): Workflow {
  const node = (role: string, fail: 0 | 1 | 2 = 0) => ({
    role,
    roleId: role,
    kind: 0 as const,
    label: role,
    fail,
    work: role,
  })
  return {
    name: '内容',
    team: '测试',
    business: true,
    mode: 'strict',
    revision: 'f1',
    current: 3,
    completed: [],
    stages: [
      [node('custom:选题'), { ...node('custom:制作'), work: '旧版' }],
      [node('custom:文案'), node('custom:跳过')],
      [{ ...node('custom:制作'), work: '新版', skill: 'film' }, node('custom:核稿')],
      [node('custom:核稿', 1), node('custom:审片', 2), node('custom:校对')],
    ],
    skipped: [{ stage: 1, role: 'custom:跳过', label: '选填', reason: '已确认' }],
  }
}
it('keeps parallel business rejections separate and defers a hold until the last sibling reports', () => {
  const workflow = editorialFlow()
  const t = {
    stage: 'plan' as const,
    owner: 'editor',
    next: 'check',
    jobs: {} as Record<string, object>,
    workflow,
  }
  const release = (role: string, result: 'FAIL' | 'PASS') => {
    const event = { op: 'release', completed: true, result }
    recordStep(workflow, event, role)
    applyFailurePolicy(t, event)
  }
  t.jobs = { b: {}, c: {} }
  release('custom:核稿', 'FAIL')
  expect(workflow.failure?.action).toBe('decide')
  expect(revisionRoles(workflow)).toEqual(['custom:制作', 'custom:文案', 'custom:选题'])
  expect(workflowTask(workflow, 'custom:制作')).toMatchObject({ work: '新版', skill: 'film' })
  t.jobs = { c: {} }
  release('custom:审片', 'FAIL')
  expect(t.stage).toBe('plan')
  t.jobs = {}
  release('custom:校对', 'PASS')
  expect(t).toMatchObject({ stage: 'paused', previous: 'plan' })
  expect(workflow).toMatchObject({
    completed: [2],
    failure: { action: 'hold' },
    otherFailures: [{ action: 'decide' }],
  })
  t.stage = 'plan'
  applyFailurePolicy(t, { op: 'release' })
  expect(t.stage).toBe('plan')
  release('custom:审片', 'PASS')
  expect(workflow.failure?.role).toBe('custom:核稿')
  expect(workflow.completed).toEqual([2, 1])
  release('custom:核稿', 'PASS')
  expect(workflow.current).toBe(4)
  expect(workflow.failure).toBeUndefined()
  expect(workflow.otherFailures).toBeUndefined()
})
it('does not treat interrupted work as a business decision or grant a first node upstream roles', () => {
  const flow = editorialFlow()
  flow.current = 0
  recordStep(flow, { op: 'release', completed: false }, 'custom:选题')
  expect(flow.failure).toBeUndefined()
  expect(flow.completed).toEqual([])
  recordStep(flow, { op: 'release', completed: true, result: 'FAIL' }, 'custom:选题')
  expect(revisionRoles(flow)).toEqual([])
  expect(flow.failure?.action).toBe('return')
})
