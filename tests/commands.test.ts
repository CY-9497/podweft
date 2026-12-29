import { it, expect, vi } from 'vitest'
import { sandbox, sample, insert } from './fixture'
import { execute, dispatch_context, close_tree, fresh } from '../scheduler/rd'
import { Connection, Path, sys } from '../scheduler/runtime'
import { withDb } from '../engine/store'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import * as coord from '../scheduler/coord'
import { randomUUID } from 'node:crypto'

it('preserves the applied revision, history, pending and handover views in an isolated CLI', () => {
  const p = sandbox(false)
  const exec = (action: string, arg: string | null = null) =>
    execute({ action, arg, orca: null, sandbox: Path(p.base) })
  const open = { op: 'new', event: 'created', item: 2, project: 'demo', criteria: ['test'], title: '预算图' }
  expect(exec('apply', JSON.stringify(open))).toMatchObject({ rev: 1 })
  expect(exec('apply', JSON.stringify(open))).toMatchObject({ duplicate: true })
  expect(() => exec('apply', JSON.stringify({ ...open, title: 'other' }))).toThrow(/事件号/)
  expect(exec('history', '2')).toMatchObject([{ event: open }])
  for (const command of ['show', 'handover'])
    expect(exec(command, '2')).toMatchObject({ title: '预算图', rev: 1 })
  expect(exec('pending')).toMatchObject({ pending: [{ item: 2 }], nativeOnly: [] })
  expect(exec('routes')).toMatchObject({ routes: [] })
  expect(exec('accounts')).toMatchObject({ pools: {}, waiting: [] })
  expect(exec('patrol')).toMatchObject({ lastWake: null })
  expect(() => exec('show', '7')).toThrow(/未登记/)
  expect(() => exec('apply', JSON.stringify({ ...open, op: 'test-results' }))).toThrow(/原岗位/)
  expect(() => exec('apply', JSON.stringify({ ...open, coordinatorChat: randomUUID() }))).toThrow(/模拟/)
})
it('publishes the installed board with embedded task text escaped and leaves user state alone', () => {
  const p = sandbox()
  insert(
    p,
    fresh({ item: 1, project: 'demo', criteria: ['a'], title: '<Help> & 预算' }, '2026-10-10T00:00:00Z'),
  )
  const entry = join(process.cwd(), 'skills', 'rd-orchestrator', 'scripts', 'rd.cjs')
  const result = execFileSync(process.execPath, [entry, 'board', '--sandbox', p.base], {
    encoding: 'utf8',
    env: { ...process.env, HOME: p.home, USERPROFILE: p.home },
  })
  const file = join(p.base, 'rd-board.html')
  expect(JSON.parse(result)).toMatchObject({ board: file, count: 1 })
  const html = readFileSync(file, 'utf8')
  expect(html).toContain('预算')
  expect(html).not.toContain('<Help>')
  expect(html).not.toContain('__SNAPSHOT__')
})
it('projected QA context contains only the requested scope and no private ledger fields', () => {
  const p = sandbox(),
    ref = 'msg_test'
  const qa = '测试工程师'
  const t = sample(6, {
    run: 'run1',
    stage: 'test',
    tester: qa,
    rounds: 0,
    criteria: ['upload'],
    mode: 'report',
    candidate: 'edit',
    build: { caseDesign: true, validation: 'runtime' },
    jobs: { qa: { ref, role: qa, instruction: '验收', chat: 'qa1', resources: [], accountCount: 2 } },
    strategy: { materials: { prototype: 'file', plan: 'internal' } },
    privateNotes: 'private',
  })
  insert(p, t)
  const db = new Connection(p.db)
  try {
    const result = dispatch_context(db, ref)
    expect(result).toMatchObject({
      role: qa,
      accountCount: 2,
      casePlan: { required: true },
      materials: { prototype: 'file' },
      observe: expect.any(String),
      resultCommand: expect.any(String),
    })
    expect(JSON.stringify(result)).not.toMatch(/internal|private/)
    expect(() => dispatch_context(db, 'msg_old')).toThrow(/未找到/)
    db.execute("UPDATE tickets SET data=json_set(data,'$.stage','paused')")
    expect(() => dispatch_context(db, ref)).toThrow(/暂停/)
    expect(() =>
      close_tree(db, fresh({ item: 1, title: 'demo', criteria: ['a'], project: 'a' }, t.updated)),
    ).toThrow(/结单/)
  } finally {
    db.finish(false)
  }
})
it('keeps an original native owner and rejects a different child before applying a live operation', () => {
  const p = sandbox(),
    lead = randomUUID()
  vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
  const ident = vi.spyOn(coord, 'identity').mockReturnValue([{ id: lead, home: false }, new Set([lead])])
  const call = vi
    .spyOn(coord, 'cli')
    .mockReturnValue({
      item: {
        number: 1,
        owner: { botId: 'lead' },
        chat: { id: lead },
        version: 1,
        updatedAt: Date.now(),
        title: 'sample',
        status: 'working',
      },
    })
  const open = {
    op: 'new',
    event: 'open',
    item: 1,
    criteria: ['a'],
    title: 'sample',
    project: 'demo',
    coordinatorChat: lead,
  }
  const run = (x: object) => execute({ orca: null, sandbox: null, action: 'apply', arg: JSON.stringify(x) })
  try {
    expect(run(open)).toMatchObject({ rev: 1 })
    ident.mockReturnValue([{ id: 'other', home: false }, new Set([lead])])
    expect(() => run({ ...open, item: 2, event: 'wrong' })).toThrow(/归属/)
    expect(withDb(p.db, (db) => db.tickets())).toHaveLength(1)
    expect(call.mock.calls.every(([, a, b, c]) => a === 'bot' && b === 'item' && c === 'show')).toBe(true)
  } finally {
    vi.restoreAllMocks()
  }
})
it('imports mirror metadata and keeps unknown operations away from committed rows', () => {
  const p = sandbox(),
    input = vi.spyOn(sys.stdin, 'read')
  const run = (action: string, arg: string | null = null) =>
    execute({ action, arg, sandbox: Path(p.base), orca: null })
  try {
    input.mockReturnValue(
      JSON.stringify({
        botId: 'lead',
        items: [
          {
            owner: { botId: 'lead' },
            number: 5,
            status: 'needs_you',
            updatedAt: 1000,
            version: 4,
            title: 'only',
          },
        ],
      }),
    )
    expect(run('import-native')).toEqual({ read: 1 })
    expect(run('pending')).toMatchObject({ nativeOnly: [5] })
    input.mockReturnValue('{}')
    expect(() => run('account-clear')).toThrow(/离线/)
    expect(() => run('checkpoint', 'msg')).toThrow(/在途/)
    expect(() => run('observe', 'msg')).toThrow(/runtime/)
    expect(() => run('commit', 'msg')).toThrow(/开发岗/)
  } finally {
    input.mockRestore()
  }
})
