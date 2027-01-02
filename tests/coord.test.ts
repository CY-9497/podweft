import { afterEach, expect, it, vi } from 'vitest'
import { mkdirSync, symlinkSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { withDb } from '../engine/store'
import { insert, sample, sandbox } from './fixture'

const orca = vi.hoisted(() => vi.fn<(exe: string | null, args: string[]) => object>())
vi.mock('../host/cli', () => ({ runOrcaSync: orca }))
afterEach(() => {
  vi.restoreAllMocks()
  orca.mockReset()
})

const entry = { id: randomUUID(), home: true, self: true }
const request = { intakeId: '验收-1', title: '新需求', brief: '用户目标', nonProject: true }
const owner = { id: randomUUID(), home: false, title: request.title }
const init = { ...request, project: '非项目', criteria: ['A'], doneMeans: '可用', requestRef: 'msg_open' }
const card = {
  number: 10,
  title: request.title,
  status: 'planned',
  version: 3,
  chat: owner,
  updatedAt: Date.now(),
  owner: { botId: 'lead' },
}

async function scenario() {
  const p = sandbox()
  // HOME is captured at import time. Fail before using the router if it isn't the fixture.
  vi.resetModules()
  const { Path, stdin } = await import('../scheduler/runtime')
  vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
  const coord = await import('../scheduler/coord')
  expect(String(coord.HOME)).toBe(p.base)
  const readInput = vi.spyOn(stdin, 'read')
  const run = (action: string, input: object) => {
    readInput.mockReturnValue(JSON.stringify(input))
    return coord.main({ action, orca: 'fake' })
  }
  const config = (name: string) =>
    withDb(p.db, (db) => {
      const row = db.one('SELECT data FROM config WHERE name=?', name)
      return row && (JSON.parse(row.data) as unknown)
    })
  const messages: { text: string; path: string; chat: string; subject: string }[] = []
  const log = (args: string[]) => {
    const arg = (flag: string) => args[args.indexOf(flag) + 1]
    const path = arg('--body-file')
    messages.push({ text: readFileSync(path, 'utf8'), path, chat: arg('--chat'), subject: arg('--subject') })
  }
  const configure = () =>
    writeFileSync(
      join(p.base, 'projects.json'),
      JSON.stringify({ projects: { demo: { name: '项目', root: p.home } } }),
    )
  orca.mockImplementation(() => {
    throw Error('Unexpected Orca command')
  })
  return { coord, p, config, log, messages, run, configure }
}

it('claims before sending, binds the original receipt and run, and never recreates a routed item', async () => {
  const { coord, p, config, log, messages } = await scenario()
  orca.mockImplementationOnce((_exe, args) => {
    expect(args.slice(0, 6)).toEqual([
      'orchestration',
      'send',
      '--type',
      'handoff',
      '--to',
      'bot:研发总负责人',
    ])
    expect(config('intake:验收-1')).toMatchObject({ delivery: 'verify', parentChat: entry.id })
    withDb(p.db, () => {}, 'write')
    log(args)
    return { messageId: 'msg_open', receipt: { id: 'msg_open' } }
  })
  expect(coord.start('fake', entry, request)).toMatchObject({ sent: true })
  expect(messages[0]).toMatchObject({
    chat: 'new',
    subject: request.title,
    text: expect.stringContaining('[RD-COORD]'),
  })
  expect(existsSync(messages[0].path)).toBe(false)
  expect(coord.start('fake', entry, request)).toMatchObject({
    duplicate: true,
    check: { delivery: 'sent', sentRef: 'msg_open' },
  })
  expect(() => coord.init('fake', owner, { ...init, requestRef: 'msg_other' })).toThrow(/原交接消息不符/)
  expect(config('intake:验收-1')).not.toHaveProperty('coordinatorChat')
  orca
    .mockReturnValueOnce({ item: card })
    .mockReturnValueOnce({ run: { id: 'run_10' } })
    .mockReturnValueOnce({})
  expect(coord.init('fake', owner, init)).toMatchObject({
    item: 10,
    run: 'run_10',
    chatLabel: '协作 #10 · 新需求',
    rev: 2,
  })
  expect(coord.init('fake', owner, init)).toEqual({ duplicate: true, item: 10, coordinatorChat: owner.id })
  expect(orca).toHaveBeenCalledTimes(4)
  expect(withDb(p.db, (db) => db.tickets())).toMatchObject([
    { item: 10, requestRef: 'msg_open', coordinatorChat: owner.id, parentChat: entry.id, run: 'run_10' },
  ])
})

it('keeps both new and continued requests in verify when the host returns no message reference', async () => {
  const { p, coord, config } = await scenario()
  insert(
    p,
    sample(8, {
      parentChat: entry.id,
      stage: 'done',
      mode: 'report',
      run: 'report',
      coordinatorChat: owner.id,
    }),
  )
  for (const action of ['intake', 'follow']) {
    const input = {
      ...request,
      intakeId: action,
      ...(action === 'follow' ? { relation: 'continue', relatedItem: 8, source: 'user' } : {}),
    }
    orca.mockReturnValueOnce({})
    const send = () => coord.start('fake', entry, input, new Set([owner.id]))
    expect(send).toThrow(expect.objectContaining({ reason: 'orca_unconfirmed' }))
    expect(config(action + ':' + action)).toMatchObject({ delivery: 'verify' })
    expect(send()).toMatchObject({ duplicate: true, check: { delivery: 'verify' } })
  }
  expect(orca).toHaveBeenCalledTimes(2)
})

it('keeps an uncertain send visible for verification, removes its body file and blocks a replay', async () => {
  const { coord, log, messages } = await scenario()
  orca.mockImplementationOnce((_exe, args) => {
    log(args)
    throw Error('unknown result')
  })
  expect(() => coord.start('fake', entry, request)).toThrow('unknown result')
  expect(existsSync(messages[0].path)).toBe(false)
  expect(coord.start('fake', entry, request)).toMatchObject({
    duplicate: true,
    check: { delivery: 'verify' },
  })
  expect(orca).toHaveBeenCalledOnce()
})

it('resolves an existing item, sends only to its active coordinator and records the continuation receipt', async () => {
  const { p, coord, configure, log, messages, config } = await scenario()
  configure()
  insert(p, sample(8, { projectId: 'demo', coordinatorChat: owner.id }))
  const follow = {
    ...request,
    nonProject: false,
    projectId: 'demo',
    relatedItem: 8,
    relation: 'continue',
    source: 'user',
    workType: 'amend',
  }
  expect(coord.start('fake', entry, follow, new Set())).toEqual({ recover: 8, stage: 'build' })
  expect(coord.start('fake', owner, follow, new Set([owner.id]))).toMatchObject({
    action: 'here',
    continueItem: 8,
  })
  orca.mockImplementationOnce((_exe, args) => {
    expect(config('follow:验收-1')).toMatchObject({ delivery: 'verify' })
    log(args)
    return { messageId: 'msg_follow' }
  })
  const start = () => coord.start('fake', entry, follow, new Set([owner.id]))
  expect(start()).toMatchObject({ sent: true, continueItem: 8, action: 'follow' })
  expect(start()).toMatchObject({ duplicate: true, check: { delivery: 'sent', sentRef: 'msg_follow' } })
  expect(messages[0]).toMatchObject({
    chat: owner.id,
    text: expect.stringContaining('[RD-CONTINUE] 原事项 #8 v1'),
  })
  expect(config('focus:' + entry.id)).toMatchObject({ item: 8, projectId: 'demo' })
  expect(orca).toHaveBeenCalledOnce()
})

it('continues only explicit non-project requests in their existing coordinator and never falls back to a new intake', async () => {
  const { p, coord, log, messages } = await scenario()
  insert(
    p,
    sample(8, {
      parentChat: entry.id,
      stage: 'done',
      mode: 'report',
      run: 'run_report',
      coordinatorChat: owner.id,
    }),
    sample(9, { stage: 'paused', coordinatorChat: owner.id }),
    sample(10, { stage: 'done', projectId: 'demo', coordinatorChat: owner.id }),
  )
  const live = new Set([owner.id])
  const next = { ...request, relation: 'continue', relatedItem: 8, source: 'user' }
  expect(() => coord.start('fake', entry, { ...next, relatedItem: undefined }, live)).toThrow()
  expect(() => coord.start('fake', entry, { ...next, relatedItem: 10 }, live)).toThrow()
  expect(coord.start('fake', entry, { ...next, relatedItem: 9 }, live)).toMatchObject({ hold: 9 })
  expect(coord.start('fake', entry, next, new Set())).toMatchObject({ recover: 8 })
  expect(coord.start('fake', owner, next, live)).toMatchObject({ action: 'here', continueItem: 8 })
  expect(orca).not.toHaveBeenCalled()
  orca.mockImplementationOnce((_exe, args) => {
    log(args)
    return { messageId: 'msg_resume' }
  })
  expect(coord.start('fake', entry, next, live)).toMatchObject({
    action: 'reopen',
    continueItem: 8,
    sent: true,
  })
  expect(coord.start('fake', entry, next, live)).toMatchObject({ duplicate: true })
  expect(messages).toHaveLength(1)
  expect(messages[0].chat).toBe(owner.id)
  expect(withDb(p.db, (db) => db.tickets()[0])).toMatchObject({
    stage: 'done',
    run: 'run_report',
    coordinatorChat: owner.id,
  })
})
it('filters mine by entry, hides bound intakes, caps closed routes and counts all occupied jobs', async () => {
  const { p, run } = await scenario()
  writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ policy: { summaryLimit: 1 } }))
  const route = { parentChat: entry.id, coordinatorChat: owner.id }
  insert(
    p,
    sample(8, {
      ...route,
      intakeId: 'bound',
      jobs: { dev: { role: '前端工程师' } },
      slotWait: { qa: { resources: [] } },
    }),
    sample(7, { ...route, stage: 'canceled' }),
    sample(9, { ...route, stage: 'done' }),
    sample(4, { coordinatorChat: randomUUID(), jobs: { other: { role: '后端工程师' } } }),
  )
  withDb(
    p.db,
    (db) => {
      for (const id of ['bound', 'pending']) db.put('intake:' + id, { intakeId: id, parentChat: entry.id })
      db.put('intake:other', { intakeId: 'other', parentChat: randomUUID() })
    },
    'write',
  )
  orca.mockReturnValueOnce({ chats: [entry, owner] })
  expect(run('mine', {})).toMatchObject({
    routes: [{ item: 8, active: 1, waiting: ['qa'] }, { item: 9 }],
    starting: [{ intakeId: 'pending' }],
    occupied: 2,
    moreClosed: { count: 1, full: 'rd.cjs routes' },
  })
})

it('transfers only a stopped coordinator with matching card and run, keeping history and native mirror', async () => {
  const { p, run } = await scenario()
  const previous = randomUUID()
  insert(
    p,
    sample(10, { title: request.title, coordinatorChat: previous, entryChat: previous, run: 'run_10' }),
  )
  const input = {
    item: 10,
    previous,
    stopped: true,
    rev: 1,
    nativeVersion: 3,
    run: 'run_10',
    runVerified: true,
    event: 'take',
  }
  const current = { ...owner, self: true }
  const recover = (closed: boolean, version = 3) => {
    orca
      .mockReturnValueOnce({ chats: [current, { id: previous, closed }] })
      .mockReturnValueOnce({ item: { ...card, version } })
    return run('recover', input)
  }
  expect(() => recover(false)).toThrow(/原协调者仍可用/)
  expect(() => recover(true, 4)).toThrow(/版本不符/)
  expect(recover(true)).toMatchObject({ item: 10, rev: 2 })
  withDb(p.db, (db) => {
    expect(db.tickets()).toMatchObject([
      {
        item: 10,
        coordinatorHistory: [previous],
        coordinatorChat: owner.id,
        entryChat: owner.id,
        run: 'run_10',
      },
    ])
    expect(db.all('SELECT token FROM events')).toEqual([{ token: 'take' }])
    expect(db.one("SELECT version,json_extract(data,'$.chat') AS chat FROM native WHERE id=10")).toEqual({
      version: 3,
      chat: owner.id,
    })
  })
})

it('requires the exact active job chat and verifies its item number before attaching a new receipt', async () => {
  const { coord } = await scenario()
  const role = '测试工程师',
    chat = randomUUID()
  const task = { item: 10, jobs: { qa: { role, target: 'new' } } }
  const attach = () =>
    coord.preflight('fake', task, { op: 'attach', chat: 'orca_session_id:' + chat, job: 'qa', ref: 'msg_1' })
  orca
    .mockReturnValueOnce({ bot: role, chats: [{ id: chat, title: '#11 其他任务' }] })
    .mockReturnValueOnce({ bot: role, chats: [{ id: chat, title: '研发总负责人：执行 #10 任务' }] })
  expect(attach).toThrow(/本单编号/)
  expect(attach()).toEqual([role, chat])
})

it('ignores similar titles on earlier native pages and rejects a repeated cursor', async () => {
  const { coord } = await scenario()
  const task = { item: 10, coordinatorChat: owner.id }
  const page = { botName: coord.MANAGER, botId: 'lead', items: [{ ...card, number: 9 }], nextCursor: 'next' }
  orca.mockReturnValueOnce(page).mockReturnValueOnce({ ...page, items: [card] })
  expect(coord.manager_item('fake', task, true)).toEqual(card)
  expect(orca.mock.calls[1][1].slice(-3)).toEqual(['--all', '--cursor', 'next'])
  orca.mockReturnValue(page)
  expect(() => coord.manager_item('fake', task)).toThrow(/游标重复/)
})

it('preserves batch order and independent outcomes without choosing an ambiguous message reference', async () => {
  const { p, configure, run, config } = await scenario()
  configure()
  withDb(p.db, (db) => db.put('focus:' + entry.id, { projectId: 'demo' }), 'write')
  orca.mockReturnValueOnce({ chats: [entry] }).mockReturnValueOnce({ messageId: 'msg_a', prior: 'msg_b' })
  const shared = { ...request, nonProject: false, source: 'user', relation: 'independent' }
  expect(run('open', [{ ...shared, intakeId: 'bad id' }, shared, shared])).toMatchObject([
    { code: 'operation_blocked', error: expect.stringContaining('受理号'), next: expect.any(String) },
    { sent: true },
    { duplicate: true, check: { projectId: 'demo' } },
  ])
  expect(config('intake:验收-1')).not.toHaveProperty('sentRef')
  expect(config('focus:' + entry.id)).toBeNull()
  expect(orca).toHaveBeenCalledTimes(2)
})

it('rejects a changed intake plan, resumes on the existing card and reports an unconfirmed run', async () => {
  const { coord, p, config } = await scenario()
  orca.mockReturnValueOnce({ messageId: 'msg_open' })
  coord.start('fake', entry, { ...request, size: 'S', hasUI: false })
  expect(() => coord.init('fake', owner, { ...init, size: 'L' })).toThrow('入口分级')
  expect(config('intake:验收-1')).not.toHaveProperty('coordinatorChat')
  orca.mockReturnValueOnce({ item: { ...card, chat: entry } })
  expect(() => coord.init('fake', owner, init)).toThrow('请核对原生卡归属')
  expect(coord.init('fake', owner, init)).toMatchObject({
    duplicate: true,
    check: { coordinatorChat: owner.id },
  })
  orca.mockReturnValueOnce({ item: card }).mockReturnValueOnce({ id: 'unconfirmed' })
  expect(coord.init('fake', owner, { ...init, existing: 10 })).toMatchObject({
    item: 10,
    bindManually: { id: 'unconfirmed' },
  })
  expect(orca.mock.calls[2][1]).toEqual(['bot', 'item', 'show', '10'])
  expect(withDb(p.db, (db) => db.tickets())).toMatchObject([{ item: 10, run: '' }])
})

it('rechecks the live destination and queue revision before notifying a waiting job', async () => {
  const { p, coord, log, messages } = await scenario()
  insert(p, sample(8, { coordinatorChat: owner.id, slotWait: { qa: { resources: [] } } }))
  const target = { coordinatorChat: owner.id, item: 8, version: 1, job: 'qa' }
  orca
    .mockReturnValueOnce({ chats: [entry] })
    .mockReturnValueOnce({ chats: [entry, owner] })
    .mockReturnValueOnce({ chats: [entry, owner] })
    .mockImplementationOnce((_exe, args) => {
      withDb(p.db, () => {}, 'write')
      log(args)
      return { messageId: 'msg_ready' }
    })
  expect(() => coord.signal('fake', target)).toThrow('目标聊天不在线')
  expect(coord.signal('fake', { ...target, version: 2 })).toBe('已变化，无需唤醒')
  expect(coord.signal('fake', target)).toBe('已通知')
  expect(messages).toMatchObject([
    { chat: owner.id, text: expect.stringContaining('[RD-READY] #8 v1 的 qa') },
  ])
})

it('requires confirmed absence and a live recipient before resetting an uncertain wake', async () => {
  const { p, run, config } = await scenario()
  withDb(
    p.db,
    (db) => db.put('wake:one', { id: 'one', status: 'verify', target: { coordinatorChat: owner.id } }),
    'write',
  )
  orca.mockReturnValue({ chats: [entry, owner] })
  expect(() => run('review', { id: 'one' })).toThrow('请先核实')
  expect(config('wake:one')).toMatchObject({ status: 'verify' })
  expect(run('review', { id: 'one', confirmedAbsent: true })).toEqual({ pending: 'one' })
  expect(config('wake:one')).toMatchObject({ status: 'pending' })
})

it('inherits an explicit single-ticket grant from Home without using the handoff as human approval', async () => {
  const { coord, p } = await scenario()
  const decisionGrant = {
    level: 2 as const,
    replyRef: 'user_request',
    note: '本次允许自主决定',
    verified: true as const,
  }
  orca
    .mockReturnValueOnce({ messageId: 'msg_open' })
    .mockReturnValueOnce({ item: card })
    .mockReturnValueOnce({ run: { id: 'run_10' } })
    .mockReturnValueOnce({})
  expect(coord.start('fake', entry, { ...request, decisionGrant })).toMatchObject({ sent: true })
  expect(() => coord.init('fake', owner, { ...init, decisionGrant: { ...decisionGrant, level: 1 } })).toThrow(
    /入口分级/,
  )
  expect(coord.init('fake', owner, init)).toMatchObject({ item: 10, rev: 2 })
  expect(withDb(p.db, (db) => db.tickets()[0])).toMatchObject({
    authority: { override: { level: 2, source: 'user' } },
  })
  expect(
    withDb(p.db, (db) => db.all("SELECT token from events WHERE json_extract(data,'$.op')='answer'")),
  ).toHaveLength(0)
})
it('rejects an injected grant in a routed init before adding a native item', async () => {
  const { coord } = await scenario()
  orca.mockReturnValueOnce({ messageId: 'msg_open' })
  expect(coord.start('fake', entry, request)).toMatchObject({ sent: true })
  expect(() =>
    coord.init('fake', owner, {
      ...init,
      decisionGrant: { level: 2, replyRef: 'msg_open', note: 'not from user', verified: true },
    }),
  ).toThrow(/授权/)
  expect(orca).toHaveBeenCalledTimes(1)
})

it('isolates a missing wake receipt from another request in the same reconciliation', async () => {
  const { p, run, config } = await scenario()
  const second = { ...owner, id: randomUUID() }
  const targets = [owner, second].map(({ id }, i) => ({
    coordinatorChat: id,
    item: i + 1,
    job: 'dev',
    version: 1,
  }))
  insert(
    p,
    ...targets.map((t) =>
      sample(t.item, {
        priority: 'P1',
        coordinatorChat: t.coordinatorChat,
        slotWait: { dev: { resources: [] } },
      }),
    ),
  )
  withDb(
    p.db,
    (db) => {
      for (const target of targets)
        db.put('wake:' + target.item, {
          target,
          id: String(target.item),
          since: Date.now() / 1000,
          status: 'pending',
        })
    },
    'write',
  )
  const sends: string[] = []
  orca.mockImplementation((_exe, args) => {
    if (args[0] === 'bot') return { chats: [entry, owner, second] }
    const to = args[args.indexOf('--chat') + 1]
    sends.push(to)
    return to === owner.id ? {} : { messageId: 'msg_second' }
  })
  const result = run('reconcile', {})
  expect(result).toMatchObject({
    wakes: expect.arrayContaining([
      expect.objectContaining({ id: '1', status: 'verify', code: 'orca_unconfirmed' }),
      expect.objectContaining({ id: '2', status: 'sent' }),
    ]),
  })
  expect(config('wake:1')).toMatchObject({ status: 'verify' })
  expect(config('wake:2')).toMatchObject({ status: 'sent' })
  run('reconcile', {})
  expect(sends.sort()).toEqual([owner.id, second.id].sort())
})

it('uses a comment for progress alone and an optimistic set only when the acceptance criteria change', async () => {
  const { coord } = await scenario()
  orca.mockReturnValue({ item: card })
  const next = { item: 10, batch: { criteria: ['B'], nextBatch: [], passed: 1 } }
  coord.update_phase('fake', { item: 10, phase: { passed: ['A'], criteria: ['B'], next: 'build' } })
  coord.update_batch('fake', card, next, { op: 'verdict' })
  coord.update_batch(
    'fake',
    { ...card, doneMeans: 'A' },
    { ...next, placement: 'current' },
    { op: 'append', criteria: ['B'], note: 'scope' },
  )
  expect(orca.mock.calls.map(([, args]) => args)).toEqual([
    ['bot', 'item', 'comment', '10', '--text', expect.stringMatching(/A.*验收通过.*B/)],
    ['bot', 'item', 'comment', '10', '--text', expect.stringMatching(/第 2 批[\s\S]*B/)],
    [
      'bot',
      'item',
      'set',
      '10',
      '--expected-version',
      '3',
      '--done-means',
      'A\n新增验收项 · B',
      '--comment',
      expect.stringContaining('并入本批'),
    ],
  ])
})

it.each([{}, { ok: false }, { item: { number: 11 } }])(
  'never retries an unconfirmed progress comment (%j)',
  async (receipt) => {
    const { coord } = await scenario()
    orca.mockReturnValue(receipt)
    expect(() => coord.update_phase('fake', { item: 10, phase: { criteria: ['B'], next: 'build' } })).toThrow(
      /回执待核实/,
    )
    expect(orca).toHaveBeenCalledOnce()
  },
)

it('routes two owners with native #23 through independent intakes, approvals and finish calls', async () => {
  const { coord, p, run } = await scenario()
  const { publishTeam } = await import('../engine/team-scope')
  const { run: act } = await import('../scheduler/actions')
  const { execute } = await import('../scheduler/rd')
  const { readCards } = await import('../engine/ledger')
  const bots = ['Desktop Lead', 'Mobile Lead'].map((name, i) => ({ name, id: 'lead-' + i }))
  const settings = {
    version: 1,
    settings: {
      teams: ['桌面', '移动'],
      templates: bots.map((bot) => ({
        roles: [{ id: 'r0', name: '项目经理', roleKey: '研发总负责人', on: true, bot: bot.id }],
      })),
    },
  }
  const cards = bots.map((bot, i) => ({
    ...card,
    number: 23,
    owner: { botId: bot.id },
    chat: { id: randomUUID(), home: false, self: true },
    title: '相同需求',
    version: 1,
    status: 'planned',
    n: i,
  }))
  const homes = bots.map(() => ({ id: randomUUID(), home: true, self: true }))
  let active = 0,
    home = true
  const mail: string[] = []
  const updates: number[] = []
  orca.mockImplementation((_exe, args) => {
    const cmd = args.slice(0, 2).join(' '),
      v = (k: string) => args[args.indexOf(k) + 1]
    if (cmd === 'bot list') return { bots }
    const bot = bots[active],
      c = cards[active]
    if (cmd === 'bot chats') {
      const target = args.includes('--bot') ? bots.find((b) => [b.name, b.id].includes(v('--bot'))) : bot
      if (!target) throw Error('wrong lead')
      return {
        bot: target.name,
        chats: [
          { ...homes[active], self: home && target === bot },
          { ...c.chat, self: !home && target === bot },
        ],
      }
    }
    if (cmd === 'orchestration send') {
      mail.push(v('--to'))
      return { messageId: 'msg_new' + active }
    }
    if (cmd === 'orchestration run-create') return { runId: 'run_' + active }
    if (cmd === 'bot item') {
      if (args[2] === 'list') return { botName: bot.name, botId: bot.id, items: [c] }
      if (args[2] !== 'add') expect(args[3]).toBe('23')
      if (args[2] === 'set') {
        expect(+v('--expected-version')).toBe(c.version)
        c.status = v('--status')
        c.version++
        updates.push(active)
      }
      return { item: { ...c } }
    }
    throw Error('unexpected ' + cmd)
  })
  const ids: number[] = []
  for (const team of [0, 1]) {
    expect(
      publishTeam(p.db, settings, { team, confirmed: true, version: 1, revision: 0 }, bots).error,
    ).toBeUndefined()
  }
  for (active of [0, 1]) {
    const x = { ...request, title: cards[active].title, intakeId: 'entry' + active }
    home = true
    if (active === 1)
      expect(JSON.stringify(run('open', { ...x, intakeId: 'entry0' }))).toContain('受理号已被另一入口使用')
    expect(run('open', x)).toMatchObject([{ sent: true }])
    expect(run('overview', {})).toMatchObject({ open: [], starting: [{ title: x.title }] })
    home = false
    const result = run('init', {
      ...x,
      requestRef: 'msg_new' + active,
      project: 'demo',
      size: 'M',
      requiredSteps: ['requirements'],
      criteria: ['test'],
      doneMeans: 'ready',
    }) as { item: number }
    ids.push(result.item)
    act({ action: 'act', arg: String(result.item), orca: 'fake' }, { action: 'plan', note: 'start' }, execute)
    const task = withDb(p.db, (db) => db.tickets().find((t) => t.item === result.item)!)
    expect(task.teamScope?.team).toBe(settings.settings.teams[active])
    expect(coord.manager_item('fake', task).number).toBe(23)
  }
  expect(mail).toEqual(['bot:lead-0', 'bot:lead-1'])
  expect(ids[0]).not.toBe(ids[1])
  expect(updates).toEqual([0, 1])
  active = 1
  const opt = { action: 'act', arg: String(ids[1]), orca: 'fake' }
  const review = act(
    opt,
    { action: 'approve', step: 'requirements', artifact: 'scope.md', note: '确认范围' },
    execute,
  )
  expect(cards.map((c) => c.status)).toEqual(['in-progress', 'needs-you'])
  const approval = withDb(p.db, (db) => db.tickets().find((t) => t.item === ids[1])!.approval)
  expect(approval).toBeTruthy()
  expect(review).toMatchObject({ stage: 'decision' })
  if (!('rev' in review)) throw Error('missing approval revision')
  execute({
    action: 'apply',
    orca: 'fake',
    sandbox: null,
    arg: JSON.stringify({
      op: 'answer',
      event: 'approved',
      item: ids[1],
      version: 1,
      rev: review.rev,
      request: approval?.id,
      choice: 'approve',
      replyRef: 'user_mobile',
      verified: true,
      note: '同意',
    }),
  })
  expect(cards.map((c) => c.status)).toEqual(['in-progress', 'in-progress'])
  expect((readCards(p, 'list') as { cards: unknown[] }).cards).toHaveLength(2)
  active = 1
  expect(() =>
    act({ action: 'act', arg: String(ids[0]), orca: 'fake' }, { action: 'build', note: 'wrong' }, execute),
  ).toThrow()
  withDb(
    p.db,
    (db) => db.run("UPDATE tickets SET data=json_set(data,'$.stage','done') WHERE id=?", ids[1]),
    'write',
  )
  expect(
    act({ action: 'act', arg: String(ids[1]), orca: 'fake' }, { action: 'finish', note: 'done' }, execute),
  ).toMatchObject({ stage: 'done' })
  expect(cards.map((c) => c.status)).toEqual(['in-progress', 'done'])
  expect(updates).toEqual([0, 1, 1, 1, 1])
})

it('refreshes a named lead across pages only after verifying the complete inventory', async () => {
  const { p } = await scenario()
  const { main } = await import('../scheduler/cli')
  const code = process.exitCode
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const count = () => withDb(p.db, (db) => db.one('SELECT COUNT(*) AS n FROM native')?.n)
  const page = { botName: 'Team A', botId: 'lead', items: [card], nextCursor: 'next' }
  const call = () => main('rd', ['refresh-native', 'Team A'])
  try {
    process.exitCode = 0
    main('rd', ['refresh-native', 'Team A', '--sandbox', p.base])
    expect(process.exitCode).toBe(2)
    expect(orca).not.toHaveBeenCalled()
    orca.mockReturnValueOnce(page).mockReturnValueOnce({ ...page, botId: 'different' })
    call()
    expect(count()).toBe(0)
    process.exitCode = 0
    orca
      .mockReturnValueOnce(page)
      .mockReturnValueOnce({ ...page, nextCursor: null, items: [{ ...card, number: 11 }] })
    call()
    expect(process.exitCode).toBe(0)
    expect(JSON.parse(log.mock.calls.at(-1)![0])).toEqual({ read: 2 })
    expect(count()).toBe(2)
    expect(orca.mock.calls.at(-1)?.[1]).toEqual([
      'bot',
      'item',
      'list',
      '--bot',
      'Team A',
      '--all',
      '--limit',
      '100',
      '--cursor',
      'next',
    ])
  } finally {
    process.exitCode = code
  }
})

it.each([true, false])(
  'routes general work to its own contributor and checks the reply (use tag and approval: %s)',
  async (tagged) => {
    const { coord, p, run } = await scenario()
    const { publishTeam } = await import('../engine/team-scope')
    const { workflowSettings } = await import('../engine/workflow')
    const { run: act } = await import('../scheduler/actions')
    const { execute, dispatch_context } = await import('../scheduler/rd')
    const { readLedger } = await import('../scheduler/actions-ledger')
    const { Path } = await import('../scheduler/paths')
    const bots = [
      { id: 'm', name: '内容负责人' },
      { id: 'editor', name: '编辑 Bot' },
      { id: 'audit', name: '复核 Bot' },
    ]
    const settings = {
      version: 1,
      settings: {
        teams: ['运营'],
        templates: [
          {
            general: true,
            teamId: 'e'.repeat(32),
            roles: [
              { id: 'r0', name: '总编', on: true, bot: 'm' },
              { id: 'qc', name: '复核', roleKey: 'custom', on: true, bot: 'audit' },
              {
                id: 'edit',
                name: '文案',
                roleKey: 'custom',
                on: true,
                bot: 'editor',
                skills: ['article-editor'],
              },
            ],
            defs: [
              {
                name: '审稿',
                tags: ['文章'],
                steps: [
                  [
                    {
                      label: '提交稿件',
                      kind: 0 as const,
                      owner: 'edit',
                      skill: 'article-editor',
                      work: '提交文字',
                      fail: 0 as const,
                    },
                  ],
                  [
                    {
                      label: '核对事实',
                      kind: 0 as const,
                      owner: 'qc',
                      work: '只判不改',
                      fail: 0 as const,
                      reviewOnly: true,
                    },
                  ],
                  [{ label: '用户确认', kind: 1 as const, owner: 'user', work: '确认', fail: 1 as const }],
                ],
              },
            ],
          },
        ],
      },
    }
    if (!tagged) settings.settings.templates[0].defs[0].steps.splice(1)
    const activation = { version: 1, revision: 0, team: 0, confirmed: true as const }
    expect(publishTeam(p.db, settings, activation, bots).revision).toBe(1)
    expect(
      workflowSettings(p.db, settings, {
        ...activation,
        flow: 0,
        revision: '0',
        enabled: true,
        ...(tagged ? { tag: '文章' } : {}),
      }).error,
    ).toBeUndefined()
    const lead = randomUUID(),
      editor = randomUUID(),
      audit = randomUUID()
    let sender = editor
    const c = { ...card, number: 1, owner: { botId: 'm' }, chat: { id: lead }, version: 1 }
    let subject = '',
      thread = 'other'
    let progressOnly = false
    const sent: string[] = []
    orca.mockImplementation((_exe, args) => {
      const cmd = args.slice(0, 2).join(' '),
        arg = (k: string) => args[args.indexOf(k) + 1]
      if (cmd === 'bot list') return { bots }
      if (cmd === 'bot chats') {
        if (args[2] === 'open') return { opened: true }
        if (arg('--bot') === '复核 Bot')
          return { bot: '复核 Bot', chats: [{ id: audit, home: false, title: subject }] }
        if (arg('--bot') === '编辑 Bot')
          return {
            bot: '编辑 Bot',
            chats: [{ id: editor, home: false, title: tagged ? '用户重命名的对话' : subject }],
          }
        return { bot: '内容负责人', chats: [{ id: lead, home: false, self: true }] }
      }
      if (cmd === 'bot item') {
        if (args[2] === 'list') return { botName: '内容负责人', botId: 'm', items: [c] }
        if (args[2] === 'set') {
          c.status = arg('--status')
          c.version++
        }
        return { item: { ...c } }
      }
      if (cmd === 'orchestration run-create') return { runId: 'run_edit' }
      if (cmd === 'orchestration send') {
        sent.push(arg('--to'))
        subject = arg('--subject')
        sender = arg('--to') === 'bot:复核 Bot' ? audit : editor
        thread = sent.length === 1 ? 'msg_editor' : 'msg_job' + sent.length
        return { messageId: thread }
      }
      if (cmd === 'orchestration inbox' && tagged && arg('--limit') === '100')
        return {
          messages: Array.from({ length: 100 }, (_, i) => ({
            id: 'later' + i,
            run_id: 'run_edit',
            type: 'status',
          })),
        }
      if (cmd === 'orchestration inbox')
        return {
          messages: [
            {
              id: thread,
              subject,
              run_id: 'run_edit',
              type: 'question',
              thread_id: null,
              from_handle: 'orca_session_id:' + lead,
              to_handle: 'orca_session_id:' + sender,
            },
            {
              id: sent.length === 1 ? 'msg_done' : 'msg_reply' + sent.length,
              run_id: 'run_edit',
              thread_id: thread,
              type: 'answer',
              from_handle: 'orca_session_id:' + sender,
              to_handle: 'orca_session_id:' + lead,
              delivered_at: Date.now(),
              body: '已交付',
              ...(tagged
                ? {
                    type: 'status',
                    to_handle: 'run:run_edit',
                    reply_to: thread,
                    read: 1,
                    payload: JSON.stringify({
                      requestId: thread,
                      aboutRequest: thread,
                      ...(progressOnly
                        ? {}
                        : {
                            botAnswer: {
                              from: sender === editor ? '编辑 Bot' : '复核 Bot',
                              answers: 'your question',
                              next: 'Finish the job with this answer.',
                            },
                          }),
                    }),
                  }
                : {}),
            },
          ],
        }
      throw Error(cmd)
    })
    const x = {
      ...request,
      project: '运营',
      criteria: ['文章'],
      ...(tagged ? { workflowTag: '文章' } : {}),
      doneMeans: '确认稿件',
      workType: 'research',
      size: 'L',
    }
    expect(() => run('init', { ...x, workflowTag: '不存在', intakeId: 'wrong' })).toThrow()
    expect(() => run('init', { ...x, workflowTag: ['文章'], intakeId: 'malformed' })).toThrow()
    expect(() => run('init', { ...x, requiredSteps: ['solution'], intakeId: 'dev-review' })).toThrow(
      /研发评审/,
    )
    expect(run('init', x)).toMatchObject({ item: 1, run: 'run_edit' })
    const opt = { action: 'act', arg: '1', orca: 'fake' }
    const read = () => withDb(p.db, (db) => db.tickets()[0])
    expect(read().workflow.name).toBe('审稿')
    expect(sent).toEqual([])
    expect(read().review?.steps ?? []).toEqual([])
    act(opt, { action: 'plan', note: '择稿' }, execute)
    expect(() =>
      act(opt, { action: 'dispatch', role: '前端工程师', job: 'bad', note: '错误替换' }, execute),
    ).toThrow()
    expect(() =>
      act(opt, { action: 'dispatch', role: 'custom:文案', job: 'article', note: '写作' }, execute),
    ).toThrow(/Skill/)
    expect(sent).toEqual([])
    const folder = join(p.home, '.orca', 'bots', 'editor')
    const skillFolder = join(p.base, 'teams', 'e'.repeat(32), 'skills', 'article-editor')
    mkdirSync(join(folder, 'skills'), { recursive: true })
    mkdirSync(skillFolder, { recursive: true })
    writeFileSync(join(folder, 'bot.json'), JSON.stringify(bots[1]))
    symlinkSync(
      skillFolder,
      join(folder, 'skills', 'article-editor'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
    writeFileSync(
      join(skillFolder, 'SKILL.md'),
      '---\nname: wrong-editor\ndescription: test\n---\nUse for editorial work',
    )
    expect(() =>
      act(opt, { action: 'dispatch', role: 'custom:文案', job: 'article', note: '写作' }, execute),
    ).toThrow(/Skill/)
    expect(sent).toEqual([])
    writeFileSync(
      join(skillFolder, 'SKILL.md'),
      '---\nname: article-editor\ndescription: test\n---\nUse for editorial work',
    )
    expect(
      act(opt, { action: 'dispatch', role: 'custom:文案', job: 'article', note: '写作' }, execute),
    ).toMatchObject({ delivery: { attached: true } })
    expect(sent).toEqual(['bot:编辑 Bot'])
    expect(readLedger(Path(p.base), (db) => dispatch_context(db, 'msg_editor'))).toMatchObject({
      workflowTask: { work: '提交文字', requiredSkill: 'article-editor', skills: ['article-editor'] },
    })
    const receipt = {
      action: 'review',
      ref: 'msg_editor',
      job: 'article',
      receipt: 'msg_done',
      confirmed: true,
      completed: true,
      reviewed: true,
      note: '已交稿',
    }
    thread = 'other'
    expect(() => act(opt, receipt, execute)).toThrow(/回执/)
    thread = 'msg_editor'
    if (tagged) {
      progressOnly = true
      expect(() => act(opt, receipt, execute)).toThrow(/回执/)
      expect(read().workflow.current).toBe(0)
      expect(read().jobs?.article?.ref).toBe(thread)
      progressOnly = false
    }
    act(opt, receipt, execute)
    expect(sent).toHaveLength(1)
    expect(read().workflow.current).toBe(1)
    if (!tagged) {
      expect(read().stage).toBe('done')
      expect(act(opt, { action: 'finish', note: '完成' }, execute)).toMatchObject({ stage: 'done' })
      expect(c.status).toBe('done')
      return
    }
    const dispatch = (job: string, role = 'custom:复核') => {
      act(opt, { action: 'dispatch', role, job, note: '核实稿件' }, execute)
      return { ...receipt, job, ref: thread, receipt: 'msg_reply' + sent.length }
    }
    const audit1 = dispatch('audit1')
    expect(act({ ...opt, action: 'next' }, {}, execute)).toMatchObject({
      next: expect.stringContaining('result=FAIL'),
    })
    const reject = { ...audit1, result: 'FAIL', note: '事实错误，退回作者' }
    for (const invalid of [
      { completed: false },
      { reviewed: false },
      { receipt: '' },
      { receipt: 'msg_done' },
      { result: 'rejected' },
      { result: undefined, outcome: 'rejected' },
      { smokeStatus: 'PASS' },
    ]) {
      expect(() => act(opt, { ...reject, ...invalid }, execute)).toThrow()
      expect(read().jobs?.audit1?.ref).toBe(audit1.ref)
    }
    const rejected = act(opt, reject, execute)
    expect(read().workflow.current).toBe(1)
    expect(read().checkStop?.audit1).toBeUndefined()
    expect(rejected).toMatchObject({
      workflow: {
        revisableRoles: ['custom:文案'],
        failure: { role: 'custom:复核', action: 'return', label: '核对事实', index: 0 },
      },
      suggestedRoles: ['custom:文案'],
      next: expect.stringContaining('custom:文案'),
    })
    const fix = dispatch('correct', 'custom:文案')
    expect(readLedger(Path(p.base), (db) => dispatch_context(db, fix.ref))).toMatchObject({
      workflowTask: { work: '提交文字', requiredSkill: 'article-editor' },
    })
    expect(() => act(opt, { ...fix, result: 'FAIL' }, execute)).toThrow(/当前业务执行节点/)
    expect(() => dispatch('tooSoon')).toThrow(/在途派工/)
    act(opt, fix, execute)
    expect(read().workflow.failure?.role).toBe('custom:复核')
    expect(read().workflow.current).toBe(1)
    act(opt, dispatch('audit2'), execute)
    expect(read().workflow.failure).toBeUndefined()
    expect(read().workflow.current).toBe(2)
    expect(() => act(opt, { action: 'finish', note: '尚未确认' }, execute)).toThrow()
    act(opt, { action: 'approve', step: 'workflow', artifact: '稿件', note: '请审阅' }, execute)
    const t = read()
    expect(t.stage).toBe('decision')
    execute({
      action: 'apply',
      orca: 'fake',
      sandbox: null,
      arg: JSON.stringify({
        op: 'answer',
        item: 1,
        event: 'revise',
        version: 1,
        rev: t.rev,
        request: t.approval.id,
        choice: 'revise',
        verified: true,
        replyRef: 'user_revise',
        note: '调整结尾',
      }),
    })
    expect(act({ ...opt, action: 'next' }, {}, execute)).toMatchObject({ suggestedRoles: ['custom:文案'] })
    expect(() => dispatch('editorial')).toThrow(/业务节点/)
    const polish = dispatch('polish', 'custom:文案')
    act(opt, polish, execute)
    expect(read().workflow.failure?.role).toBe('用户')
    expect(read().workflow.current).toBe(2)
    act(opt, { action: 'approve', step: 'workflow', artifact: '二稿', note: '请再次确认' }, execute)
    const second = read()
    execute({
      action: 'apply',
      orca: 'fake',
      sandbox: null,
      arg: JSON.stringify({
        op: 'answer',
        item: 1,
        event: 'confirm',
        version: 1,
        rev: second.rev,
        request: second.approval.id,
        choice: 'approve',
        verified: true,
        replyRef: 'user_approved',
        note: '同意',
      }),
    })
    expect(read().stage).toBe('done')
    expect(act(opt, { action: 'finish', note: '用户确认' }, execute)).toMatchObject({ stage: 'done' })
    expect(c.status).toBe('done')
    expect(String(coord.HOME)).toBe(p.base)
  },
)

it('retains the Home selection on handoff when a shared lead owns neither the global default nor a unique team', async () => {
  const { coord, p } = await scenario()
  const { publishTeam } = await import('../engine/team-scope')
  const bots = [
    { id: 'one', name: '默认负责人' },
    { id: 'two', name: '共用负责人' },
  ]
  const settings = {
    version: 1,
    settings: {
      teams: ['默认', '二组', '三组'],
      templates: ['one', 'two', 'two'].map((bot) => ({
        roles: [{ id: 'r0', name: '负责人', on: true, bot }],
      })),
    },
  }
  for (const team of [0, 1, 2])
    expect(
      publishTeam(p.db, settings, { team, confirmed: true, version: 1, revision: 0 }, bots).revision,
    ).toBe(1)
  orca.mockReturnValueOnce({ messageId: 'msg_open' })
  expect(coord.start('fake', { ...entry, entry: bots[1] }, { ...request, team: '三组' })).toMatchObject({
    sent: true,
  })
  const me = { ...owner, entry: bots[1] }
  expect(() => coord.init('fake', me, { ...init, team: '二组' })).toThrow()
  orca
    .mockReturnValueOnce({ item: { ...card, owner: { botId: 'two' } } })
    .mockReturnValueOnce({ runId: 'run_10' })
    .mockReturnValueOnce({})
  expect(coord.init('fake', me, init)).toMatchObject({ run: 'run_10' })
  expect(withDb(p.db, (db) => db.tickets()[0].teamScope?.team)).toBe('三组')
})

it('falls back to a verified question after a rename but rejects an unrelated Run, actor or destination', async () => {
  const { coord } = await scenario()
  const role = '测试工程师',
    chat = randomUUID(),
    lead = randomUUID()
  const t = { item: 4, run: 'run_4', coordinatorChat: lead, jobs: { qa: { role, target: 'new' } } }
  const q = {
    id: 'msg_job',
    run_id: t.run,
    type: 'question',
    subject: '#4 · 测试工程师 · test',
    from_handle: 'orca_session_id:' + lead,
    to_handle: 'orca_session_id:' + chat,
  }
  const attach = (messages: object[]) => {
    orca
      .mockReturnValueOnce({ bot: role, chats: [{ id: chat, title: '聊天改名' }] })
      .mockReturnValueOnce({ messages })
    return () => coord.preflight('fake', t, { op: 'attach', job: 'qa', ref: q.id, chat })
  }
  for (const patch of [
    { subject: '#41 · Other' },
    { type: 'answer' },
    { run_id: 'run_5' },
    { from_handle: 'wrong' },
    { to_handle: 'wrong' },
  ]) {
    expect(attach([{ ...q, ...patch }])).toThrow()
  }
  expect(attach([q, q])).toThrow()
  expect(attach([q])()).toEqual([role, chat])
})
