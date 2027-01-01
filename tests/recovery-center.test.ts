import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { readCards } from '../engine/ledger'
import { withDb, type Paths, type Ticket } from '../engine/store'
import { prepareNotice } from '../scheduler/notices'
import { deactivate, start } from '../worker.js'
import type { RunCard, RunStatus } from '../src/ui/contracts'
import { setLanguage } from '../src/ui/i18n'
import { recoveryCenter } from '../src/ui/recovery'
import { insert, sample, sandbox } from './fixture'

const qa = '测试工程师'
const lead = '研发总负责人'
function task(restart = false) {
  const chat = randomUUID()
  const t = sample(1, {
    stage: 'test',
    coordinatorChat: randomUUID(),
    chats: { [qa]: chat },
    run: 'run_1',
    candidate: 'current',
    jobs: {
      qa: {
        role: qa,
        ref: 'msg_original',
        chat,
        ...(restart
          ? { restartReady: true, restartResult: { ref: 'msg_ops', pid: 1234, state: 'ready' } }
          : {
              receipt: {
                results: { A: { status: 'PASS', actual: 'private result' }, B: { status: 'BLOCKED' } },
              },
            }),
      },
    },
  })
  prepareNotice(t, 'qa', restart ? 'restart' : 'results', restart ? 'msg_ops' : 'msg_original')
  return t
}
const read = (p: Paths) => readCards(p, 'run', 1) as RunStatus
const save = (p: Paths, t: Ticket) =>
  withDb(p.db, (db) => db.run('UPDATE tickets SET data=? WHERE id=1', JSON.stringify(t)), 'write')

function worker(paths: Paths) {
  const handlers = new Map<string, (data: unknown) => unknown>()
  const cli = vi.fn()
  start(
    {
      panels: { handle: (id, fn) => handlers.set(id, fn), post: vi.fn() },
      commands: { register() {} },
      storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
      log: vi.fn(),
    },
    paths,
    cli,
  )
  const request = (name: string, data: unknown) => Promise.resolve(handlers.get('pw.' + name)!(data))
  return {
    cli,
    reload: async () => (await request('run', { item: 1 })) as RunCard,
    act: (key: string, action: string) => request('recovery', { item: 1, key, action }),
  }
}
afterEach(() => {
  deactivate()
  setLanguage('zh')
})
it.each([false, true])(
  'opens only the original sender for a pending notice and never sends it (restart=%s)',
  async (restart) => {
    const p = sandbox(),
      t = task(restart),
      n = t.jobs!.qa.notice
    insert(p, t)
    const { cli, act, reload } = worker(p)
    const row = (await reload()).recovery![0]
    const role = restart ? lead : qa
    expect(row).toMatchObject({ code: 'pending', role, action: 'sender' })
    expect(JSON.stringify(row)).not.toMatch(/msg_|run_|private result|pw-|orca_session_id|[a-f0-9]{8}-/)
    for (const action of ['verify', 'inbox', 'coordinator', 'resume-notice', 'send'])
      expect(await act(row.key, action)).toEqual({ status: 'changed' })
    expect(cli).not.toHaveBeenCalled()
    cli.mockResolvedValueOnce({ bot: role, chats: [{ id: n.from }] }).mockResolvedValueOnce({ opened: true })
    expect(await act(row.key, 'sender')).toEqual({ status: 'opened' })
    expect(cli.mock.calls.map((a) => a.slice(0, 4))).toEqual([
      ['bot', 'chats', '--bot', role],
      ['bot', 'chats', 'open', n.from],
    ])
    expect(read(p).pendingNotice).toBeDefined()
    n.state = 'unknown'
    save(p, t)
    expect(await act(row.key, 'sender')).toEqual({ status: 'changed' })
    expect(cli).toHaveBeenCalledTimes(2)
  },
)

it.each([false, true])(
  'verifies the exact inbox record and preserves the result on worker restart (restart=%s)',
  async (restart) => {
    const p = sandbox(),
      t = task(restart),
      n = t.jobs!.qa.notice
    n.state = restart ? 'notified' : 'unknown'
    if (restart) n.messageId = 'msg_ack'
    insert(p, t)
    const { cli, act, reload } = worker(p)
    const row = (await reload()).recovery![0]
    expect(row).toMatchObject({ code: n.state, role: restart ? qa : lead, action: 'verify', inbox: true })
    expect(cli).not.toHaveBeenCalled()
    const msg = {
      id: 'msg_ack',
      run_id: n.run,
      thread_id: n.question,
      type: restart ? 'question' : 'answer',
      from_handle: 'orca_session_id:' + n.from,
      to_handle: 'orca_session_id:' + n.to,
      delivered_at: 100,
      body: 'private' + n.marker,
    }
    for (const messages of [[], [{ ...msg, run_id: 'other' }], [msg, msg]]) {
      cli.mockResolvedValueOnce({ messages })
      expect(await act(row.key, 'verify')).toEqual({ status: 'unconfirmed' })
      expect(read(p).recovery![0]).toEqual(row)
    }
    cli.mockResolvedValueOnce({ messages: Array.from({ length: 100 }, (_, i) => ({ id: 'new' + i })) })
    cli.mockResolvedValueOnce({ messages: [msg] })
    expect(await act(row.key, 'verify')).toEqual({ status: 'verified' })
    expect(cli.mock.calls).toEqual([
      ...Array(4).fill(['orchestration', 'inbox', '--run', n.run, '--full', '--limit', '100']),
      ['orchestration', 'inbox', '--run', n.run, '--full', '--limit', '500'],
    ])
    expect((await reload()).health).toEqual([{ role: qa, code: 'delivered' }])
    const fresh = worker(p)
    const delivered = (await fresh.reload()).recovery![0]
    expect(delivered).toMatchObject({ code: 'delivered', action: 'coordinator' })
    expect(await fresh.act(row.key, 'verify')).toEqual({ status: 'changed' })
    expect(fresh.cli).not.toHaveBeenCalled()
    fresh.cli
      .mockResolvedValueOnce({ bot: lead, chats: [{ id: t.coordinatorChat }] })
      .mockResolvedValueOnce({ opened: true })
    expect(await fresh.act(delivered.key, 'coordinator')).toEqual({ status: 'opened' })
    expect(fresh.cli.mock.calls[1].slice(0, 4)).toEqual(['bot', 'chats', 'open', t.coordinatorChat])
    const saved = withDb(p.db, (db) => db.tickets()[0])
    n.state = 'delivered'
    n.messageId = 'msg_ack'
    expect(saved).toEqual(t)
  },
)

it('keeps ambiguous delivery intact on an older host and only opens the recipient inbox', async () => {
  const p = sandbox(),
    t = task(true),
    n = t.jobs!.qa.notice
  n.state = 'unknown'
  insert(p, t)
  const { cli, act, reload } = worker(p)
  const row = (await reload()).recovery![0]
  cli.mockRejectedValueOnce(new Error('private host response'))
  expect(await act(row.key, 'verify')).toEqual({ status: 'unavailable' })
  expect(await act(row.key, 'sender')).toEqual({ status: 'changed' })
  cli.mockResolvedValueOnce({ bot: qa, chats: [{ id: n.to }] }).mockResolvedValueOnce({ opened: true })
  expect(await act(row.key, 'inbox')).toEqual({ status: 'opened' })
  expect(cli.mock.calls.map((a) => a.slice(0, 4))).toEqual([
    ['orchestration', 'inbox', '--run', n.run],
    ['bot', 'chats', '--bot', qa],
    ['bot', 'chats', 'open', n.to],
  ])
  expect(withDb(p.db, (db) => db.tickets()[0])).toEqual(t)
})
it('drops stale handoffs on manual pause, approval, terminal states and changed identity', async () => {
  const p = sandbox(),
    t = task(),
    n = t.jobs!.qa.notice
  n.state = 'unknown'
  insert(p, t)
  const { act, cli } = worker(p)
  const key = read(p).recovery![0].key
  for (const [field, value] of Object.entries({
    run: 'another',
    version: 2,
    coordinatorChat: randomUUID(),
    candidate: 'other',
    stage: 'done',
  })) {
    save(p, { ...t, [field]: value })
    expect(read(p).recovery).toBeUndefined()
    expect(await act(key, 'verify')).toEqual({ status: 'changed' })
  }
  save(p, t)
  withDb(
    p.db,
    (db) => {
      db.run("INSERT INTO config VALUES ('bot','lead')")
      db.run(
        'INSERT INTO native VALUES(1,?,1)',
        JSON.stringify({ title: t.title, status: 'working', chat: t.coordinatorChat }),
      )
    },
    'write',
  )
  const file = join(p.cache, 'bot-items.sqlite')
  withDb(
    file,
    (db) =>
      db.db.exec(
        "CREATE TABLE items(owner_bot_id,number,status,version,updated_at);INSERT INTO items VALUES('lead',1,'working',2,1000)",
      ),
    'create',
  )
  const hostStatus = (status: string) =>
    withDb(file, (db) => db.run('UPDATE items SET status=?,version=version+1', status), 'write')
  for (const [status, code] of [
    ['paused', 'paused'],
    ['needs_you', 'approval'],
    ['waiting', 'blocked'],
    ['planned', ''],
    ['done', ''],
    ['canceled', ''],
  ]) {
    hostStatus(status)
    expect(read(p).recovery?.map((row) => row.code) ?? []).toEqual(code ? [code] : [])
    expect(await act(key, 'verify')).toEqual({ status: 'changed' })
  }
  hostStatus('in_progress')
  expect(read(p).recovery![0].key).toBe(key)
  hostStatus('planned')
  save(p, { ...t, startedNative: true })
  expect(read(p).recovery).toMatchObject([{ code: 'planned', action: 'coordinator' }])
  expect(await act(key, 'verify')).toEqual({ status: 'changed' })
  save(p, t)
  hostStatus('in_progress')
  expect(cli).not.toHaveBeenCalled()
  cli.mockImplementationOnce(async () => {
    hostStatus('paused')
    return {
      messages: [
        {
          id: 'msg_answer',
          run_id: n.run,
          thread_id: n.question,
          type: 'reply',
          delivered_at: 1,
          body: n.marker,
          from_handle: 'orca_session_id:' + n.from,
          to_handle: 'orca_session_id:' + n.to,
        },
      ],
    }
  })
  expect(await act(key, 'verify')).toEqual({ status: 'changed' })
  expect(withDb(p.db, (db) => db.tickets()[0])).toEqual(t)
})

it('restricts recovery to current evidence, without host polling, job data, service addresses or raw message bodies', async () => {
  const p = sandbox(),
    t = sample(1, { coordinatorChat: randomUUID(), lastStep: { role: qa, completed: true } })
  insert(p, t)
  const { cli } = worker(p)
  expect(read(p).recovery).toBeUndefined()
  expect(recoveryCenter(read(p).recovery)).toBeNull()
  const check = (fields: Record<string, unknown>) => {
    save(p, { ...t, ...fields })
    return read(p).recovery
  }
  expect(
    check({ stage: 'decision', approval: { summary: 'Confirm prototype', artifact: 'sensitive document' } }),
  ).toMatchObject([{ code: 'approval', evidence: 'Confirm prototype', action: 'coordinator' }])
  expect(check({ stage: 'escalate', evidence: 'Repair failed' })).toMatchObject([
    { code: 'ruling', evidence: 'Repair failed' },
  ])
  expect(check({ recoveryLimit: { [qa]: { ref: 'msg_old' } } })).toMatchObject([{ code: 'limit', role: qa }])
  expect(
    check({
      checkStop: { test: { role: qa, checkpoint: { done: 'Verified step 2', sideEffects: 'private' } } },
    }),
  ).toMatchObject([{ code: 'stopped', role: qa, evidence: 'Verified step 2' }])
  expect(
    check({ jobs: { aux: { role: 'Worker', attention: { stopReason: 'process-exited' } } } }),
  ).toMatchObject([{ code: 'attention', role: 'Worker', evidence: 'process-exited' }])
  expect(check({ jobs: { qa: { role: qa, target: 'new' } } })).toMatchObject([{ code: 'unbound', role: qa }])
  const recovery = check({
    handoffs: { [qa]: { role: qa, verified: 'Checked <script> msg_dispatch', account: 'private' } },
    workspaceWait: { owners: [3, 7], branch: 'private' },
    services: {
      app: { state: 'ready', health: '503 https://private.test' },
      ui: { head: 'other', state: 'ready' },
      api: { environment: 'other', state: 'ready' },
      db: { state: 'degraded' },
      tools: { state: 'ready', health: 'healthy', head: 'current', environment: 'local' },
    },
    workspace: { head: 'current' },
    environment: 'local',
  })
  expect(recovery).toMatchObject([
    { code: 'workspace', owners: [3, 7] },
    { code: 'handoff', role: qa, evidence: 'Checked <script>' },
    { code: 'service', serviceIssue: 'down', evidence: 'app' },
    { code: 'service', serviceIssue: 'head' },
    { code: 'service', serviceIssue: 'environment' },
    { code: 'service', serviceIssue: 'degraded' },
  ])
  expect(JSON.stringify(recovery)).not.toMatch(/msg_|private|https:/)
  expect((readCards(p, 'list') as { cards: RunStatus[] }).cards[0]).not.toHaveProperty('recovery')
  const render = async () => renderToString(h('div', [recoveryCenter(recovery)]))
  const zh = await render()
  expect(zh).toContain('异常恢复中心')
  expect(zh).toContain('#3, #7')
  expect(zh).toContain('&lt;script&gt;')
  expect(zh).not.toContain('<script>')
  setLanguage('en')
  const en = await render()
  expect(en).toContain('Handoff recovery')
  expect(en).toContain('Operations engineer')
  expect(en).toContain('Receipt revision differs from the workspace')
  expect(en).not.toMatch(/data-recovery-action="(resume|release|restart|sender|verify|inbox)"/)
  expect(cli).not.toHaveBeenCalled()
})
it('offers only inbox inspection after uncertain submission and hides release or resend controls', async () => {
  const p = sandbox(),
    t = task(),
    n = t.jobs!.qa.notice
  insert(p, t)
  const html = async () => renderToString(h('div', [recoveryCenter(read(p).recovery)]))
  expect(await html()).toContain('仅从原会话续发')
  for (const state of ['unknown', 'notified']) {
    n.state = state
    save(p, t)
    const zh = await html()
    expect(zh).toContain('PASS 1 / BLOCKED 1')
    expect(zh).toContain('data-recovery-action="verify"')
    expect(zh).toContain('data-recovery-action="inbox"')
    expect(zh).not.toMatch(/resume-notice|sender|coordinator|msg_|pw-|private result/)
  }
  delete n.marker
  save(p, t)
  expect(await html()).not.toContain('data-recovery-action="verify"')
  expect(await html()).toContain('data-recovery-action="inbox"')
  n.state = 'delivered'
  save(p, t)
  expect(await html()).toContain('data-recovery-action="coordinator"')
})
it('leaves regular slot waits and healthy service receipts alone while exposing workspace contention', async () => {
  const p = sandbox(),
    t = sample(1, {
      coordinatorChat: randomUUID(),
      services: { web: { state: 'ready', health: 'ready' } },
      slotWait: { qa: { role: qa } },
    })
  insert(p, t)
  withDb(
    p.db,
    (db) => db.run('INSERT INTO native VALUES(1,?,1)', JSON.stringify({ status: 'waiting', title: t.title })),
    'write',
  )
  expect(read(p).recovery).toBeUndefined()
  delete t.slotWait
  t.accountWait = { qa: { role: qa, account: 'private' } }
  save(p, t)
  expect(read(p).recovery).toBeUndefined()
  t.workspaceWait = { mode: 'write', owners: [8] }
  save(p, t)
  expect(read(p).recovery).toMatchObject([{ code: 'workspace', owners: [8] }])
  t.stage = 'canceled'
  save(p, t)
  expect(read(p).recovery).toBeUndefined()
})

it('uses the recorded team binding and an existing child chat, never a substitute bot or home chat', async () => {
  const p = sandbox(),
    t = task()
  const name = 'QA Team One'
  t.teamScope = { team: 'Team One', revision: 1, bots: { [qa]: { id: 'qa-1', name } } }
  insert(p, t)
  const { cli, act, reload } = worker(p)
  const row = (await reload()).recovery![0]
  const id = t.jobs!.qa.chat
  for (const result of [
    { bot: name, chats: [{ id, home: true }] },
    { bot: qa, chats: [{ id }] },
    { bot: name, chats: [{ id, closed: true }] },
  ]) {
    cli.mockResolvedValueOnce(result)
    expect(await act(row.key, 'sender')).toEqual({ status: 'unavailable' })
  }
  cli.mockResolvedValueOnce({ bot: name, chats: [{ id }] }).mockResolvedValueOnce({ opened: true })
  expect(await act(row.key, 'sender')).toEqual({ status: 'opened' })
  expect(cli.mock.calls.map((a) => a.slice(0, 4))).toEqual([
    ...Array(4).fill(['bot', 'chats', '--bot', name]),
    ['bot', 'chats', 'open', id],
  ])
})

it('counts unknown delivery as needing attention on the task board until acknowledged', () => {
  const p = sandbox(),
    t = task()
  t.jobs!.qa.notice.state = 'unknown'
  insert(p, t)
  const rows = () => (readCards(p, 'list') as { cards: { attention: boolean }[] }).cards
  expect(rows()[0].attention).toBe(true)
  t.stage = 'done'
  save(p, t)
  expect(rows()[0].attention).toBe(false)
})

it('prioritizes actual faults and manual holds over the dispatch grace period, including legacy jobs', () => {
  const p = sandbox(),
    since = new Date().toISOString()
  const t = sample(1, { jobs: { qa: { role: qa, target: 'new', since } } })
  insert(p, t)
  expect(read(p)).toMatchObject({ health: [{ code: 'dispatching' }] })
  save(p, { ...t, stage: 'paused' })
  expect(read(p).recovery).toMatchObject([{ code: 'paused' }])
  expect(read(p).health?.some((r) => r.code === 'dispatching')).not.toBe(true)
  for (const bad of ['invalid', new Date(Date.now() + 3600000).toISOString()]) {
    save(p, { ...t, jobs: { qa: { role: qa, target: 'new', since: bad } } })
    expect(read(p).recovery).toMatchObject([{ code: 'unbound' }])
  }
  save(p, { ...t, jobs: { qa: { role: qa, target: 'new', since, attention: { stopReason: 'stopped' } } } })
  expect(read(p).recovery).toMatchObject([{ code: 'attention' }])
})
