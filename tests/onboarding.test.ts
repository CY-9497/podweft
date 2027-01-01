import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { withDb, type Row } from '../engine/store'
import { publishTeam } from '../engine/team-scope'
import { nodeVersion, supportedNode } from '../host/diagnostics'
import { firstTask, onboarding, type FirstInput } from '../host/onboarding'
import { installSkills, inventory, propose } from '../host/provision'
import { library, setMount } from '../library'
import { insert, sample, sandbox, stamp } from './fixture'

const root = join('skills', 'rd-orchestrator')
const input: FirstInput = { team: 0, version: 1, revision: 1, role: 'r1', confirmed: true, language: 'en' }

async function fixture() {
  const p = sandbox()
  const bots = [
    { name: '研发总负责人', id: 'lead', paused: false },
    { name: 'Existing Architect', id: 'specialist', paused: false },
  ]
  for (const bot of bots) {
    const dir = join(p.home, '.orca', 'bots', bot.id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'bot.json'), JSON.stringify(bot))
  }
  const roles = inventory(bots).map(({ id, name }, i) => ({
    id,
    name,
    on: true,
    bot: bots[i]?.id ?? '',
    group: 'test',
    icon: '',
    duty: '',
    skills: [i === 0 ? 'rd-orchestrator' : 'context-manager'],
  }))
  const team = { roles, starter: true }
  const config = { version: 1, settings: { teams: ['Podweft'], templates: [team] } }
  const storage = {
    get: async (k: string) => (k === 'configuration' ? config : undefined),
    set: vi.fn(),
    delete: vi.fn(),
  }
  const send = vi.fn(async (..._args: string[]) => ({ messageId: 'msg_test' }))
  const run = async (...args: string[]) => {
    if (args[0] === 'bot') return { bots }
    if (args[0] === 'status') return { app: { running: true }, runtime: { appVersion: '1.4.324' } }
    return send(...args)
  }
  const preview = () => onboarding(p, storage, run, root)
  const start = (change: Partial<FirstInput> = {}) =>
    firstTask(p, storage, run, { ...input, ...change }, root)
  const result = await installSkills({
    team,
    bots,
    api: library(p.home, storage),
    mount: (m) => setMount(p.home, m),
    confirmed: true,
  })
  expect(result).toMatchObject({ failed: [], linked: 2 })
  const publish = () => publishTeam(p.db, config, { version: 1, team: 0, revision: 0, confirmed: true }, bots)
  return { p, bots, preview, send, publish, start, run, storage }
}

it('checks external Node >= 22.16 and keeps offline diagnostics read-only', async () => {
  expect(['v22.15.9', '22.16.0', 'v23.0.0', 'v21.99.1', 'bad'].map(supportedNode)).toEqual([
    false,
    true,
    true,
    false,
    false,
  ])
  expect(await nodeVersion('')).toBe('')
  const p = sandbox(false)
  const run = vi.fn().mockRejectedValue(Error('offline'))
  const storage = { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
  const info = await onboarding(p, storage, run, root)
  expect(JSON.parse(JSON.stringify(info))).toStrictEqual(info)
  expect(info.readiness).toMatchObject({
    cli: false,
    ledger: 'missing',
    canStart: false,
    parity: { skill: 'missing', scripts: 'missing' },
  })
  expect(existsSync(p.db)).toBe(false)
  expect(storage.set).not.toHaveBeenCalled()
  expect(run.mock.calls).toEqual([['bot', 'list']])
})

it('preserves an existing specialist alias when proposing missing Bots', async () => {
  const { preview, run, storage, send } = await fixture()
  const rows = (await preview()).rows
  expect(rows[1]).toMatchObject({ state: 'ready', name: '架构师', bot: 'specialist' })
  const missing = rows.filter((r) => r.state === 'missing').map((r) => r.id)
  expect(await propose(run, storage, { host: 'lead', confirmed: true, missing })).toEqual({ sent: 6 })
  expect(send.mock.calls[0].at(-1)).not.toContain('--name "架构师"')
})

it('requires consent, current published role links, active Bots and matching scripts', async () => {
  const { preview, start, bots, send, p, publish } = await fixture()
  expect((await preview()).readiness).toMatchObject({ published: false, canStart: false })
  await expect(start({ confirmed: false as true })).rejects.toThrow('confirmation')
  expect(await start()).toEqual({ sent: false })
  publish()
  for (const invalid of [{ role: 'r0' }, { role: 'r4' }, { team: 1 }, { revision: 0 }, { version: 3 }])
    expect(await start(invalid)).toEqual({ sent: false })
  bots[1].paused = true
  expect(await start()).toEqual({ sent: false })
  bots[1].paused = false
  writeFileSync(join(p.home, '.agents', root, 'scripts', 'engine.cjs'), 'custom')
  expect((await preview()).readiness.parity.scripts).toBe('different')
  expect(await start()).toEqual({ sent: false })
  expect(send).not.toHaveBeenCalled()
})

it('reserves once without a project and never treats a synthetic release as a verified reply', async () => {
  const { preview, start, publish, send, p } = await fixture()
  publish()
  expect((await preview()).readiness).toMatchObject({
    projects: 0,
    leadLinked: true,
    published: true,
    specialists: ['r1'],
    canStart: true,
  })
  expect(send).not.toHaveBeenCalled()
  await Promise.all([start(), start()])
  expect(send).toHaveBeenCalledTimes(1)
  const args = send.mock.calls[0]
  expect(args.slice(0, 6)).toEqual(['orchestration', 'send', '--to', 'bot:lead', '--chat', 'new'])
  const spec = JSON.parse(args.at(-1)!.split('\n')[2])
  expect(spec).toMatchObject({ nonProject: true, team: 'Podweft', mode: 'report', workType: 'research' })
  expect(args.at(-1)).toContain('"role":"架构师"')
  const status = async () => (await preview()).readiness.first
  insert(p, sample(1, { title: spec.title, intakeId: 'elsewhere' }))
  expect(await status()).toEqual({ delivery: 'sent', team: 'Podweft' })
  insert(p, sample(2, { intakeId: spec.intakeId, teamScope: { team: spec.team, revision: 1 } }))
  const add = (event: Row) =>
    withDb(
      p.db,
      (db) =>
        db.run(
          'INSERT INTO events VALUES(?,?,?,?)',
          JSON.stringify(event),
          2,
          stamp,
          JSON.stringify({ ...event, job: 'job' }),
        ),
      'write',
    )
  add({ op: 'reserve', role: '架构师' })
  expect(await status()).toMatchObject({ item: 2, assigned: false, received: false })
  add({ op: 'attach', ref: 'msg_1' })
  add({ op: 'release', ref: 'other', confirmed: true, completed: true })
  expect(await status()).toMatchObject({ assigned: true, received: false })
  add({ op: 'release', ref: 'msg_1', confirmed: true, completed: true })
  expect(await status()).toMatchObject({ assigned: true, received: false })
  expect(await start()).toEqual({ sent: false })
  expect(send).toHaveBeenCalledTimes(1)
})

it('does not automatically or manually retry an uncertain delivery', async () => {
  const { start, send, preview, publish } = await fixture()
  publish()
  send.mockRejectedValueOnce(Error('timeout'))
  expect(await start()).toEqual({ sent: false })
  expect((await preview()).readiness.first).toEqual({ delivery: 'uncertain', team: 'Podweft' })
  expect(await start()).toEqual({ sent: false })
  expect(send).toHaveBeenCalledTimes(1)
})

it('preserves the uncertain first delivery when an older ledger is read-only', async () => {
  const { p, start, send, publish, preview } = await fixture()
  publish()
  send.mockRejectedValueOnce(Error('timeout'))
  await start()
  withDb(p.db, (db) => db.db.exec('ALTER TABLE native DROP COLUMN version'), 'write')
  expect((await preview()).readiness).toMatchObject({
    ledger: 'unknown',
    first: { delivery: 'uncertain', team: 'Podweft' },
    canStart: false,
  })
  expect(await start()).toEqual({ sent: false })
  expect(send).toHaveBeenCalledTimes(1)
})
it.each(['研发总负责人', 'Delivery lead'])(
  'takes a request from %s through real coord init, assignment, verified reply and native finish',
  async (name) => {
    const { p, bots, start, send, publish, preview } = await fixture()
    bots[0].name = name
    writeFileSync(join(p.home, '.orca', 'bots', 'lead', 'bot.json'), JSON.stringify(bots[0]))
    publish()
    expect(await start()).toEqual({ sent: true })
    const body = send.mock.calls[0].at(-1)!
    const spec = JSON.parse(body.split('\n')[2])
    const assignment = JSON.parse(body.split('\n').at(-1)!)
    const lead = randomUUID(),
      chat = randomUUID()
    const item = {
      number: 7,
      title: spec.title,
      chat: { id: lead },
      owner: { botId: 'lead' },
      updatedAt: Date.now(),
      version: 1,
      status: 'planned',
    }
    const reply = {
      id: 'msg_answer',
      run_id: 'run_7',
      type: 'answer',
      thread_id: 'msg_question',
      from_handle: 'orca_session_id:' + chat,
      to_handle: 'orca_session_id:' + lead,
      delivered_at: stamp,
      body: '17 + 25 = 42',
    }
    let subject = '',
      mail: Row[] = [reply]
    vi.resetModules()
    const { Path, stdin } = await import('../scheduler/runtime')
    const host = await import('../host/cli')
    const home = vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
    const input = vi.spyOn(stdin, 'read').mockReturnValue(JSON.stringify(spec))
    const mock = vi.spyOn(host, 'runOrcaSync').mockImplementation((_exe, args): Row => {
      const value = (key: string) => args[args.indexOf(key) + 1]
      const sub = args.slice(0, 2).join(' ')
      if (sub === 'bot list') return { bots }
      if (sub === 'bot chats') {
        const key = args.includes('--bot') ? value('--bot') : bots[0].id
        const bot = bots.find((b) => b.id === key || b.name === key)?.name
        if (!bot) throw Error('wrong bot')
        return {
          bot,
          chats:
            bot === bots[0].name
              ? [{ id: lead, home: false, self: true }]
              : [{ id: chat, home: false, title: subject }],
        }
      }
      if (sub === 'bot item') {
        if (args[2] === 'set') {
          expect(value('--expected-version')).toBe(String(item.version))
          item.status = value('--status')
          item.version++
        } else expect(['show', 'add']).toContain(args[2])
        return { item: { ...item } }
      }
      if (sub === 'orchestration run-create') return { runId: 'run_7' }
      if (sub === 'orchestration inbox') return { messages: mail }
      if (sub === 'orchestration send') {
        expect(value('--to')).toBe('bot:' + bots[1].name)
        expect(value('--run')).toBe('run_7')
        subject = bots[0].name + '：' + value('--subject')
        return { messageId: 'msg_question' }
      }
      throw Error('unexpected mock Orca call ' + sub)
    })
    try {
      const coord = await import('../scheduler/coord')
      const { run } = await import('../scheduler/actions')
      const { execute } = await import('../scheduler/rd')
      expect(String(coord.HOME)).toBe(p.base)
      const init = () => coord.main({ action: 'init', orca: 'fake' })
      const act = (action: string, fields: Row) =>
        run({ action: 'act', arg: '7', orca: 'fake' }, { action, ...fields }, execute)
      input.mockReturnValueOnce(JSON.stringify({ ...spec, mode: 'delivery' }))
      expect(init).toThrow('首次')
      expect(init()).toMatchObject({ item: 7, run: 'run_7' })
      expect(init()).toMatchObject({ duplicate: true, item: 7 })
      expect(act('plan', { note: 'Only the addition' })).toMatchObject({ stage: 'plan' })
      expect(() => act('finish', { note: 'premature' })).toThrow()
      expect(() => act('dispatch', { ...assignment, job: 'other', note: 'substitute' })).toThrow('首次')
      expect(act('dispatch', { ...assignment, note: 'Add 17 and 25, showing the addition.' })).toMatchObject({
        delivery: { attached: true, ref: 'msg_question', chat },
      })
      const review = {
        job: assignment.job,
        ref: 'msg_question',
        receipt: reply.id,
        confirmed: true,
        completed: true,
        reviewed: true,
        note: reply.body,
      }
      for (const mismatch of [
        { thread_id: 'msg_other' },
        { run_id: 'run_other' },
        { from_handle: 'other' },
        { type: 'status' },
        { body: '' },
      ]) {
        mail = [{ ...reply, ...mismatch }]
        expect(() => act('review', review)).toThrow('回执')
      }
      // 1.4.324 omits reply_to/aboutRequest in the full CLI projection.
      mail =
        name === 'Delivery lead'
          ? [
              {
                ...reply,
                type: 'status',
                to_handle: 'run:' + reply.run_id,
                payload: JSON.stringify({
                  requestId: reply.thread_id,
                  botAnswer: { from: 'Existing Architect', answers: 'your question' },
                }),
              },
            ]
          : [reply]
      const originalMail = mail
      mail = [...originalMail, ...originalMail]
      expect(() => act('review', review)).toThrow('回执')
      mail = originalMail.map((m) => ({ ...m, delivered_at: null, read: 0 }))
      expect(() => act('review', review)).toThrow('回执')
      mail = originalMail
      item.status = 'paused'
      expect(() => act('review', review)).toThrow('回执')
      item.status = 'in-progress'
      expect(() => act('review', { ...review, reviewed: false })).toThrow('回执')
      expect((await preview()).readiness.first).toMatchObject({ assigned: true, received: false })
      expect(act('review', review)).toMatchObject({ stage: 'done', next: 'finish' })
      expect((await preview()).readiness.first).toMatchObject({
        assigned: true,
        received: true,
        closed: false,
      })
      expect(act('finish', { note: reply.body })).toMatchObject({ stage: 'done' })
      expect(act('finish', { note: reply.body })).toMatchObject({ stage: 'done' })
      expect(item.version).toBe(3)
      expect(item.status).toBe('done')
      expect(() => act('dispatch', { ...assignment, job: 'again', note: 'again' })).toThrow()
      expect((await preview()).readiness.first).toMatchObject({ item: 7, received: true, closed: true })
      expect(await start()).toEqual({ sent: false })
      for (const key of ['bot item add', 'orchestration run-create', 'orchestration send'])
        expect(mock.mock.calls.filter(([, args]) => args.join(' ').startsWith(key))).toHaveLength(1)
    } finally {
      mock.mockRestore()
      home.mockRestore()
      input.mockRestore()
    }
  },
  15000,
)

it('checks the confirmed team revision before init and never grants the shortcut by job name', async () => {
  const { p, publish, start, send, storage, bots } = await fixture()
  publish()
  expect(await start()).toEqual({ sent: true })
  const spec = JSON.parse(send.mock.calls[0].at(-1)!.split('\n')[2])
  const saved = await storage.get('configuration')
  const current = publishTeam(p.db, saved, { team: 0, version: 1, revision: 1, confirmed: true }, bots)
  expect(current.revision).toBe(2)
  const { Connection } = await import('../scheduler/runtime')
  const { checkFirstInput, bindFirst } = await import('../scheduler/first-task')
  const { fresh } = await import('../scheduler/task-card')
  const db = new Connection(p.db)
  try {
    expect(() => checkFirstInput(db, spec, current.scope)).toThrow('绑定')
    const task = fresh({ ...spec, item: 1 }, stamp)
    task.intakeId = 'another-request'
    bindFirst(db, task)
    expect(task.firstHandoff).toBeUndefined()
  } finally {
    db.finish(false)
  }
})

it('uses the selected existing organization instead of inventing an unbound starter team', async () => {
  const { p, preview, bots, storage, publish, start, send } = await fixture()
  const saved = (await storage.get('configuration'))!
  const team = saved.settings.templates[0]
  team.starter = false
  bots[0].name = 'Delivery Lead'
  writeFileSync(join(p.home, '.orca', 'bots', 'lead', 'bot.json'), JSON.stringify(bots[0]))
  Object.assign(team.roles[0], { name: '产品负责人', roleKey: '研发总负责人' })
  expect(publish().error).toBeUndefined()
  const s = await preview()
  expect(s.rows[0]).toMatchObject({ state: 'ready', bot: 'lead', label: '产品负责人' })
  expect(s.readiness).toMatchObject({ index: 0, published: true, canStart: true })
  expect(await start()).toEqual({ sent: true })
  expect(send.mock.calls[0]).toContain('bot:lead')
})

it('reserves one first handoff per published team without replacing legacy progress', async () => {
  const { p, bots, publish, start, storage, preview, send, run } = await fixture()
  publish()
  expect(await start()).toEqual({ sent: true })
  const saved = await storage.get('configuration')
  const b = structuredClone(saved!.settings.templates[0])
  saved!.settings.teams.push('B')
  saved!.settings.templates.push(b)
  expect(publishTeam(p.db, saved, { team: 1, version: 1, revision: 0, confirmed: true }, bots).revision).toBe(
    1,
  )
  const other = { ...storage, get: async (k: string) => (k === 'selectedTeam' ? 1 : storage.get(k)) }
  const second = () => firstTask(p, other, run, { ...input, team: 1 }, root)
  expect((await Promise.all([second(), second()])).filter((r) => r.sent)).toHaveLength(1)
  expect(send).toHaveBeenCalledTimes(2)
  expect((await preview()).readiness.first?.team).toBe('Podweft')
  expect((await onboarding(p, other, run, root)).readiness.first?.team).toBe('B')
  expect(await start()).toEqual({ sent: false })
})
