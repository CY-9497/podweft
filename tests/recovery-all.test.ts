import { afterEach, expect, it, vi } from 'vitest'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { withDb } from '../engine/store'
import { insert, sample, sandbox } from './fixture'
import { inspect_all, transition } from '../scheduler/recover_all'

const fake = vi.hoisted(() => ({ base: '', identity: vi.fn(), cli: vi.fn() }))
vi.mock('../scheduler/coord-host', () => ({
  get HOME() {
    return fake.base
  },
  MANAGER: '研发总负责人',
  identity: fake.identity,
  cli: fake.cli,
}))

const home = { id: 'home', home: true }
const chat = { id: 'coordinator', home: false }
const live = () => new Set([home.id, chat.id])
const files = new Set<string>()
afterEach(() => {
  for (const path of files) if (existsSync(path)) unlinkSync(path)
  files.clear()
  vi.resetAllMocks()
})

function scenario() {
  const p = sandbox()
  fake.base = p.base
  fake.identity.mockImplementation(() => [home, live()])
  const owner = { botId: 'lead' }
  const card = {
    number: 1,
    title: 'Sample',
    status: 'in_progress',
    version: 3,
    owner,
    chat: { id: chat.id },
    assignee: { ...owner, kind: 'bot' },
  }
  const cards = [card]
  withDb(
    p.db,
    (db) => {
      const t = sample(1, { run: 'run_1', coordinatorChat: chat.id, nativeVersion: 3 })
      db.run('INSERT INTO tickets VALUES(?,?)', t.item, JSON.stringify(t))
      db.run("INSERT INTO config VALUES('bot','lead')")
    },
    'write',
  )
  const send = vi.fn((): unknown => ({ messageId: 'msg_abc' }))
  fake.cli.mockImplementation((_exe: null, ...args: string[]) => {
    if (args[1] === 'chats') return { chats: [home, chat] }
    if (args[2] === 'list') return { botName: '研发总负责人', botId: 'lead', items: cards }
    if (args[2] === 'show') return { item: card }
    if (args[1] === 'run-show') return { run: { id: 'run_1' } }
    if (args[1] === 'send') {
      files.add(String(args[args.indexOf('--body-file') + 1]))
      return send()
    }
    throw Error('unexpected host command')
  })
  const inspect = (notify = true) => inspect_all(null, notify)
  const record = () =>
    withDb(p.db, (db) => db.one("SELECT data FROM config WHERE name='recovery-notice:1'")?.data)
  return { p, inspect, cards, card, send, record }
}

it('scans once per item across the ledger and native inventory, leaving held and orphaned cards untouched', () => {
  const { p, cards, card, inspect, send, record } = scenario()
  insert(p, sample(2, { stage: 'paused' }), sample(3, { stage: 'done' }))
  cards.push({ ...card, number: 2 }, { ...card, number: 3, status: 'done' }, { ...card, number: 4 })
  expect(inspect(false)).toMatchObject({
    counts: { inspect: 1, hold: 1, review: 1 },
    closed: 1,
    items: [
      { item: 1, status: 'inspect' },
      { item: 2, status: 'hold' },
      { item: 4, status: 'review' },
    ],
  })
  expect(send).not.toHaveBeenCalled()
  expect(record()).toBeUndefined()
})

it('binds recovery to the original chat, Run and message, reporting only after takeover and Home confirmation', () => {
  const { inspect, send } = scenario()
  const { notice } = inspect().items[0]
  const command = fake.cli.mock.calls.find((args) => args[2] === 'send')!
  expect(command.slice(1, 7)).toEqual([
    'orchestration',
    'send',
    '--to',
    'bot:研发总负责人',
    '--chat',
    chat.id,
  ])
  expect(existsSync([...files][0])).toBe(false)
  expect(inspect().items[0]).toMatchObject({ status: 'notified', notice })
  const args = { orca: null, item: 1, notice, message: 'msg_abc' }
  const take = () => transition({ ...args, action: 'take' })
  expect(take).toThrow('非本次恢复所属聊天')
  fake.identity.mockImplementation(() => [chat, live()])
  expect(() => transition({ ...args, action: 'take', message: 'msg_wrong' })).toThrow('真实消息')
  expect(take()).toMatchObject({ status: 'checking' })
  expect(take).toThrow('已领取')
  expect(() => transition({ ...args, action: 'finish', outcome: 'continued' })).toThrow('缺少续办进度')
  expect(() => transition({ ...args, action: 'finish', outcome: 'running' })).toThrow('缺少在途')
  expect(transition({ ...args, action: 'finish', outcome: 'waiting' })).toMatchObject({ status: 'reported' })
  fake.identity.mockImplementation(() => [home, live()])
  expect(inspect().pendingReports).toMatchObject([
    { item: 1, notice, message: args.message, outcome: 'waiting' },
  ])
  const resolve = () => transition({ ...args, action: 'resolve', proof: 'settled' })
  expect(resolve).toThrow('确认上轮报告')
  transition({ ...args, action: 'confirm' })
  expect(inspect().pendingReports).toEqual([])
  expect(send).toHaveBeenCalledTimes(1)
  expect(resolve()).toMatchObject({ status: 'resolved' })
})

it('claims first, keeps the original body after an uncertain send and never replays on a rescan', () => {
  const { inspect, send, record } = scenario()
  let claimed: unknown
  send.mockImplementation(() => {
    claimed = JSON.parse(record())
    throw Error('timeout')
  })
  const { notice } = inspect().items[0]
  expect(claimed).toMatchObject({ status: 'verify', notice })
  expect(readFileSync([...files][0], 'utf8')).toContain('notice=' + notice)
  expect(inspect().items[0]).toMatchObject({ status: 'verify', notice })
  expect(send).toHaveBeenCalledTimes(1)
})

it('never reuses an expired notice or sends to a reassigned or Home chat', () => {
  const { p, inspect, card, send } = scenario()
  card.chat.id = home.id
  expect(inspect().items[0].status).toBe('review')
  expect(send).not.toHaveBeenCalled()
  card.chat.id = chat.id
  const { notice } = inspect().items[0]
  withDb(p.db, (db) => db.run("UPDATE tickets SET data=json_set(data,'$.rev',2) WHERE id=1"), 'write')
  expect(inspect().items[0]).toMatchObject({ status: 'review', notice })
  fake.identity.mockImplementation(() => [chat, live()])
  expect(() => transition({ action: 'take', orca: null, item: 1, notice, message: 'msg_abc' })).toThrow(
    '投递后状态变化',
  )
  expect(send).toHaveBeenCalledTimes(1)
})

it('does not let recovery report an owner closure as verified acceptance', () => {
  const { p, inspect } = scenario()
  const { notice } = inspect().items[0]
  fake.identity.mockImplementation(() => [chat, live()])
  const args = { item: 1, notice, orca: null, message: 'msg_abc' }
  expect(transition({ ...args, action: 'take' })).toMatchObject({ status: 'checking' })
  withDb(
    p.db,
    (db) =>
      db.run(
        "UPDATE tickets SET data=json_set(data,'$.stage','done','$.externalClosure',json('true')) WHERE id=1",
      ),
    'write',
  )
  expect(() => transition({ ...args, action: 'finish', outcome: 'done' })).toThrow('尚未完成验收')
  expect(inspect(false).items[0]).toMatchObject({ status: 'review', noticeStatus: 'checking' })
})

it('stops at duplicate inventory entries without starting delivery', () => {
  const { cards, card, inspect, send, record } = scenario()
  cards.push(card)
  expect(() => inspect()).toThrow('重复或无效事项')
  expect(send).not.toHaveBeenCalled()
  expect(record()).toBeUndefined()
})

it('isolates same-number recovery across entry bots through notification, takeover and confirmation', () => {
  const { p, card, inspect, record } = scenario()
  const entry = { id: 'mobile', name: 'Mobile lead' }
  const scope = { team: 'Mobile', revision: 1, bots: { 研发总负责人: entry } }
  withDb(p.db, (db) => db.put('podweft:bindings:Mobile', scope), 'write')
  insert(p, {
    ...sample(2, { run: 'run_1', coordinatorChat: chat.id, nativeVersion: 3 }),
    teamScope: scope,
    nativeOwner: entry.id,
    nativeNumber: 1,
  })
  expect(inspect(false).items.map((t) => t.item)).toEqual([1])
  const original = fake.cli.getMockImplementation()!
  const other = { ...card, owner: { botId: entry.id }, assignee: { kind: 'bot', botId: entry.id } }
  fake.cli.mockImplementation((exe, ...args) => {
    if (args[2] === 'list') return { botName: entry.name, botId: entry.id, items: [other] }
    if (args[2] === 'show') {
      expect(args[3]).toBe(1)
      return { item: other }
    }
    return original(exe, ...args)
  })
  const as = (actor: typeof chat) => fake.identity.mockImplementation(() => [{ ...actor, entry }, live()])
  as(home)
  expect(inspect(false).items).toMatchObject([{ item: 2, status: 'inspect' }])
  const { notice } = inspect().items[0]
  expect(notice).toBeTruthy()
  expect(fake.cli.mock.calls.find((args) => args[2] === 'send')).toContain('bot:mobile')
  expect(record()).toBeUndefined()
  const args = { orca: null, item: 2, notice, message: 'msg_abc' }
  as(chat)
  expect(transition({ ...args, action: 'take' }).status).toBe('checking')
  expect(transition({ ...args, action: 'finish', outcome: 'waiting' }).status).toBe('reported')
  fake.identity.mockImplementation(() => [{ ...home, entry: { id: 'lead', name: '研发总负责人' } }, live()])
  expect(() => transition({ ...args, action: 'confirm' })).toThrow(/入口/)
  as(home)
  expect(transition({ ...args, action: 'confirm' }).status).toBe('reported')
})
