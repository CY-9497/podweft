import { afterEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { run } from '../scheduler/actions'
import { CliError } from '../scheduler/collections'
import { readCards } from '../engine/ledger'
import { chatChoice } from '../scheduler/session-policy'
import { dispatch_context } from '../scheduler/dispatch-context'
import { fresh } from '../scheduler/task-card'
import * as coord from '../scheduler/coord'
import { mutate } from '../scheduler/mutation'
import { Path, transaction } from '../scheduler/runtime'
import type { Command, LedgerEvent } from '../scheduler/commands'
import { block } from '../scheduler/casebook'
import { fingerprint } from '../scheduler/projects'
import { withDb } from '../engine/store'
import { insert, sandbox, sample, stamp } from './fixture'

afterEach(() => vi.restoreAllMocks())
const lead = randomUUID(),
  chat = randomUUID()
const role = '前端工程师',
  qa = '测试工程师'
const request = { action: 'dispatch', role, job: 'design', note: '按既有方案补足界面' }
const opt = { action: 'act', arg: '10', orca: 'fake' }
it('runs an ordered plan without retrying a dispatch that has an uncertain outcome', () => {
  const { read, execute, send } = scenario()
  const steps = [{ action: 'build', note: 'prepare' }, request]
  expect(() => run(opt, { action: 'steps', rev: 1, steps: [request, request] }, execute)).toThrow()
  expect(execute).not.toHaveBeenCalled()
  const result = run(opt, { action: 'steps', rev: 1, steps }, execute)
  expect(result).toMatchObject({
    stage: 'build',
    completed: ['build'],
    delivery: { pending: expect.any(String) },
  })
  expect(send).toHaveBeenCalledOnce()
  expect(read().jobs?.design.ref).toBe('')
  expect(() => run(opt, { action: 'steps', rev: 1, steps }, execute)).toThrow()
  expect(send).toHaveBeenCalledOnce()
})
function scenario(extra: object = {}) {
  const p = sandbox()
  const t = fresh({ item: 10, project: 'test', title: '测试派工', criteria: ['A'] }, stamp)
  Object.assign(t, { stage: 'plan', rev: 1, run: 'run_10', coordinatorChat: lead }, extra)
  insert(p, t)
  vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
  const send = vi.spyOn(coord, 'cli').mockImplementation(() => {
    throw Error('unexpected host call')
  })
  const execute = vi.fn((cmd: Command) => {
    const db = transaction(Path(p.base))
    let ok = false
    try {
      const result = mutate(db, JSON.parse(cmd.arg!) as LedgerEvent, lead)
      ok = true
      return result
    } finally {
      db.finish(ok)
    }
  })
  return { p, t, send, execute, read: () => withDb(p.db, (db) => db.tickets().find((t) => t.item === 10)!) }
}
it('recovers a blocked report using the saved evidence and reopens only the authorized head', () => {
  const { execute, read } = scenario({
    stage: 'test',
    mode: 'report',
    currentPhase: 'one',
    candidate: 'prerequisite',
    evidence: 'missing instance',
    assessment: {
      result: 'BLOCKED',
      version: 1,
      candidate: 'prerequisite',
      testRef: null,
      failed: [],
      passed: [],
    },
    cases: { x: { ac: 'A', via: 'ops', action: 'check', expect: 'reachable' } },
    phaseQueue: [{ criteria: ['B'] }, { criteria: ['C'] }],
  })
  const blocked = {
    action: 'phase-blocked',
    reviewed: true,
    note: 'no isolated host',
    evidence: 'missing instance',
  }
  expect(run({ ...opt, action: 'next' }, {}, execute)).toMatchObject({ nextAction: 'phase-blocked' })
  expect(run(opt, blocked, execute)).toMatchObject({
    stage: 'done',
    phase: { next: ['B'] },
    phaseIssues: [{ result: 'BLOCKED' }],
  })
  expect(() => run(opt, { action: 'finish', note: 'wrong' }, execute)).toThrow()
  expect(() => run(opt, { action: 'reopen', criteria: ['C'], note: 'wrong' }, execute)).toThrow(/队首/)
  expect(
    run(
      opt,
      { action: 'reopen', criteria: ['B'], requiredSteps: ['solution'], note: 'approved to continue' },
      execute,
    ),
  ).toMatchObject({ stage: 'plan', reviewStep: 'solution', phase: { next: ['C'] } })
  expect(() => run(opt, { action: 'build', note: 'skip approval' }, execute)).toThrow(/审批/)
  expect(read().phaseIssues).toHaveLength(1)
})
it('explains how to extend a live assignment before reserving another job for the same role', () => {
  const { execute, send } = scenario({
    stage: 'build',
    jobs: { first: { role, ref: 'msg_original', chat, resources: [] } },
  })
  expect(() => run(opt, { ...request, job: 'second' }, execute)).toThrow(/first.*原派工/)
  expect(execute).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})
it('stops an adjacent command when another update lands before the next operation', () => {
  const { p, execute, send } = scenario()
  const other = (cmd: Command) => {
    const result = execute(cmd)
    withDb(p.db, (db) => db.run("UPDATE tickets SET data=json_set(data,'$.rev',3) WHERE id=10"), 'write')
    return result
  }
  expect(() =>
    run(opt, { action: 'steps', rev: 1, steps: [{ action: 'build', note: 'prepare' }, request] }, other),
  ).toThrow('其他操作')
  expect(send).not.toHaveBeenCalled()
})
it('continues the original report through two isolated phases with actual receipts and no extra sends', () => {
  const { read, execute, send, p } = scenario({
    stage: 'done',
    mode: 'report',
    version: 6,
    chats: { [role]: chat, [qa]: randomUUID() },
    intakeId: 'existing',
  })
  run(
    opt,
    {
      action: 'reopen',
      note: 'resume',
      criteria: ['one'],
      phaseQueue: [{ criteria: ['two'] }],
      checks: { one: ['result'] },
    },
    execute,
  )
  const assigned = new Set<string>([chat])
  function prepare(r: string, ref: string) {
    let title = ''
    const id = randomUUID()
    send
      .mockImplementationOnce((_exe, ...args) => {
        expect(args[args.indexOf('--chat') + 1]).toBe('new')
        title = String(args[args.indexOf('--subject') + 1])
        return { messageId: ref }
      })
      .mockImplementationOnce(() => ({ bot: r, chats: [{ id, title }] }))
    return id
  }
  for (const ac of ['one', 'two']) {
    const dev = 'dev' + ac,
      tester = 'qa' + ac,
      candidate = 'build-' + ac
    const devChat = prepare(role, 'msg_' + dev)
    const via = ac === 'one' ? 'source' : 'ui'
    const build = {
      action: 'build',
      note: 'develop',
      sessionScope: 'repo@' + ac,
      checks: { [ac]: [via === 'ui' ? 'flow' : 'result'] },
      cases: { C1: { ac, action: 'exercise input', via, expect: 'works' } },
    }
    const go = (...steps: object[]) => run(opt, { action: 'steps', rev: read().rev, steps }, execute)
    expect(go(build, { ...request, job: dev })).toMatchObject({ delivery: { attached: true, chat: devChat } })
    const ticket = read(),
      db = transaction(Path(p.base))
    try {
      mutate(
        db,
        {
          item: 10,
          rev: ticket.rev,
          version: ticket.version,
          op: 'handoff',
          event: randomUUID(),
          job: dev,
          ref: 'msg_' + dev,
          transfer: { candidate, command: 'test ' + ac },
        },
        devChat,
      )
      db.finish(true)
    } catch (e) {
      db.finish(false)
      throw e
    }
    expect(read().rev).toBe(ticket.rev)
    const review = (job: string) => ({
      action: 'review',
      job,
      ref: 'msg_' + job,
      confirmed: true,
      completed: true,
      note: 'received',
    })
    const qaChat = prepare(qa, 'msg_' + tester)
    expect(
      go(
        review(dev),
        { action: 'verify', candidate, validation: 'source', note: 'check' },
        { action: 'dispatch', job: tester, role: qa, chat: 'new', note: 'independent check' },
      ),
    ).toMatchObject({ delivery: { attached: true, chat: qaChat } })
    expect(read().transfer[role].details).toMatchObject({ candidate })
    const inspection = transaction(Path(p.base))
    try {
      const context = dispatch_context(inspection, 'msg_' + tester)
      expect(context).toMatchObject({
        handoff: { [role]: { candidate, command: 'test ' + ac } },
        cases: { C1: { via, ac } },
      })
      expect(context).not.toHaveProperty('observe')
    } finally {
      inspection.finish(false)
    }
    assigned.add(read().chats![qa])
    assigned.add(read().chats![role])
    const results = { C1: { status: 'PASS', via, actual: 'input works', evidence: 'verified output' } }
    expect(
      go(
        { ...review(tester), results },
        {
          action: 'decide',
          candidate,
          result: 'PASS',
          reviewed: true,
          evidence: 'confirmed output',
          note: 'complete',
        },
      ),
    ).toMatchObject({ stage: ac === 'one' ? 'plan' : 'done' })
    if (ac === 'one') {
      expect(read().checks).toEqual({ two: ['result'] })
      expect(read().transfer).toBeUndefined()
      expect(read().cases).toBeUndefined()
    }
  }
  expect(assigned.size).toBe(5)
  expect(send).toHaveBeenCalledTimes(8)
})
it('reuses the developer after an inferred first baseline, with a fresh blind QA chat', () => {
  const { read, execute, send, p } = scenario({
    mode: 'report',
    intakeId: 'existing',
    phaseQueue: [{ criteria: ['B'] }],
    currentPhase: 'A',
  })
  const sha = 'c'.repeat(40)
  const qaChat = randomUUID()
  const assign = (id: string, job: string, name: string) => {
    let title = ''
    send
      .mockImplementationOnce((_exe, ...args) => {
        expect(args[args.indexOf('--chat') + 1]).toBe('new')
        title = String(args[args.indexOf('--subject') + 1])
        return { messageId: 'msg_' + job }
      })
      .mockImplementationOnce(() => ({ bot: name, chats: [{ id, title }] }))
  }
  const go = (...steps: object[]) => run(opt, { action: 'steps', steps, rev: read().rev }, execute)
  const cases = (ac: string) => ({ check: { ac, action: 'check', expect: 'works', via: 'source' } })
  const review = (job: string) => ({
    action: 'review',
    job,
    ref: 'msg_' + job,
    confirmed: true,
    completed: true,
    note: 'receipt',
  })
  assign(chat, 'dev', role)
  go(
    { action: 'build', cases: cases('A'), note: 'develop' },
    { ...request, job: 'dev', note: 'https://github.com/org/app/issues/1 ' + sha },
  )
  expect(read().chatScopes[role]).toMatchObject({ key: 'org/app@' + sha })
  assign(qaChat, 'qa', qa)
  go(
    { ...review('dev'), transfer: { cache: 'compatible tools', candidate: 'v1' } },
    { action: 'verify', candidate: 'v1', note: 'ready' },
    { action: 'dispatch', job: 'qa', role: qa, note: 'independent' },
  )
  go(
    {
      ...review('qa'),
      results: { check: { status: 'PASS', via: 'source', actual: 'works', evidence: 'proof' } },
    },
    {
      action: 'decide',
      reviewed: true,
      result: 'PASS',
      candidate: 'v1',
      evidence: 'confirmed',
      note: 'pass',
    },
  )
  send.mockImplementationOnce((_exe, ...args) => {
    expect(args[args.indexOf('--chat') + 1]).toBe(chat)
    return { messageId: 'msg_dev2' }
  })
  expect(
    go(
      {
        action: 'build',
        repository: 'org/app',
        baseline: sha,
        blind: true,
        cases: cases('B'),
        note: 'develop',
      },
      { ...request, job: 'dev2' },
    ),
  ).toMatchObject({ delivery: { attached: true, chat } })
  const db = transaction(Path(p.base))
  try {
    expect(dispatch_context(db, 'msg_dev2')).toMatchObject({ cacheHint: { cache: 'compatible tools' } })
  } finally {
    db.finish(false)
  }
  const newQa = randomUUID()
  assign(newQa, 'qa2', qa)
  expect(
    go(
      review('dev2'),
      { action: 'verify', candidate: 'v2', note: 'ready' },
      { action: 'dispatch', role: qa, job: 'qa2', note: 'independent' },
    ),
  ).toMatchObject({ delivery: { attached: true, chat: newQa } })
  expect(read().coordinatorChat).toBe(lead)
  expect(send).toHaveBeenCalledTimes(7)
})
it('reserves before one question, verifies a new chat by title and persists the attach event', () => {
  const { read, send, execute, p } = scenario()
  let subject = '',
    path = ''
  send
    .mockImplementationOnce((_exe, ...args) => {
      expect(read().jobs?.design).toMatchObject({ role, ref: '', target: 'new' })
      const argv = args.map(String)
      expect(argv.slice(0, 10)).toEqual([
        'orchestration',
        'send',
        '--run',
        'run_10',
        '--type',
        'question',
        '--to',
        'bot:' + role,
        '--chat',
        'new',
      ])
      path = argv[argv.indexOf('--body-file') + 1]
      subject = argv[argv.indexOf('--subject') + 1]
      const body = readFileSync(path, 'utf8')
      expect(body).toContain(request.note)
      expect(body).toContain('追加消息')
      expect(body).toContain('question')
      return { messageId: 'msg_design' }
    })
    .mockImplementationOnce(() => ({
      bot: role,
      chats: [
        { title: '研发总负责人：' + subject, id: chat },
        { title: subject, closed: true, id: randomUUID() },
      ],
    }))
  expect(run(opt, request, execute)).toMatchObject({
    rev: 3,
    delivery: { ref: 'msg_design', chat, attached: true },
  })
  expect(existsSync(path)).toBe(false)
  expect(read().jobs?.design).toMatchObject({ role, ref: 'msg_design', chat })
  expect(
    withDb(p.db, (db) => db.all("SELECT json_extract(data,'$.op') as op FROM events ORDER BY rowid")),
  ).toEqual([{ op: 'reserve' }, { op: 'attach' }])
  expect(() => run(opt, request, execute)).toThrow(/岗位在途/)
  expect(send).toHaveBeenCalledTimes(2)
})
it('reuses related chats, replacing them only at project or context boundaries', () => {
  const { t } = scenario({
    stage: 'build',
    version: 4,
    chats: { [role]: chat },
    sessionScope: 'repo@v1',
    chatScopes: { [role]: { key: 'repo@v1', version: 3 } },
  })
  expect(chatChoice(t, role, 0.72)).toMatchObject({ chat, contextAdvice: expect.any(String) })
  expect(chatChoice(t, role, 0.88)).toMatchObject({ chat: 'new' })
  expect(chatChoice({ ...t, sessionScope: 'repo@v2' }, role)).toMatchObject({ chat: 'new' })
  expect(chatChoice({ ...t, stage: 'fix' }, role, 0.92)).toEqual({ chat })
})
it('carries the original developer transfer to QA, strips private fields and isolates phases', () => {
  const { p, read, execute } = scenario({
    stage: 'build',
    mode: 'report',
    chats: { [role]: chat },
    jobs: { dev: { chat, role, ref: 'msg_dev', resources: [] } },
  })
  const details = {
    baseline: 'abc',
    candidate: 'v1',
    setup: 'install offline',
    command: 'test local',
    limits: 'unit only',
  }
  function post(actor: string, transfer: object) {
    const db = transaction(Path(p.base))
    try {
      const result = mutate(
        db,
        {
          item: 10,
          rev: 1,
          version: 1,
          op: 'handoff',
          event: randomUUID(),
          job: 'dev',
          ref: 'msg_dev',
          transfer,
        },
        actor,
      )
      db.finish(true)
      return result
    } catch (e) {
      db.finish(false)
      throw e
    }
  }
  expect(() => post(randomUUID(), details)).toThrow()
  expect(() => post(chat, { ...details, results: 'PASS' })).toThrow()
  expect(() => post(chat, { ...details, command: 'password=sample' })).toThrow()
  post(chat, details)
  run(
    opt,
    { action: 'review', job: 'dev', ref: 'msg_dev', confirmed: true, completed: true, note: 'received' },
    execute,
  )
  expect(read().transfer[role].details).toEqual(details)
  run(opt, { action: 'verify', candidate: 'v1', validation: 'source', note: 'QA' }, execute)
  const qaChat = randomUUID()
  withDb(
    p.db,
    (db) => {
      const ticket = db.tickets()[0]
      ticket.jobs = {
        qa: { role: qa, ref: 'msg_qa', chat: qaChat, resources: [], instruction: 'independent check' },
      }
      db.run('UPDATE tickets SET data=? WHERE id=10', JSON.stringify(ticket))
    },
    'write',
  )
  const db = transaction(Path(p.base))
  try {
    const ctx = dispatch_context(db, 'msg_qa')
    expect(ctx).toMatchObject({ handoff: { [role]: details }, instruction: 'independent check' })
    expect(ctx).not.toHaveProperty('observe')
  } finally {
    db.finish(false)
  }
})
it.each(['ambiguous', 'missing', 'failure', 'blank'])(
  'does not retry %s delivery when a reservation exists',
  (kind) => {
    const { read, send, execute } = scenario()
    let title = ''
    send
      .mockImplementationOnce((_exe, ...args) => {
        if (kind === 'failure') throw Error('unknown')
        title = String(args[args.indexOf('--subject') + 1])
        return kind === 'blank' ? { messageId: ' ' } : kind === 'missing' ? {} : { messageId: 'msg_sent' }
      })
      .mockImplementationOnce(() => ({
        bot: role,
        chats: [
          { title, id: chat },
          { title, id: randomUUID() },
        ],
      }))
    expect(run(opt, request, execute)).toMatchObject({
      rev: 2,
      delivery: { pending: expect.stringContaining('重发') },
    })
    expect(read().jobs?.design.ref).toBe('')
    if (kind === 'blank') expect(send).toHaveBeenCalledOnce()
    expect(() => run(opt, request, execute)).toThrow(/岗位在途/)
    expect(execute).toHaveBeenCalledOnce()
  },
)

it('guards the version, event envelope, QA stage and registered receipt before executing', () => {
  const { execute, send } = scenario({
    stage: 'build',
    jobs: { qa: { role: qa, ref: 'msg_qa', receipt: { evidence: '现场可见' } } },
  })
  expect(() => run(opt, { ...request, rev: 5 }, execute)).toThrow(/事项已变化/)
  expect(() => run(opt, { ...request, op: 'new' }, execute)).toThrow(/底层事件/)
  expect(() => run(opt, { ...request, role: qa }, execute)).toThrow(/先 verify/)
  expect(() =>
    run(
      opt,
      { action: 'review', job: 'qa', ref: 'msg_qa', confirmed: true, completed: true, evidence: '改写回执' },
      execute,
    ),
  ).toThrow(/禁止重新转录/)
  expect(execute).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

const testCase = { ac: 'A', action: '查询', via: 'api', expect: '返回列表' }
const step = { priority: 'P1', kind: 'logic', input: '读取' }
const retest = {
  action: 'retest',
  fromItem: 3,
  candidate: 'v2',
  job: 'recheck',
  reviewed: true,
  dataMode: 'read' as const,
  runtimeDigest: 'a'.repeat(64),
  note: '重测列表',
}
function report() {
  const fixture = scenario({
    stage: 'queued',
    mode: 'report',
    strategy: { workType: 'verify' },
    projectId: 'demo',
    environment: 'local',
    relatedItem: 3,
  })
  const { p } = fixture
  const root = join(p.home, 'project')
  mkdirSync(root)
  execFileSync('git', ['init', '-q'], { cwd: root, windowsHide: true })
  const project = {
    root,
    name: 'demo',
    personalBranch: 'dev',
    integrationBranch: 'main',
    environment: 'local',
  }
  const runtime = { mode: 'single', services: ['local/service'] }
  writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ projects: { demo: project } }))
  writeFileSync(join(p.base, 'environments.json'), JSON.stringify({ environments: { local: runtime } }))
  const hash = fingerprint({ ...project, id: 'demo', runtime })
  withDb(
    p.db,
    (db) => db.run("UPDATE tickets SET data=json_set(data,'$.policyHash',?) WHERE id=10", hash),
    'write',
  )
  const dir = join(p.base, 'projects/demo/docs/list/testing/query')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'cases.md'), block('A', testCase, step))
  insert(
    p,
    sample(3, {
      stage: 'done',
      projectId: 'demo',
      environment: 'local',
      candidate: 'v1',
      cases: { A: testCase },
      casePlan: { module: 'list', feature: 'query', candidate: 'v1', version: 1, steps: { A: step } },
    }),
  )
  return fixture
}

it('reuses registered cases for a linked runtime retest, checking each persisted revision before dispatch', () => {
  const { send, p } = report()
  const events: { op: string; rev: number }[] = []
  const apply = (cmd: Command) => {
    const ev = JSON.parse(cmd.arg!) as { op: string; rev: number }
    events.push(ev)
    withDb(
      p.db,
      (db) => db.run("UPDATE tickets SET data=json_set(data,'$.rev',?) WHERE id=10", ev.rev + 1),
      'write',
    )
    return { rev: ev.rev + 1, queued: ev.op === 'reserve' }
  }
  send.mockReturnValueOnce({
    item: { number: 10, title: '测试派工', chat: { id: lead }, status: 'in-progress', version: 4 },
  })
  expect(run(opt, retest, apply)).toMatchObject({ rev: 7, queued: true })
  expect(events).toMatchObject([
    { op: 'plan', rev: 1 },
    { op: 'sync', rev: 2, nativeVersion: 4 },
    { op: 'workspace', mode: 'runtime', rev: 3 },
    { op: 'build', fromItem: 3, select: { A: 'A' }, cases: { A: testCase }, rev: 4 },
    { op: 'candidate', candidate: 'v2', runtimeDigest: retest.runtimeDigest, validation: 'runtime', rev: 5 },
    { op: 'reserve', role: qa, job: 'recheck', dataMode: 'read', environmentMode: 'exclusive', rev: 6 },
  ])
  expect(send).toHaveBeenCalledOnce()
})
it('refuses retest without a matching source, digest or explicitly authorized data scope', () => {
  const { execute, send } = scenario({
    stage: 'queued',
    mode: 'report',
    strategy: { workType: 'verify' },
    relatedItem: 3,
  })
  expect(() => run(opt, { ...retest, fromItem: 4 }, execute)).toThrow(/关联专项/)
  expect(() => run(opt, { ...retest, runtimeDigest: 'short' }, execute)).toThrow(/摘要/)
  expect(() => run(opt, { ...retest, dataMode: 'write' }, execute)).toThrow(/只读/)
  expect(execute).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

function readyReport(status: string) {
  const ref = 'msg_original',
    candidate = 'v2'
  const fixture = scenario({
    stage: 'test',
    mode: 'report',
    strategy: { workType: 'verify' },
    candidate,
    testRef: ref,
    tester: qa,
    cases: { A: testCase },
    casePlan: { candidate, version: 1, file: 'cases.md', steps: { A: step } },
    caseReport: {
      candidate,
      ref,
      file: 'report.md',
      version: 1,
      results: { A: { status, via: 'api', actual: '查询成功', evidence: '可见订单' } },
    },
  })
  const request = {
    action: 'report',
    candidate,
    ref,
    result: status,
    reviewed: true,
    confirmed: true,
    note: '已核对原回执',
  }
  return { ...fixture, request }
}
it('closes a fully tested report with zero untested cases, resuming after a recorded review', () => {
  const { p, send, request, read, execute } = readyReport('PASS')
  vi.spyOn(coord, 'identity').mockReturnValue([{ id: lead, home: false }, new Set([lead])])
  send.mockImplementationOnce(() => {
    const item = { title: '测试派工', number: 10, chat: { id: lead }, status: 'done', version: 4 }
    withDb(
      p.db,
      (db) => db.run('INSERT INTO native VALUES(10,?,4)', JSON.stringify({ ...item, chat: lead })),
      'write',
    )
    return { item }
  })
  expect(run(opt, request, execute)).toMatchObject({ stage: 'done', result: 'PASS', reportFile: 'report.md' })
  expect(read().assessment).toMatchObject({
    result: 'PASS',
    observations: { A: { logic: 'A 查询成功 可见订单' } },
  })
  expect(run(opt, request, execute)).toMatchObject({ stage: 'done', result: 'PASS' })
  expect(send).toHaveBeenCalledOnce()
  expect(execute).toHaveBeenCalledTimes(2)
})
it('keeps untested report items open without posting a verdict or updating the native card', () => {
  const { execute, request, send } = readyReport('UNTESTED')
  expect(() => run(opt, request, execute)).toThrow(/存在未测项/)
  expect(execute).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it('blocks a mixed failed and untested report before any release or verdict', () => {
  const { p, execute, request, send } = readyReport('FAIL')
  withDb(
    p.db,
    (db) => {
      const t = db.tickets()[0]
      t.cases.B = { ...testCase, action: '查看详情' }
      t.casePlan.steps.B = step
      t.caseReport.results.B = { status: 'UNTESTED', via: 'api' }
      db.run('UPDATE tickets SET data=? WHERE id=10', JSON.stringify(t))
    },
    'write',
  )
  expect(() => run(opt, request, execute)).toThrow(/存在未测项/)
  expect(execute).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it.each(['orca_rejected', 'orca_unavailable', 'orca_unconfirmed'] as const)(
  'reports %s without guessing receipt delivery or retrying',
  (reason) => {
    const { p, send, read, execute } = scenario()
    send.mockImplementationOnce(() => {
      throw new CliError({ message: 'private-host-text' }, reason)
    })
    const result = run(opt, request, execute)
    const failed = reason !== 'orca_unconfirmed'
    expect(result).toMatchObject({
      rev: 2,
      delivery: { pending: expect.any(String) },
      health: [{ code: failed ? 'sendFailed' : 'dispatching' }],
    })
    const card = readCards(p, 'run', 10)
    if (failed)
      expect(card).toMatchObject({ recovery: [{ code: 'sendFailed', role, action: 'coordinator' }] })
    else expect(card).not.toHaveProperty('recovery')
    expect(JSON.stringify(read())).not.toContain('private-host-text')
    expect(read().jobs?.design.ref).toBe('')
    expect(() => run(opt, request, execute)).toThrow(/岗位在途/)
    expect(send).toHaveBeenCalledOnce()
  },
)
it('never assigns a late rejection to a replacement reservation for the same job', () => {
  const { p, send, read, execute } = scenario()
  send.mockImplementationOnce(() => {
    withDb(
      p.db,
      (db) => db.run("UPDATE tickets SET data=json_set(data,'$.jobs.design.dispatchEvent','replacement')"),
      'write',
    )
    throw new CliError({ code: 'rejected' })
  })
  run(opt, request, execute)
  expect(read().jobs?.design).not.toHaveProperty('sendFailed')
  expect(send).toHaveBeenCalledOnce()
})
