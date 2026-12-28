import { it, expect } from 'vitest'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { sample, stamp, sandbox, insert } from './fixture'
import { type Row, type EventRow, initialize, withDb } from '../engine/store'
import { label, title, text } from '../engine/labels'
import { readCards, openChat, progression, activeSpan } from '../engine/ledger'
import { trace, project } from '../engine/trace'
import { Model } from '../src/model'
import { dateRange } from '../src/ui/board'

it('initializes only a missing ledger, without replacing user config', () => {
  const p = sandbox(false)
  expect(readCards(p, 'list')).toEqual({ cards: [], missing: true })
  expect(initialize(p).created).toBe(true)
  insert(p, sample())
  expect(initialize(p).created).toBe(false)
  expect(readCards(p, 'run', 1)).toMatchObject({ item: 1 })
})
it('uses item owner and mirror version for cancellation, manual completion, and reopening', () => {
  const p = sandbox()
  insert(p, sample(), sample(2), sample(3), sample(4, { stage: 'done' }))
  withDb(
    p.db,
    (db) => {
      db.run("INSERT INTO config VALUES ('bot','lead')")
      for (let i = 1; i <= 4; i++)
        db.run('INSERT INTO native VALUES(?,?,5)', i, JSON.stringify({ status: 'in-progress' }))
    },
    'write',
  )
  const file = join(p.cache, 'bot-items.sqlite')
  withDb(
    file,
    (db) =>
      db.db.exec(
        "CREATE TABLE items(owner_bot_id,number,status,version,updated_at,closed_at);INSERT INTO items VALUES ('lead',1,'cancelled',6,1798416000000,1798416000000),('other',2,'done',6,1798416000000,NULL),('lead',3,'done',4,1798416000000,NULL),('lead',4,'working',6,1798416000000,NULL)",
      ),
    'create',
  )
  const stages = () =>
    Object.fromEntries((readCards(p, 'list') as Row).cards.map((c: Row) => [c.item, c.stage]))
  expect(stages()).toEqual({ 1: 'canceled', 2: 'build', 3: 'build', 4: 'native' })
  for (const op of ['detail', 'run'] as const)
    expect(readCards(p, op, 1)).toMatchObject({ closed: true, stage: 'canceled' })
  withDb(
    file,
    (db) => db.run("UPDATE items SET status='done',version=7,closed_at=1798440230581 WHERE number=1"),
    'write',
  )
  for (const op of ['detail', 'run'] as const)
    expect(readCards(p, op, 1)).toMatchObject({
      closed: true,
      phase: '已完成',
      updated: '2026-12-28T06:43:50.581000+00:00',
      verdict: null,
    })
  withDb(file, (db) => db.run("UPDATE items SET status='working',version=8 WHERE number=1"), 'write')
  expect(stages()[1]).toBe('build')
})
it('reads only requested item on replay and skips provider metrics', () => {
  const p = sandbox()
  insert(p, sample())
  withDb(
    p.db,
    (db) => db.db.exec("INSERT INTO events VALUES('bad',2,'','bad'); INSERT INTO native VALUES(2,'bad',1)"),
    'write',
  )
  expect(readCards(p, 'run', 1)).toMatchObject({ item: 1, tokens: null })
  expect(readCards(p, 'run', 3)).toBe(null)
})
it('opens only live assigned child chats after host lookup', async () => {
  const p = sandbox(),
    chat = randomUUID(),
    old = randomUUID()
  insert(p, sample(1, { coordinatorChat: chat, coordinatorHistory: [old] }))
  const calls: string[] = []
  let home = true
  const cli = async (...args: string[]) => {
    calls.push(args[2])
    return { bot: '研发总负责人', chats: [{ id: chat, home }], opened: true }
  }
  expect(await openChat(p, 1, old, cli)).toBe(false)
  expect(await openChat(p, 1, randomUUID(), cli)).toBe(false)
  expect(await openChat(p, 1, chat, cli)).toBe(false)
  home = false
  expect(await openChat(p, 1, chat, cli)).toBe(true)
  expect(calls).toEqual(['--bot', '--bot', 'open'])
})
it('redacts private labels without clipping business titles', () => {
  const t = '跟进（续 #21）' + '专项验收'.repeat(50)
  expect(title(t)).toBe(t)
  expect(label('名称（续 #13）')).toBe('名称')
  expect(text('token: sensitive')).not.toContain('sensitive')
  expect(title('文字 https://example.org/?a=test ' + randomUUID())).toBe('文字 链接')
})
function seq(rows: Row[]): EventRow[] {
  return rows.map((x, i) => [new Date(Date.parse(stamp) + i * 1000).toISOString(), { job: 'same', ...x }])
}
const view = (extra: Row = {}) => {
  const t = sample(1, {
    stage: 'test',
    candidate: 'v2',
    testRef: 't2',
    criteria: ['a', 'b'],
    smallBatch: true,
    touches: { a: ['orders'], b: ['orders'] },
    assessment: {
      version: 1,
      candidate: 'v2',
      testRef: 't2',
      result: 'PASS',
      observations: { a: { flow: 'ok' } },
      jointEvidence: { orders: 'ok' },
    },
    ...extra,
  })
  return project(t, trace(t, seq([{ op: 'verdict', result: 'PASS' }]), stamp), new Map(), stamp)
}
it('uses current proof and preserves joint evidence', () => {
  expect(view()).toMatchObject({ verdict: 'PASS', joint: { orders: 'ok' }, tokens: null })
  expect(view().cases[0].observed).toEqual({ flow: 'ok' })
})
it.each([
  { candidate: 'other' },
  { version: 2 },
  { testRef: 'stale' },
  { stage: 'plan' },
  { stage: 'canceled' },
  { externalClosure: true },
])('rejects stale evidence %j', (change) => {
  expect(view(change)).toMatchObject({ verdict: null, evidence: '', joint: { orders: '' } })
  expect(view(change).cases[0].observed).toEqual({})
})
it('identifies stopped and active jobs', () => {
  expect(view({ checkStop: { job: { role: 'Worker' } } }).attention).toBe(true)
  expect(
    view({ jobs: { job: { role: 'Worker', ref: 'r', attention: { stopReason: 'timeout' } } } }),
  ).toMatchObject({ attention: true, execution: '待核实', issues: ['Worker · timeout'] })
})
it('binds only real attachments, handles re-dispatch and excludes refs', () => {
  const chat = randomUUID(),
    records: Row[] = []
  for (let i = 0; i < 13; i++) {
    const ref = 'send' + i
    records.push(
      { op: 'reserve', role: '测试工程师' },
      { op: 'reserve', role: '测试工程师' },
      { op: 'attach', ref, chat },
      { op: 'checkpoint' },
      { op: 'checkpoint' },
      { op: 'release', ref: 'wrong', completed: true },
      { op: 'release', ref, confirmed: true, completed: i !== 12 },
    )
  }
  const h = trace(sample(), seq(records), stamp)
  expect(h.runs).toHaveLength(13)
  expect(h.unfinished).toBe(1)
  expect(h.timeline.filter((e) => e.op === 'checkpoint')).toHaveLength(13)
  expect(h.runs[0].delay).toBe(2)
  expect(JSON.stringify(h.flow)).not.toContain('"ref"')
  expect(trace(sample(), seq([{ op: 'reserve' }]), stamp).flow).toEqual([])
})
it('links repairs and retests back to the failed verdict', () => {
  const round = (role: string, ref: string) => [
    { op: 'reserve', role },
    { op: 'attach', ref },
    { op: 'release', ref, completed: true, confirmed: true },
  ]
  const rows = [
    { op: 'candidate' },
    ...round('测试工程师', '1'),
    { op: 'verdict', result: 'FAIL', owner: '前端工程师' },
    ...round('前端工程师', '2'),
    { op: 'candidate' },
    ...round('测试工程师', '3'),
    { op: 'verdict', result: 'PASS' },
  ]
  const h = trace(sample(), seq(rows), stamp)
  expect(h.flow.filter((x) => x.kind === 'verdict').map((x) => x.send)).toEqual([0, 5])
  expect(h.flow.filter((x) => x.cause != null).map((x) => [x.task, x.cause])).toEqual([
    ['修复', 2],
    ['复验', 2],
  ])
})
it('traverses links only in the same project and keeps version reasons', () => {
  const ts = [
    sample(1),
    sample(2, { projectId: 'p' }),
    sample(3, { projectId: 'p', title: '续 #2 关联 #1', version: 2 }),
    sample(4, { relatedItem: 3, projectId: 'p' }),
  ]
  const info = progression(
    new Map(ts.map((t) => [t.item, t])),
    new Map([
      [
        3,
        seq([
          { op: 'verdict', result: 'PASS' },
          { op: 'reopen', version: 1, note: '追加' },
        ]),
      ],
    ]),
    [],
    3,
  )
  expect(info.links.map((v) => v.item)).toEqual([2, 3, 4])
  expect(info.versions[0]).toMatchObject({ reason: '追加', result: null })
})
it('keeps weeks Monday-aligned across a year boundary', () => {
  const v = dateRange(new Date(2026, 11, 31), 0, 14)
  expect(v.days).toHaveLength(14)
  expect(v.days[0].getDay()).toBe(1)
  expect(v.days[13].getFullYear()).toBe(2027)
})

it('shows a native hold on a running item and restores the delivery phase after resume', () => {
  const p = sandbox()
  insert(p, sample(1, { next: '提交候选' }))
  withDb(
    p.db,
    (db) => {
      db.run("INSERT INTO config VALUES ('bot','lead')")
      db.run('INSERT INTO native VALUES(1,?,5)', JSON.stringify({ status: 'in-progress' }))
    },
    'write',
  )
  const file = join(p.cache, 'bot-items.sqlite')
  withDb(
    file,
    (db) =>
      db.db.exec(
        "CREATE TABLE items(owner_bot_id,number,status,version,updated_at);INSERT INTO items VALUES('lead',1,'needs_you',6,1798416000000)",
      ),
    'create',
  )
  expect((readCards(p, 'list') as Row).cards[0]).toMatchObject({
    stage: 'decision',
    attention: true,
    closed: false,
  })
  expect(readCards(p, 'run', 1)).toMatchObject({ native: 'needs-you', stage: 'decision', next: '' })
  withDb(file, (db) => db.run("UPDATE items SET status='paused',version=7"), 'write')
  expect(readCards(p, 'detail', 1)).toMatchObject({ stage: 'paused', closed: false })
  withDb(file, (db) => db.run("UPDATE items SET status='in_progress',version=8"), 'write')
  expect(readCards(p, 'run', 1)).toMatchObject({ native: 'in-progress', stage: 'build', next: '提交候选' })
})

it('measures active turns without idle time, overlapping assignments, or time outside the ticket', () => {
  const p = sandbox(),
    lead = randomUUID(),
    qa = randomUUID()
  const start = Date.parse(stamp),
    at = (sec: number) => start + sec * 1000
  insert(
    p,
    sample(1, {
      coordinatorChat: lead,
      chats: { 测试工程师: qa },
      stage: 'done',
      updated: new Date(at(600)).toISOString(),
    }),
  )
  withDb(
    join(p.cache, 'agent-session-domain.db'),
    (db) => {
      db.db.exec('CREATE TABLE journal_items(session_id,codex_thread_id,kind,payload_json)')
      const add = (id: string, a: number, b: number) =>
        db.run(
          "INSERT INTO journal_items VALUES(?,NULL,'turn',?)",
          id,
          JSON.stringify({ body: { state: 'completed', startedAt: at(a), completedAt: at(b) } }),
        )
      add(lead, -20, 20)
      add(lead, 580, 620)
      add(qa, 10, 50)
      add(qa, 20, 45)
    },
    'create',
  )
  expect(readCards(p, 'detail', 1)).toMatchObject({ timing: { seconds: 70, partial: false }, elapsed: 600 })
  expect(readCards(p, 'run', 1)).not.toHaveProperty('timing')
  insert(p, sample(2, { coordinatorChat: lead }))
  expect(readCards(p, 'detail', 1)).toMatchObject({ timing: { seconds: 40, partial: true } })
})
it('includes an ongoing turn only while active and never substitutes the ticket age', () => {
  const start = Date.parse(stamp),
    end = new Date(start + 30000).toISOString()
  const data = new Map([['a', { execution: { windows: [[start + 5000, null]] } }]])
  expect(activeSpan(['a'], data, stamp, end, true)).toEqual({ seconds: 25, partial: false })
  expect(activeSpan(['a'], data, stamp, end, false).seconds).toBeNull()
  expect(activeSpan(['missing'], data, stamp, end, true).seconds).toBeNull()
})
it('keeps overlapping jobs together, segments a long gap and respects live versus replay time', () => {
  const ts = (m: number) => new Date(Date.parse(stamp) + m * 60000).toISOString()
  const rows = Model.timeline({
    flow: [
      { kind: 'send', ts: ts(0), role: '开发' },
      { kind: 'send', ts: ts(65), role: '测试' },
      { kind: 'reply', ts: ts(70), send: 0 },
      { kind: 'reply', ts: ts(80), send: 1 },
      { kind: 'send', ts: ts(8640), role: '开发' },
    ],
  })
  const groups = Model.intervalGroups(rows, true, Date.parse(ts(8650)))
  expect(groups).toHaveLength(2)
  expect(groups[0].runs.map((r) => r.width)).toEqual([87.5, 18.75])
  expect(groups[1].runs[0].width).toBe(100)
  expect(Model.intervalGroups(rows, true)[1].runs[0].width).toBe(0)
  expect(Model.intervalGroups(rows, false)).toHaveLength(1)
})
