import { afterEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { sandbox, stamp, insert } from './fixture'
import { withDb } from '../engine/store'

// Intercept at the process boundary so CLI discovery, envelope validation,
// dispatch, attachment and receipt persistence all run as shipped.
const spawn = vi.hoisted(() => vi.fn<(file: string, args: string[]) => object>())
vi.mock('node:child_process', () => ({ spawnSync: spawn, execFile: vi.fn() }))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  spawn.mockReset()
  vi.resetModules()
})

it.each(['ok', 'reply timeout', 'send timeout'] as const)(
  'simulates Darwin lead → QA → original thread with %s acknowledgement',
  async (outcome) => {
    const p = sandbox()
    const bundle = join(p.home, '应用 程序', 'Orca.app', 'Contents').replaceAll('\\', '/')
    const cli = bundle + '/Resources/bin/orca'
    mkdirSync(dirname(cli), { recursive: true })
    writeFileSync(cli, 'test placeholder')
    // Only the test worker sees the synthetic platform. No real CLI, profile or Bot.
    vi.stubGlobal(
      'process',
      Object.create(process, {
        platform: { value: 'darwin' },
        execPath: { value: bundle + '/MacOS/Orca' },
        env: { value: { ORCA_USER_DATA_PATH: p.cache } },
        resourcesPath: { value: undefined },
      }),
    )
    const { Path } = await import('../scheduler/paths')
    vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
    const { execute, fresh, dispatch_context } = await import('../scheduler/rd')
    const { run } = await import('../scheduler/actions')
    const { readLedger } = await import('../scheduler/actions-ledger')
    const { HOME } = await import('../scheduler/coord')
    expect(String(HOME)).toBe(p.base)
    const qa = '测试工程师',
      lead = '研发总负责人',
      leadChat = randomUUID(),
      qaChat = randomUUID()
    const card = {
      number: 7,
      title: 'Mac 验收',
      version: 1,
      chat: { id: leadChat },
      status: 'in-progress',
      owner: { botId: 'lead' },
      updatedAt: Date.now(),
    }
    const bots = [
      { id: 'lead', name: lead },
      { id: 'qa', name: qa },
    ]
    const ticket = fresh({ item: 7, project: 'demo', title: card.title, criteria: ['menu'] }, stamp)
    insert(p, {
      ...ticket,
      stage: 'test',
      candidate: 'v1',
      mode: 'report',
      run: 'run_mac',
      coordinatorChat: leadChat,
      tester: qa,
      cases: { C1: { ac: 'menu', action: '打开菜单', via: 'ui', expect: '显示菜单' } },
    })
    const read = () => withDb(p.db, (db) => db.tickets()[0])
    const receipt = {
      results: { C1: { via: 'ui', status: 'PASS', actual: '已显示', evidence: '模拟界面' } },
      temporary: 'removed',
    }
    let actor = leadChat,
      title = '',
      bodyFile = '',
      body = ''
    const replies: string[][] = [],
      sends: string[][] = []
    let durable = false
    const ok = (result: object) => ({ status: 0, stdout: JSON.stringify({ ok: true, result }) })
    spawn.mockImplementation((file, args) => {
      if (file !== cli) throw Error('unexpected executable')
      const option = (key: string) => args[args.indexOf(key) + 1]
      const cmd = args.slice(0, 2).join(' ')
      if (cmd === 'bot list') return ok({ bots })
      if (cmd === 'bot chats') {
        if (args[2] === 'open') return ok({ opened: true })
        const bot = bots.find((b) => [b.name, b.id].includes(option('--bot')))?.name
        if (bot === lead) return ok({ bot, chats: [{ id: leadChat, self: actor === leadChat }] })
        if (bot === qa) return ok({ bot, chats: [{ id: qaChat, self: actor === qaChat, title }] })
      }
      if (cmd === 'bot item' && args[2] === 'show') return ok({ item: card })
      if (cmd === 'bot item' && args[2] === 'list') return ok({ botName: lead, botId: 'lead', items: [card] })
      if (cmd === 'orchestration send') {
        sends.push(args)
        title = option('--subject')
        bodyFile = option('--body-file')
        body = readFileSync(bodyFile, 'utf8')
        if (outcome === 'send timeout') return { status: null, error: Error('timeout') }
        return ok({ messageId: 'msg_mac' })
      }
      if (cmd === 'orchestration reply') {
        replies.push(args)
        durable = !!read().jobs?.qa.receipt
        return outcome === 'ok' ? ok({ messageId: 'msg_ack' }) : { status: null, error: Error('timeout') }
      }
      throw Error('unexpected command ' + cmd)
    })
    const act = { action: 'act', arg: '7', orca: null }
    const dispatch = () =>
      run(act, { action: 'dispatch', job: 'qa', role: qa, note: '验证菜单', chat: 'new' }, execute)
    const dispatched = dispatch()
    if (outcome === 'send timeout') {
      expect(dispatched).toMatchObject({ delivery: { pending: expect.stringContaining('禁止重发') } })
      expect(() => dispatch()).toThrow(/在途/)
      expect(sends).toHaveLength(1)
      expect(read().jobs?.qa.ref).toBe('')
      expect(existsSync(bodyFile)).toBe(false)
      expect(replies).toHaveLength(0)
      return
    }
    expect(dispatched).toMatchObject({ delivery: { attached: true, ref: 'msg_mac', chat: qaChat } })
    expect(sends).toHaveLength(1)
    expect(sends[0].slice(0, 10)).toEqual([
      'orchestration',
      'send',
      '--run',
      'run_mac',
      '--type',
      'question',
      '--to',
      'bot:' + qa,
      '--chat',
      'new',
    ])
    expect(body).toContain('验证菜单')
    expect(body).not.toMatch(/PowerShell|New-TemporaryFile/)
    expect(existsSync(bodyFile)).toBe(false)
    const context = readLedger(Path(p.base), (db) => dispatch_context(db, 'msg_mac'))
    expect(context.resultCommand).toContain('"$rd" test-results')
    const submit = () =>
      execute({
        action: 'test-results',
        arg: 'msg_mac',
        orca: null,
        sandbox: null,
        precheck: false,
        inputText: JSON.stringify(receipt),
      })
    expect(submit).toThrow(/原岗位子会话/)
    actor = qaChat
    for (let i = 0; i < 2; i++)
      expect(submit()).toMatchObject({
        registered: true,
        continuation: { state: outcome === 'ok' ? 'notified' : 'unknown' },
      })
    expect(durable).toBe(true)
    expect(replies).toHaveLength(1)
    expect(replies[0].slice(0, 6)).toEqual(['orchestration', 'reply', '--id', 'msg_mac', '--run', 'run_mac'])
    expect(read().jobs?.qa).toMatchObject({ receipt, notice: { from: qaChat, to: leadChat } })
    expect(
      spawn.mock.calls.every(
        ([file, args]) => file === cli && args.slice(-3).join(' ') === '--environment local --json',
      ),
    ).toBe(true)
    const { inspectNotification } = await import('../scheduler/notices')
    const mail = {
      id: 'msg_ack',
      run_id: 'run_mac',
      thread_id: 'msg_mac',
      type: 'answer',
      delivered_at: stamp,
      from_handle: 'orca_session_id:' + qaChat,
      to_handle: 'orca_session_id:' + leadChat,
      body: replies[0][replies[0].indexOf('--body') + 1],
    }
    for (const wrong of [
      { thread_id: 'other' },
      { run_id: 'other' },
      { to_handle: 'orca_session_id:home' },
    ]) {
      expect(inspectNotification(p.db, 7, 'qa', [{ ...mail, ...wrong }])).toBe(false)
    }
    expect(inspectNotification(p.db, 7, 'qa', [mail])).toBe(true)
    expect(read().jobs?.qa.notice.state).toBe('delivered')
    actor = leadChat
    run(
      act,
      { action: 'review', job: 'qa', ref: 'msg_mac', confirmed: true, completed: true, note: '核对登记结果' },
      execute,
    )
    expect(read().caseReport.results).toEqual(receipt.results)
    expect(read().jobs).toEqual({})
    expect(sends).toHaveLength(1)
    expect(replies).toHaveLength(1)
  },
)
