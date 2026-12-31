import { describe, expect, expectTypeOf, it } from 'vitest'
import { status } from '../scheduler/actions-status'
import { apply, fresh } from '../scheduler/rd'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Connection } from '../scheduler/runtime'
import { sandbox, stamp } from './fixture'

type Task = Parameters<typeof apply>[0]
type Input = Parameters<typeof apply>[1]

const qa = '测试工程师'
const lead = '研发总负责人'
const developer = '后端工程师'
const note = '按当前验收范围处理'
const job = 'api'
const ref = 'dispatch:1'
const candidate = 'v1'
const evidence = '核对接口结果'
function task(extra: Partial<Task> = {}): Task {
  return {
    ...fresh({ item: 1, title: '目录', project: 'demo', criteria: ['list'] }, stamp),
    run: 'run-1',
    ...extra,
  }
}
function testing(extra: Partial<Task> = {}) {
  return task({ stage: 'test', candidate, owner: qa, tester: qa, testRef: ref, ...extra })
}
function send(t: Task, event: Input, rows: Task[] = [t], db: Connection | null = null) {
  return apply(t, event, rows, db)
}

it('exposes operation-specific inputs and a mutation-only null result', () => {
  expectTypeOf<Task>().not.toBeAny()
  expectTypeOf<Input>().not.toBeAny()
  expectTypeOf<ReturnType<typeof apply>>().toEqualTypeOf<null>()
  expectTypeOf<{ op: 'reserve'; job: string }>().not.toMatchTypeOf<Input>()
  expectTypeOf<{ op: 'nonexistent' }>().not.toMatchTypeOf<Input>()
  expectTypeOf<{
    op: 'verdict'
    result: 'FAIL'
    candidate: string
    evidence: string
  }>().not.toMatchTypeOf<Input>()
  expectTypeOf<{
    op: 'verdict'
    result: 'PASS'
    candidate: string
    evidence: string
    passed: string[]
  }>().not.toMatchTypeOf<Input>()
  expect(send(task(), { op: 'new' })).toBeNull()
})

describe('stage transitions', () => {
  it('retains an unproven runtime job if the original tester is missing', () => {
    const t = testing({ jobs: { [job]: { role: qa, resources: [], ref } } })
    Reflect.set(t, 'build', { validation: 'runtime' })
    delete t.tester
    expect(() => send(t, { op: 'release', job, note, ref, confirmed: true, completed: true })).toThrow()
    expect(t.jobs[job]).toBeDefined()
  })
  it('does not reopen a ticket with an explicitly invalid mode', () => {
    const t = task({ stage: 'done' })
    Reflect.set(t, 'mode', null)
    expect(() => send(t, { op: 'reopen', note })).toThrow()
  })
  it('requires an explicit stored reference when releasing a legacy reservation', () => {
    const t = task({ stage: 'build', jobs: { [job]: { role: developer, resources: [], ref: '' } } })
    Reflect.deleteProperty(t.jobs[job], 'ref')
    const request = { op: 'release', job, note, confirmed: true, completed: false, ref: '' } as const
    const broken = { ...request }
    Reflect.deleteProperty(broken, 'ref')
    expect(() => send(t, broken)).toThrow()
    expect(t.jobs[job]).toBeDefined()
  })
  it('requires a canonical outcome before evaluating the verdict', () => {
    const t = testing()
    const verdict = {
      op: 'verdict',
      result: 'PASS',
      candidate,
      evidence,
      passed: ['list'],
      independent: true,
    } as const
    const raw = { ...verdict, passed: ['list'] }
    Reflect.set(raw, 'result', ' PASS ')
    expect(() => send(t, raw)).toThrow()
    expect(t.stage).toBe('test')
  })
  it('requires evidence, completes the active candidate and reopens into a fresh scope', () => {
    const t = task()
    for (const op of ['plan', 'build'] as const) {
      expect(send(t, { op, note })).toBeNull()
      expect(t.stage).toBe(op)
    }
    send(t, { op: 'candidate', candidate })
    expect(t).toMatchObject({ stage: 'test', candidate, history: [candidate], owner: qa, tester: qa })
    const verdict: Input = {
      op: 'verdict',
      result: 'PASS',
      candidate,
      evidence,
      passed: ['list'],
      independent: true,
    }
    expect(() => send(t, verdict)).toThrow('需要当前候选版本')
    t.testRef = ref
    send(t, verdict)
    expect(t).toMatchObject({ stage: 'done', owner: lead, next: '已验收', evidence })
    expect(() => send(t, { op: 'priority', priority: 'P1' })).toThrow('已关闭')
    send(t, { op: 'sync' })
    expect(t.synced).toBe(t.rev)
    send(t, { op: 'reopen', note, criteria: ['detail'] })
    expect(t).toMatchObject({ stage: 'plan', version: 2, candidate: '', evidence: '', criteria: ['detail'] })
    expect(t.testRef).toBeUndefined()
    send(t, { op: 'build', note })
    expect(() => send(t, { op: 'candidate', candidate })).toThrow('唯一构建标识')
  })

  it('retains the original stage across holds and requires fresh evidence after blocking a test', () => {
    const t = testing()
    send(t, { op: 'blocked', note })
    send(t, { op: 'paused', note })
    expect(t).toMatchObject({ previous: 'test', stage: 'paused' })
    expect(t.testRef).toBeUndefined()
    send(t, { op: 'resume', note })
    expect(t.stage).toBe('test')
    expect(t.previous).toBeUndefined()
    expect(() => send(t, { op: 'resume', note })).toThrow('无需恢复')
  })

  it('keeps a staged assessment item open and advances its phase queue after PASS', () => {
    const t = task({ phaseQueue: [{ criteria: ['second'], label: 'H02' }] })
    send(t, { op: 'plan', note })
    send(t, { op: 'build', note })
    send(t, { op: 'candidate', candidate })
    t.testRef = ref
    send(t, { op: 'verdict', result: 'PASS', candidate, evidence, passed: ['list'], independent: true })
    expect(t).toMatchObject({
      stage: 'plan',
      version: 2,
      criteria: ['second'],
      next: 'H02 · 上一阶段已通过，继续本事项',
    })
    expect(t.phaseQueue).toEqual([])
  })

  it('defaults a bounded low-risk source build to the implementing role self-check', () => {
    const t = task({
      projectId: 'demo',
      coordinatorChat: 'coord',
      strategy: { exposure: 'low' },
      review: { size: 'S', steps: [], accepted: {} },
      workspace: { mode: 'write', head: 'h' },
    })
    send(t, { op: 'plan', note })
    send(t, {
      op: 'build',
      note,
      risk: 'low',
      integration: 'source',
      role: developer,
      sourceReason: '低风险源码变更',
    })
    expect(t.verification).toMatchObject({ kind: 'self', role: developer, validation: 'source' })
  })
  it('reopens with a queue, appends a phase and clears previous evidence on promotion', () => {
    const t = task({ stage: 'done', coordinatorChat: 'lead', version: 3 })
    send(t, { op: 'reopen', note, criteria: ['new'], phaseQueue: [{ criteria: ['follow'], label: 'Next' }] })
    send(t, { op: 'phases', phaseQueue: [{ criteria: ['last'] }] })
    expect(() => send(t, { op: 'phases', phaseQueue: [{ criteria: ['last'] }] })).toThrow()
    send(t, { op: 'build', note })
    send(t, { op: 'candidate', candidate })
    Object.assign(t, {
      testRef: ref,
      usage: { dev: { text: 'previous', ac: ['new'] } },
      transfer: {},
      rounds: 1,
    })
    send(t, { op: 'verdict', result: 'PASS', candidate, evidence, passed: ['new'], independent: true })
    expect(t).toMatchObject({
      version: 5,
      criteria: ['follow'],
      currentPhase: 'Next',
      stage: 'plan',
      rounds: 0,
      phaseQueue: [{ criteria: ['last'] }],
    })
    for (const name of ['usage', 'caseReport', 'transfer', 'testRef', 'assessment'])
      expect(t).not.toHaveProperty(name)
  })

  it('leaves the remaining queue untouched on failure, resuming only the named next report', () => {
    const t = testing({ mode: 'report', phaseQueue: [{ criteria: ['second'] }, { criteria: ['third'] }] })
    send(t, { op: 'verdict', candidate, result: 'FAIL', failed: ['list'], evidence })
    expect(t).toMatchObject({
      stage: 'done',
      reportedFailures: ['list'],
      phaseQueue: [{ criteria: ['second'] }, { criteria: ['third'] }],
    })
    const wrong = structuredClone(t)
    expect(() => send(wrong, { op: 'reopen', criteria: ['third'], note })).toThrow('队首')
    send(t, { op: 'reopen', criteria: ['second'], note })
    expect(t).toMatchObject({ stage: 'plan', criteria: ['second'], phaseQueue: [{ criteria: ['third'] }] })
    expect(t.phaseIssues).toEqual([{ version: 1, criteria: ['list'], result: 'FAIL' }])
  })
  it('can record an isolated blocked report without a fabricated candidate or a false batch pass', () => {
    const t = task({
      stage: 'build',
      currentPhase: 'first',
      mode: 'report',
      phaseQueue: [{ criteria: ['second'] }],
    })
    const blocked = { op: 'phase-blocked', note, evidence, reviewed: true } as const
    const measured = testing({
      mode: 'report',
      currentPhase: 'first',
      cases: { case1: { ac: 'list', action: 'view', expect: 'ready', via: 'ui' } },
    })
    const status = (value: 'FAIL' | 'BLOCKED') =>
      Object.assign(structuredClone(measured), {
        caseReport: {
          ref,
          version: measured.version,
          candidate,
          results: { case1: { status: value, via: 'ui', actual: 'error', evidence } },
        },
      })
    expect(() => send(status('FAIL'), blocked)).toThrow()
    const unavailable = status('BLOCKED')
    send(unavailable, blocked)
    expect(unavailable.reportGaps).toEqual({ case1: 'BLOCKED' })
    expect(() => send({ ...t, mode: 'delivery' }, blocked)).toThrow()
    expect(() => send({ ...t, projectId: 'prod' }, blocked)).toThrow()
    expect(() => send({ ...t, jobs: { work: { role: developer, ref, resources: [] } } }, blocked)).toThrow()
    send(t, blocked)
    expect(t).toMatchObject({
      stage: 'done',
      reportGaps: { list: 'BLOCKED' },
      phaseQueue: [{ criteria: ['second'] }],
    })
    send(t, { op: 'reopen', criteria: ['second'], note })
    send(t, { op: 'build', note })
    send(t, { op: 'candidate', candidate })
    t.testRef = ref
    send(t, { op: 'verdict', candidate, result: 'PASS', independent: true, passed: ['second'], evidence })
    expect(t).toMatchObject({
      stage: 'done',
      phaseIssues: [{ version: 1, criteria: ['list'], result: 'BLOCKED' }],
    })
  })
  it('keeps manual approval mandatory when a non-project report resumes at its next phase', () => {
    const t = task({
      mode: 'report',
      currentPhase: 'one',
      stage: 'done',
      phaseQueue: [{ criteria: ['next'] }],
      review: { steps: [], accepted: {}, mode: 'auto' },
    })
    send(t, { op: 'reopen', criteria: ['next'], requiredSteps: ['solution'], note })
    expect(t.review?.manual).toContain('solution')
    expect(status({ ...t, updated: stamp })).toMatchObject({
      nextAction: 'prepare-review',
      reviewStep: 'solution',
    })
    send(t, { op: 'review', step: 'solution', artifact: 'plan.md', note })
    expect(status({ ...t, updated: stamp })).toMatchObject({
      stage: 'decision',
      awaiting: 'user',
      reviewStep: 'solution',
    })
    const request = t.approval!.id
    send(t, { op: 'answer', request, choice: 'revise', verified: true, replyRef: 'first', note })
    expect(status({ ...t, updated: stamp })).toMatchObject({
      nextAction: 'prepare-review',
      reviewStep: 'solution',
    })
  })
  it.each([false, true])(
    'retains a blocked isolated phase after a candidate was already recorded (resumed=%s)',
    (resumed) => {
      const t = testing({
        mode: 'report',
        currentPhase: 'first',
        testRef: undefined,
        phaseQueue: [{ criteria: ['second'] }],
      })
      const decision = { op: 'verdict', candidate, result: 'BLOCKED', evidence, note } as const
      const blocked = { op: 'phase-blocked', reviewed: true, evidence, note } as const
      expect(() => send(structuredClone(t), blocked)).toThrow()
      send(t, decision)
      expect(t.stage).toBe('blocked')
      if (resumed) send(t, { op: 'resume', note })
      expect(status({ ...t, updated: stamp }).next).toContain('phase-blocked')
      expect(status({ ...t, updated: stamp })).not.toHaveProperty('dispatch')
      expect(() => send(structuredClone(t), { op: 'reopen', criteria: ['second'], note })).toThrow(
        'phase-blocked',
      )
      if (resumed) expect(() => send(structuredClone(t), decision)).toThrow('phase-blocked')
      for (const invalid of [
        { mode: 'delivery' as const },
        { projectId: 'real' },
        { stage: 'paused' as const },
        { assessment: { ...t.assessment!, candidate: 'earlier' } },
        { assessment: { ...t.assessment!, version: 0 } },
        { assessment: { ...t.assessment!, testRef: 'prior' } },
        { assessment: { ...t.assessment!, result: 'FAIL' } },
        { slotWait: { worker: { role: developer, resources: [] } } },
        { jobs: { work: { role: qa, ref, resources: [] } } },
        {
          approval: {
            id: 'a',
            step: 'solution',
            prior: 'plan' as const,
            artifact: 'a',
            summary: 'review',
            version: 1,
          },
        },
      ])
        expect(() => send({ ...structuredClone(t), ...invalid }, blocked)).toThrow()
      send(t, blocked)
      expect(t.stage).toBe('done')
      expect(t.reportGaps).toEqual({ list: 'BLOCKED' })
      expect(t.phaseIssues).toEqual([{ version: 1, criteria: ['list'], result: 'BLOCKED' }])
      expect(t.phaseQueue).toEqual([{ criteria: ['second'] }])
      expect(() => send(t, blocked)).toThrow()
      send(t, { op: 'reopen', criteria: ['second'], note })
      expect(t).toMatchObject({ stage: 'plan', version: 2, criteria: ['second'], phaseQueue: [] })
      expect(t.phaseIssues).toHaveLength(1)
    },
  )
  it('keeps waiting work until unqueued and refuses a revision that duplicates the next batch', () => {
    const t = task({
      stage: 'build',
      nextBatch: ['later'],
      slotWait: { api: { role: developer, resources: ['slot:1/api'] } },
    })
    expect(() => send(t, { op: 'candidate', candidate })).toThrow('仍有资源排队')
    expect(() => send(t, { op: 'revise', note, criteria: ['later'] })).toThrow('不得把已排入')
    send(t, { op: 'unqueue', job, note })
    expect(t.slotWait).toBeUndefined()
    send(t, { op: 'revise', note, criteria: ['list', 'detail'] })
    expect(t).toMatchObject({ version: 2, criteria: ['list', 'detail'], stage: 'plan', nextBatch: ['later'] })
  })

  it('routes verified failures to repair, keeps report-only failures out of repair, and caps retries', () => {
    const failed: Input = {
      op: 'verdict',
      result: 'FAIL',
      candidate,
      evidence,
      failed: ['list'],
      owner: developer,
      cause: '分页',
      note,
    }
    const t = testing()
    send(t, failed)
    expect(t).toMatchObject({
      stage: 'fix',
      rounds: 1,
      owner: developer,
      repair: { failed: ['list'], baseline: candidate, tester: qa },
    })
    expect(() => send(t, { op: 'candidate', candidate: 'v2' })).toThrow('修复派工回执')
    const report = testing({ mode: 'report' })
    send(report, failed)
    expect(report).toMatchObject({ stage: 'done', rounds: 0, reportedFailures: ['list'] })
    expect(report.repair).toBeUndefined()
    const exhausted = testing({ rounds: 3 })
    send(exhausted, failed)
    expect(exhausted).toMatchObject({ stage: 'decision', previous: 'escalate' })
    expect(() => send(exhausted, { op: 'resume', note })).toThrow('返工已用完')
  })

  it('requires a diagnosis and a new ruling for a repeated cause', () => {
    const t = testing({ causes: { 分页: 1 } })
    send(t, { op: 'verdict', result: 'FAIL', candidate, failed: ['list'], evidence })
    expect(t.stage).toBe('diagnose')
    const route: Input = { op: 'route', note, owner: developer, cause: '分页' }
    expect(() => send(t, route)).toThrow('定位回执')
    if (!t.repair) throw Error('缺少返工记录')
    t.repair.diagnoseRef = 'diag'
    send(t, route)
    expect(t.stage).toBe('escalate')
    const ruling: Input = { op: 'ruling', note, owner: developer, reviewed: true }
    t.rulings = [{ plan: note, failed: ['list'] }]
    expect(() => send(t, ruling)).toThrow('需调整处理方案')
    send(t, { ...ruling, note: '调整请求参数' })
    expect(t).toMatchObject({ stage: 'fix', rounds: 1, repair: { ruling: { testRef: ref } } })
  })
})

describe('dispatch and receipt', () => {
  it('reserves nonconflicting resources and checks worker ownership and stop proof before reuse', () => {
    const db = new Connection(sandbox().db)
    try {
      const t = task({ stage: 'build' })
      const other = task({ stage: 'build', item: 2, run: 'run-2' })
      const rows = [t, other]
      const reserve: Input = {
        op: 'reserve',
        role: developer,
        job,
        resources: ['SERVICE:127.0.0.1/8080'],
        note,
      }
      send(t, reserve, rows, db)
      expect(t.jobs.api).toMatchObject({
        role: developer,
        resources: ['service:localhost/8080'],
        instruction: note,
        ref: '',
      })
      expect(() => send(other, reserve, rows, db)).toThrow('与事项 #1')
      expect(() => send(t, { op: 'cancel', note })).toThrow('仍有在途')
      send(t, { op: 'attach', job, ref, taskId: 'worker-1' }, rows, db)
      expect(t.jobs.api).toMatchObject({
        ref,
        taskId: 'worker-1',
        checkpoint: { done: '已派工，等待执行证据' },
      })
      const stop: Input = {
        op: 'escalation',
        event: 'halt',
        run: t.run,
        taskId: 'worker-1',
        job,
        ref,
        stopReason: 'process-exited',
      }
      expect(() => send(t, { ...stop, ref: 'other' })).toThrow('非本次在途')
      send(t, stop)
      expect(t.jobs.api.attention).toMatchObject({ event: 'halt', stopReason: 'process-exited' })
      send(t, { op: 'release', job, ref, confirmed: true, note })
      expect(t.jobs).toEqual({})
      expect(t.checkStop?.api).toMatchObject({ ref, role: developer })
      expect(() => send(t, { op: 'cancel', note })).toThrow('先核实副作用')
      expect(() => send(t, { op: 'checked', job, ref: 'other', note })).toThrow('引用不符')
      send(t, { op: 'checked', job, ref, note })
      expect(t.checkStop).toBeUndefined()
      send(t, { op: 'cancel', note })
      expect(t.stage).toBe('canceled')
    } finally {
      db.finish(false)
    }
  })

  it('protects the original queued scope and test options', () => {
    const t = task({
      stage: 'test',
      tester: qa,
      slotWait: { api: { role: qa, resources: ['slot:1/api'], scope: ['list'], fullRetest: true } },
    })
    const event: Input = { op: 'reserve', role: qa, job, note }
    expect(() => send(t, { ...event, fullRetest: false })).toThrow('不能改动原排队任务')
    expect(() => send(t, { ...event, scope: ['different'] })).toThrow('沿用排队')
    expect(t.jobs).toEqual({})
  })

  it('keeps a queued assignment intact, reuses the original graph and routes its bot receipt', () => {
    const p = sandbox()
    writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ policy: { maxExecutors: 1 } }))
    const db = new Connection(p.db)
    try {
      const t = task({ stage: 'build', coordinatorChat: 'lead' })
      const other = task({
        item: 2,
        stage: 'build',
        jobs: { other: { ref: 'busy', role: qa, resources: ['slot:2/other'] } },
      })
      const request: Input = { op: 'reserve', job, role: developer, scope: ['list'], note }
      send(t, { op: 'graph', nodes: [{ job, role: developer, artifact: 'API' }] })
      send(t, request, [t, other], db)
      expect(t.jobs).toEqual({})
      expect(t.slotWait?.api).toMatchObject({ scope: ['list'], role: developer, chat: 'new' })
      send(t, { op: 'reserve', job, role: developer, note }, [t], db)
      expect(t.slotWait).toBeUndefined()
      expect(t.jobs.api).toMatchObject({ scope: ['list'], target: 'new', graphReady: true })
      const chat = '00000000-0000-4000-8000-000000000001'
      const attach: Input = { op: 'attach', job, ref: 'msg_1', chat }
      expect(() => send(t, { ...attach, ref })).toThrow('原始 Bot 消息')
      send(t, attach)
      expect(t.chats).toEqual({ [developer]: chat })
      expect(t.usedChats).toEqual([chat])
      expect(() => send(t, attach)).toThrow('重复派工引用')
      t.jobs.child = { role: 'Worker', ref: 'dispatch:2', parentRef: attach.ref, resources: [] }
      const release: Input = { op: 'release', job, ref: attach.ref, confirmed: true, completed: true, note }
      expect(() => send(t, release)).toThrow('结束关联辅助任务')
      delete t.jobs.child
      send(t, release)
      expect(t.jobs).toEqual({})
      expect(t.lastStep).toMatchObject({ completed: true, ref: attach.ref })
    } finally {
      db.finish(false)
    }
  })

  it('rejects a changed runtime and keeps the previous observation until a valid receipt', () => {
    const before = { pid: 1, stamp: 22n, deployment: 'dev' }
    const t = testing({
      environment: 'dev',
      build: {
        version: 1,
        candidate,
        caseDesign: false,
        head: 'h',
        environment: 'dev',
        validation: 'runtime',
      },
      jobs: { api: { role: qa, ref, resources: [], before, after: { ...before, pid: 9 } } },
      runtimeProof: { candidate, ref: 'prior', observed: before },
    })
    const release: Input = { op: 'release', job, ref, note, confirmed: true, completed: true }
    expect(() => send(t, release)).toThrow('前后观测')
    expect(t.runtimeProof?.ref).toBe('prior')
    t.jobs.api.after = { ...before }
    send(t, release)
    expect(t.runtimeProof).toEqual({ candidate, ref, observed: before })
    expect(t.testRef).toBe(ref)
    expect(t.checkStop).toBeUndefined()
  })

  it('accepts a blocked verdict during stop checks but does not permit a pass', () => {
    const t = testing({ checkStop: { api: { role: qa, ref, resources: [] } } })
    expect(() =>
      send(t, { op: 'verdict', result: 'PASS', candidate, evidence, passed: ['list'], independent: true }),
    ).toThrow('逐项 checked')
    send(t, { op: 'verdict', result: 'BLOCKED', candidate, evidence, note })
    expect(t).toMatchObject({ stage: 'blocked', previous: 'test', checkStop: { api: { ref } } })
    expect(t.testRef).toBeUndefined()
    expect(() => send(t, { op: 'checked', job, ref, note, completed: true })).toThrow('暂停或阻塞期间')
  })
})
