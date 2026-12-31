import { it, expect, vi, afterEach } from 'vitest'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { insert, sample, sandbox, stamp } from './fixture'
import { fresh, apply, dispatch_context, mutate } from '../scheduler/rd'
import { transaction, Path } from '../scheduler/runtime'
import { withDb } from '../engine/store'
import { transfer } from '../scheduler/transfer'
import { failure } from '../scheduler/failures'
import { checkDispatch } from '../scheduler/actions-dispatch'
import { define, gaps, record } from '../scheduler/handoff'
import { chatChoice, contextAdvice, inferScope, contextLoad, thresholds } from '../scheduler/session-policy'
import { status } from '../scheduler/actions-status'
import { overview } from '../scheduler/overview'
import { main } from '../scheduler/cli'
import * as coord from '../scheduler/coord'
import { build, review } from '../scheduler/actions-validation'
import { load, readLedger } from '../scheduler/actions-ledger'
import type { TransitionTask } from '../scheduler/transition-types'

const script = join(process.cwd(), 'skills', 'rd-orchestrator', 'scripts', 'rd.cjs')
const cli = (base: string, ...args: string[]) =>
  spawnSync(process.execPath, [script, ...args, '--sandbox', base], {
    encoding: 'utf8',
    input: '',
    windowsHide: true,
  })
const qa = '测试工程师',
  dev = '前端工程师'
const note = '验证菜单'
const lead = randomUUID(),
  chat = randomUUID()
const subject = { item: 1, project: 'demo', title: '阶段复验', criteria: ['page'] }
const task = (extra: Partial<TransitionTask> = {}): TransitionTask & { updated: string } => ({
  ...fresh(subject, stamp),
  run: 'run_x',
  coordinatorChat: lead,
  mode: 'report',
  stage: 'plan',
  ...extra,
})
const page = { ac: 'page', expect: '显示内容', action: '打开菜单' }
const row = (via: string) => ({ via, status: 'PASS' as const, actual: '已显示', evidence: '现场截图' })
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('keeps the existing Home during a high-context turn without performing recovery or sending', () => {
  const p = sandbox()
  vi.stubEnv('ORCA_USER_DATA_PATH', p.cache)
  writeFileSync(
    join(p.base, 'projects.json'),
    JSON.stringify({ policy: { contextThresholds: [60, 72, 80] } }),
  )
  insert(
    p,
    sample(1, { stage: 'paused', coordinatorChat: lead, parentChat: chat }),
    sample(2, { stage: 'done', qaCleanup: { 1: 'pending' } }),
  )
  withDb(
    join(p.cache, 'agent-session-domain.db'),
    (db) => {
      db.db.exec('CREATE TABLE journal_items(session_id,kind,payload_json,ordinal)')
      db.run(
        "INSERT INTO journal_items VALUES(?,'turn',?,1)",
        chat,
        JSON.stringify({ body: { contextUsage: { used: { usedTokens: 86, windowTokens: 100 } } } }),
      )
      db.run("INSERT INTO journal_items VALUES(?,'turn','{}',2)", chat)
    },
    'create',
  )
  const spy = vi.spyOn(coord, 'cli').mockImplementation(() => {
    throw Error('unexpected command')
  })
  expect(contextLoad(chat)).toBe(0.86)
  const state = overview(Path(p.base), { id: chat, home: true })
  expect(state).toMatchObject({
    context: { level: 'critical', rotate: false, percent: 86 },
    open: [{ item: 1, stage: 'paused' }],
    recent: [{ item: 2, pendingCleanupVersions: [1] }],
  })
  expect(spy).not.toHaveBeenCalled()
  writeFileSync(
    join(p.base, 'projects.json'),
    JSON.stringify({ policy: { contextThresholds: [85, 55, 90] } }),
  )
  const db = transaction(Path(p.base))
  try {
    expect(thresholds(db)).toEqual([70, 85, 92])
  } finally {
    db.finish(false)
  }
})

it('keeps Home and coordinator in place even at critical pressure, only rotates idle specialists', () => {
  expect(contextAdvice('home', 0.95)).toMatchObject({ level: 'critical', rotate: false })
  expect(contextAdvice('coordinator', 0.91)).toMatchObject({ level: 'high', rotate: false })
  expect(contextAdvice('coordinator', undefined)).toBeUndefined()
  expect(contextAdvice('home', 0.76, [75, 80, 95])).toMatchObject({ level: 'watch' })
  const baseline = 'a'.repeat(40)
  const scope = inferScope({ note: '源码 https://github.com/acme/demo 精确提交 ' + baseline })
  expect(scope).toBe('acme/demo@' + baseline)
  expect(inferScope({ note: 'https://github.com/acme/demo/issues/2 ' + baseline })).toBe(scope)
  expect(inferScope({ note: 'acme/demo@' + baseline })).toBe(scope)
  expect(
    inferScope({ note: 'https://github.com/acme/demo https://github.com/acme/other ' + baseline }),
  ).toBeUndefined()
  expect(
    inferScope({ note: 'https://github.com/acme/demo ' + baseline + ' ' + 'b'.repeat(40) }),
  ).toBeUndefined()
  const t = task({
    chats: { [dev]: chat, [qa]: randomUUID() },
    sessionScope: scope,
    version: 3,
    chatScopes: { [dev]: { key: scope!, version: 2 }, [qa]: { key: scope!, version: 2 } },
  })
  expect(chatChoice(t, dev, 0.24).chat).toBe(chat)
  expect(chatChoice(t, dev, 0.9).chat).toBe('new')
  expect(chatChoice({ ...t, blind: true }, qa, 0.14).chat).toBe('new')
  expect(chatChoice({ ...t, stage: 'fix' }, dev, 0.99).chat).toBe(chat)
})

it('accepts UTF-8 BOM JSON files in a path with spaces and rejects unreadable data before any write', () => {
  const p = sandbox(),
    file = join(p.home, '中文 交接.json')
  writeFileSync(file, '\ufeff' + JSON.stringify({ ...subject, op: 'new', event: 'created' }))
  const ok = cli(p.base, 'apply', '--file', file)
  expect(ok.stdout).toContain('阶段复验')
  expect(ok.status).toBe(0)
  writeFileSync(file, Buffer.from([0xff, 0xfe, 123, 0]))
  const failure = cli(p.base, 'apply', '--file', file)
  expect(failure.status).toBe(2)
  expect(failure.stdout).toContain('UTF-8')
  expect(cli(p.base, 'apply', '{}', '--file', file).status).toBe(2)
  expect(cli(p.base, 'show', '1', '--file', file).status).toBe(2)
  expect(withDb(p.db, (db) => db.tickets())).toHaveLength(1)
})
it('flags lossy transfers with actionable feedback and accepts punctuation in code', () => {
  expect(() => transfer({ limits: '??????? 部分文字丢失' })).toThrow(/limits.*--file/)
  expect(() => transfer({ entry: '选项�' })).toThrow(/entry/)
  expect(transfer({ command: 'a ?? b' })).toEqual({ command: 'a ?? b' })
})
it('keeps UI and data evidence independent and prevents a source-only pass', () => {
  const t = task({ stage: 'test', tester: qa, candidate: 'v1', testRef: 'msg_one' })
  define(t, { cases: { C1: { ...page, required: ['ui', 'data'] } } })
  expect(Object.keys(t.cases!)).toEqual(['C1.ui', 'C1.data'])
  const job = { role: qa, ref: 'msg_one', resources: [] }
  record(t, job, { completed: true, results: { 'C1.ui': row('ui') } })
  expect(gaps(t)).toEqual({ 'C1.data': '缺结果' })
  record(t, job, { completed: true, results: { 'C1.ui': row('source'), 'C1.data': row('data') } })
  expect(gaps(t)).toHaveProperty(['C1.ui'])
  record(t, job, { completed: true, results: { 'C1.ui': row('ui'), 'C1.data': row('data') } })
  expect(gaps(t)).toEqual({})
  expect(() => define(t, { cases: { C2: { ...page, via: 'ui+ui' } } })).toThrow()
  expect(() =>
    define(t, { cases: { C2: { ...page, via: 'api+ui' }, 'C2.ui': { ...page, via: 'source' } } }),
  ).toThrow()
  expect(() => define(t, { cases: { C2: { ...page, required: null } } })).toThrow()
  const project = { ...fresh(subject, stamp), projectId: 'app', stage: 'plan' as const }
  const p = sandbox()
  insert(p, project)
  expect(() =>
    build(Path(p.base), load(Path(p.base), 1), { cases: { C2: { ...page, via: 'source+ui' } } }),
  ).toThrow('独立黑盒')
  expect(() =>
    record({ ...t, projectId: 'app' }, job, { completed: true, results: { 'C1.ui': row('source+ui') } }),
  ).toThrow('via')
})
it('retains the original mixed-channel evidence on an isolated report and validates its author', () => {
  const p = sandbox(),
    t = task({
      stage: 'test',
      candidate: 'v1',
      tester: qa,
      cases: { one: { ...page, via: 'source' } },
      jobs: { verify: { chat, role: qa, ref: 'msg_verify', resources: [] } },
      chats: { [qa]: chat },
    })
  insert(p, t)
  const receipt = { results: { one: row('source+ui') }, temporary: 'pending' as const }
  const send = (actor: string, body: object) => {
    const db = transaction(Path(p.base))
    let ok = false
    try {
      const result = mutate(
        db,
        {
          item: t.item,
          rev: t.rev,
          version: t.version,
          op: 'test-results',
          event: randomUUID(),
          job: 'verify',
          ref: 'msg_verify',
          receipt: body,
        },
        actor,
      )
      ok = true
      return result
    } finally {
      db.finish(ok)
    }
  }
  expect(() => send(randomUUID(), receipt)).toThrow()
  expect(() => send(chat, { results: { one: row('mock+ui') } })).toThrow()
  expect(() => send(chat, { results: { one: row('source+unknown') } })).toThrow(/one.*via/)
  expect(() => send(chat, { results: { one: row('ui') } })).toThrow(/via/)
  expect(() => send(chat, { results: { one: row('source') }, temporary: 'arbitrary' })).toThrow()
  send(chat, receipt)
  const current = withDb(p.db, (db) => db.tickets()[0])
  expect(current.jobs?.verify.receipt).toEqual(receipt)
  expect(current.jobs?.verify.notice).toMatchObject({ state: 'pending', to: lead })
  expect(status(current)).toMatchObject({ decision: { action: 'review' } })
  expect(() => send(chat, { results: { one: row('source') } })).toThrow()
  const next = current as unknown as TransitionTask
  expect(() =>
    review(load(Path(p.base), 1), {
      job: 'verify',
      ref: 'msg_verify',
      completed: false,
      confirmed: true,
      note,
    }),
  ).toThrow(/接收/)
  expect(() =>
    apply(
      next,
      { op: 'release', job: 'verify', ref: 'msg_verify', completed: false, confirmed: true, note },
      [next],
      null,
    ),
  ).toThrow(/不可丢弃/)
  apply(
    next,
    { op: 'release', job: 'verify', ref: 'msg_verify', completed: true, confirmed: true, note, ...receipt },
    [next],
    null,
  )
  expect(next.qaCleanup?.[next.version]).toBe('pending')
  expect(next).not.toHaveProperty('temporary')
  expect(gaps(next)).toEqual({})
  expect(next.caseReport?.results.one.via).toBe('source+ui')
})
it.each(['confirmed', 'timeout', 'empty', 'blank'])(
  'persists an isolated UTF-8 QA receipt once when notification is %s',
  (outcome) => {
    const p = sandbox(),
      file = join(p.home, '验收 结果.json')
    const t = task({
      stage: 'test',
      tester: qa,
      candidate: 'v1',
      cases: { page: { ...page, via: 'ui' } },
      chats: { [qa]: chat },
      jobs: { qa: { chat, role: qa, ref: 'msg_page', resources: [] } },
    })
    insert(p, t)
    const body = { results: { page: row('ui') }, temporary: 'removed' }
    writeFileSync(file, '\ufeff' + JSON.stringify(body))
    vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
    vi.spyOn(coord, 'manager_item').mockReturnValue({
      number: 1,
      version: 1,
      title: t.title,
      chat: { id: lead },
      owner: { botId: 'bot' },
      status: 'in-progress',
      updatedAt: Date.now(),
    })
    const notify = vi.fn()
    vi.spyOn(coord, 'cli').mockImplementation((_exe, ...args) => {
      if (args[0] === 'bot') return { bot: qa, chats: [{ id: chat, self: true }] }
      expect(withDb(p.db, (db) => db.tickets()[0].jobs?.qa.receipt)).toEqual(body)
      notify(args.slice(0, 4))
      if (outcome === 'timeout') throw Error('timeout after commit')
      if (outcome === 'empty') return {}
      if (outcome === 'blank') return { messageId: ' ' }
      return { messageId: 'msg_ack' }
    })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    for (let i = 0; i < 2; i++) {
      main('rd', ['test-results', 'msg_page', '--file', file])
      expect(JSON.parse(log.mock.calls.at(-1)?.[0])).toMatchObject({
        registered: true,
        continuation: { state: outcome === 'confirmed' ? 'notified' : 'unknown' },
      })
    }
    expect(notify).toHaveBeenCalledExactlyOnceWith(['orchestration', 'reply', '--id', 'msg_page'])
    expect(withDb(p.db, (db) => db.one('SELECT count(*) AS n FROM events')?.n)).toBe(1)
  },
)
it('withholds prior answers from blind QA and restricts cache reuse to identical scope', () => {
  const p = sandbox(),
    scope = 'org/app@' + 'b'.repeat(40)
  const t = task({
    stage: 'test',
    version: 2,
    blind: true,
    testMode: 'technical',
    tester: qa,
    candidate: 'v2',
    sessionScope: scope,
    setupHint: { cache: 'PRIOR_CACHE', version: 1, key: scope },
    cases: { page: { ...page, via: 'ui' } },
    chats: { [qa]: chat },
    jobs: { qa: { chat, role: qa, ref: 'msg_page', resources: [] } },
    transfer: {
      [dev]: {
        version: 2,
        scope: ['page'],
        ref: 'msg_dev',
        details: {
          candidate: 'v2',
          root: 'demo',
          changed: 'HIDDEN_FILE',
          evidence: 'HIDDEN_EVIDENCE',
          command: 'HIDDEN_COMMAND',
        },
      },
    },
  })
  insert(p, { ...t, usage: { [dev]: { ac: ['page'], text: 'HIDDEN_USAGE' } } })
  const db = transaction(Path(p.base))
  try {
    const ctx = dispatch_context(db, 'msg_page')
    expect(ctx).toMatchObject({
      blind: true,
      testMode: 'technical',
      handoff: { [dev]: { root: 'demo', candidate: 'v2' } },
      resultCommand: expect.stringContaining('--file'),
    })
    expect(JSON.stringify(ctx)).not.toMatch(/HIDDEN|PRIOR_CACHE/)
    db.run("UPDATE tickets SET data=json_set(data,'$.blind',0)")
    const open = dispatch_context(db, 'msg_page')
    expect(open).toHaveProperty('cacheHint.cache', 'PRIOR_CACHE')
    expect(open.goal).toMatch(/同版.*产物/)
    expect(open.goal).toContain('全量回归')
    expect(open.resultCommand).toContain('ui+api')
    expect(open.resultCommand).toContain(
      'node --disable-warning=ExperimentalWarning ' +
        (process.platform === 'darwin' ? '"$rd"' : '$rd') +
        ' test-results',
    )
    expect(ctx.goal).not.toContain('产物')
    expect(JSON.stringify(open)).not.toContain('HIDDEN_EVIDENCE')
    db.run("UPDATE tickets SET data=json_set(data,'$.sessionScope','changed')")
    expect(dispatch_context(db, 'msg_page')).not.toHaveProperty('cacheHint')
  } finally {
    db.finish(false)
  }
})
it('tells non-project developers and QA precisely what to register', () => {
  const p = sandbox()
  insert(p, task({ stage: 'build', jobs: { dev: { chat, role: dev, ref: 'msg_dev', resources: [] } } }))
  const db = transaction(Path(p.base))
  try {
    expect(dispatch_context(db, 'msg_dev')).toMatchObject({
      isolated: true,
      transferCommand: expect.stringMatching(
        /--disable-warning=ExperimentalWarning.*--file.*一次.*500.*查询串/,
      ),
      local: expect.stringContaining('不执行'),
    })
  } finally {
    db.finish(false)
  }
})
it('keeps a compact read-only overview and a numeric summary separate from receipts and credentials', () => {
  const p = sandbox()
  insert(
    p,
    sample(1, {
      coordinatorChat: lead,
      run: 'run_x',
      stage: 'test',
      jobs: {
        qa: {
          role: qa,
          ref: 'msg_qa',
          chat,
          account: 'PRIVATE_ACCOUNT',
          notice: { state: 'unknown' },
          instruction: 'PRIVATE_NOTE',
        },
      },
    }),
    sample(2, { stage: 'done' }),
    sample(3, { stage: 'decision', approval: { step: 'design' } }),
  )
  const before = readFileSync(p.db)
  const view = cli(p.base, 'overview')
  expect(overview(Path(p.base), { id: lead, home: false })).toMatchObject({
    openCount: 1,
    open: [{ item: 1 }],
    recent: [],
  })
  expect(overview(Path(p.base), { id: randomUUID(), home: true })).toMatchObject({ openCount: 2 })
  expect(view.status).toBe(0)
  expect(view.stdout).not.toMatch(/PRIVATE_|msg_qa/)
  expect(JSON.parse(view.stdout)).toMatchObject({
    open: expect.arrayContaining([
      expect.objectContaining({ item: 1, alerts: expect.arrayContaining(['投递待核实']) }),
      expect.objectContaining({ item: 3 }),
    ]),
    recent: [{ item: 2 }],
  })
  expect(readFileSync(p.db)).toEqual(before)
  const report = cli(p.base, 'summary', '1')
  expect(report.status).toBe(0)
  expect(report.stdout).not.toMatch(/PRIVATE_|msg_qa/)
  expect(JSON.parse(report.stdout)).toMatchObject({ item: 1, totals: { tokens: null } })
  expect(cli(p.base, 'summary', '1', '--phase', 'nonexistent').status).toBe(2)
})

it('reports all invalid transfer fields together without returning their submitted values', () => {
  const values = {
    setup: ' '.repeat(2),
    changed: 'x'.repeat(501),
    entry: '/service?filter=PRIVATE_VALUE',
    limits: 'token=PRIVATE_VALUE',
  }
  const error = vi.fn(() => transfer(values))
  expect(error).toThrow(/setup.*changed.*500.*entry.*查询串.*limits/)
  for (const lang of ['en', 'zh'] as const) {
    const detail = failure(error.mock.results[0].value, lang)
    expect(detail).toMatchObject({
      code: 'invalid_text',
      issues: [
        { field: 'setup', code: 'empty' },
        { field: 'changed', code: 'too_long' },
        { field: 'entry', code: 'redact' },
        { field: 'limits', code: 'redact' },
      ],
    })
    expect(detail.error).toMatch(lang === 'en' ? /entry.*query/i : /entry.*查询串/)
    expect(JSON.stringify(detail)).not.toContain('PRIVATE_VALUE')
  }
  expect(transfer({ changed: '🔧'.repeat(500), entry: '/service' }).entry).toBe('/service')
})
it('points to a rejected dispatch note before reserving work and never echoes the query', () => {
  const p = sandbox()
  insert(p, task({ stage: 'build' }))
  const send = vi.fn(() =>
    checkDispatch(Path(p.base), load(Path(p.base), 1), { role: dev, note: 'see /api?name=PRIVATE_VALUE' }),
  )
  expect(send).toThrow(/note.*查询串/)
  expect(failure(send.mock.results[0].value, 'en')).toMatchObject({
    code: 'invalid_text',
    field: 'note',
    error: expect.stringMatching(/note.*query/i),
  })
  expect(JSON.stringify(failure(send.mock.results[0].value))).not.toContain('PRIVATE_VALUE')
  expect(load(Path(p.base), 1).jobs).toEqual({})
})
it('supplies a scoped planning note for high-level build without inferring any acceptance evidence', () => {
  const p = sandbox()
  insert(p, task({ currentPhase: 'Round-2' }))
  const t = load(Path(p.base), 1)
  const fields: import('../scheduler/actions-types').Fields = { cases: { check: { ...page, via: 'ui+api' } } }
  build(Path(p.base), t, fields)
  expect(fields).toMatchObject({
    note: expect.stringContaining('Round-2'),
    cases: { 'check.ui': { via: 'ui' }, 'check.api': { via: 'api' } },
  })
  const custom = { note: 'explicit' }
  build(Path(p.base), t, custom)
  expect(custom.note).toBe('explicit')
  const fallback = {}
  build(Path(p.base), { ...t, currentPhase: 'token=PRIVATE_VALUE' }, fallback)
  expect(fallback).toMatchObject({ note: expect.any(String) })
  expect(JSON.stringify(fallback)).not.toContain('PRIVATE_VALUE')
  expect(status(t).buildHint).toContain('required')
  expect(status(t).buildHint).toContain('ui')
})

it.skipIf(process.platform !== 'win32')(
  'runs the suggested Node command in Windows PowerShell without masking a real CLI error',
  () => {
    const p = sandbox()
    insert(p, task({ stage: 'build', jobs: { dev: { chat, role: dev, ref: 'msg_dev', resources: [] } } }))
    const hint = readLedger(Path(p.base), (db) => String(dispatch_context(db, 'msg_dev').transferCommand))
    const prefix = hint.split(' $rd handoff')[0]
    expect(prefix).toBe('node --disable-warning=ExperimentalWarning')
    const run = (arg: string) =>
      spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ' +
            prefix +
            ' $env:RD_SCRIPT ' +
            arg +
            ' --sandbox $env:RD_SANDBOX 2>&1',
        ],
        {
          encoding: 'utf8',
          windowsHide: true,
          env: { ...process.env, RD_SCRIPT: script, RD_SANDBOX: p.base },
        },
      )
    const ok = run('show 1')
    expect(ok.status, ok.stdout + ok.stderr).toBe(0)
    expect(JSON.parse(ok.stdout.replace(/^\uFEFF/, ''))).toMatchObject({ item: 1 })
    const error = run('show 999')
    expect(error.status).not.toBe(0)
    expect(JSON.parse(error.stdout.replace(/^\uFEFF/, ''))).toHaveProperty('code')
  },
  15000,
)
