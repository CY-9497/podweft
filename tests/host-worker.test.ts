import { afterEach, expect, it, vi } from 'vitest'
import {
  copyFileSync,
  cpSync,
  unlinkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import type { Host } from '../host/types'
// An extensionless import would resolve to the previously built worker.mjs.
import { deactivate, start } from '../worker.js'
import { locations, withDb } from '../engine/store'
import { tempHome, sandbox, sample, insert } from './fixture'

function worker(extra: Partial<Host> = {}) {
  const paths = sandbox(false)
  const handlers = new Map<string, (payload: unknown) => unknown>()
  const post = vi.fn(),
    cli = vi.fn(),
    storage = { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
  start(
    {
      panels: { handle: (id, fn) => handlers.set(id, fn), post },
      commands: { register() {} },
      storage,
      log: vi.fn(),
      ...extra,
    },
    paths,
    cli,
  )
  const request = async (name: string, payload: unknown = {}) => handlers.get('pw.' + name)?.(payload)
  return { paths, post, cli, request, storage }
}

afterEach(() => {
  deactivate()
  vi.useRealTimers()
})

const skill = join('skills', 'rd-orchestrator')

it('uses the native home path even when Windows supplies an 8.3 alias', () => {
  const { home } = sandbox(false)
  const raw = tempHome(home)
  expect(locations(raw).home).toBe(realpathSync.native(home))
  expect(locations(raw).base).toBe(join(realpathSync.native(home), '.orca-rd'))
})
it('reports failed board reads without exposing private values or treating old files as missing', async () => {
  const { paths, request, cli } = worker()
  await request('initialize')
  withDb(paths.db, (db) => db.db.exec("INSERT INTO tickets VALUES(1, 'private record')"), 'write')
  await expect(request('list')).rejects.toThrow(/安装检查/)
  withDb(
    paths.db,
    (db) => db.db.exec('PRAGMA user_version=812; ALTER TABLE tickets RENAME TO private_table'),
    'write',
  )
  expect(await request('list')).toEqual({
    cards: [],
    schema: { status: 'incompatible', issues: ['tickets'], userVersion: 812 },
  })
  expect(cli).not.toHaveBeenCalled()
})

it('compares the scheduler without returning local text or reading unrelated settings', async () => {
  const { paths, request, storage, cli } = worker()
  const target = join(paths.home, '.agents', skill)
  expect(await request('diagnostics')).toMatchObject({
    skill: 'missing',
    scripts: 'missing',
    references: 'missing',
  })
  mkdirSync(join(target, 'scripts'), { recursive: true })
  const text = readFileSync(join(skill, 'SKILL.md'), 'utf8')
  writeFileSync(join(target, 'SKILL.md'), text.replace(/\r?\n/g, '\r\n'))
  for (const name of readdirSync(join(skill, 'scripts')))
    copyFileSync(join(skill, 'scripts', name), join(target, 'scripts', name))
  expect(await request('diagnostics')).toMatchObject({
    skill: 'match',
    scripts: 'match',
    references: 'missing',
  })
  const custom = text + '\nprivate instructions'
  writeFileSync(join(target, 'SKILL.md'), custom)
  expect(await request('diagnostics')).toMatchObject({
    skill: 'different',
    scripts: 'match',
    references: 'missing',
  })
  writeFileSync(join(target, 'scripts', 'engine.cjs'), 'private code')
  expect(await request('diagnostics')).toMatchObject({
    skill: 'different',
    scripts: 'different',
    references: 'missing',
    versions: { skill: { custom: 1 }, scripts: { conflict: 1 } },
  })
  expect(readFileSync(join(target, 'SKILL.md'), 'utf8')).toBe(custom)
  expect(readFileSync(join(target, 'scripts', 'engine.cjs'), 'utf8')).toBe('private code')
  expect(new Set(storage.get.mock.calls.map(([key]) => key))).toEqual(
    new Set(['rd-orchestrator.pending', 'rd-orchestrator.installed', 'skill.rd-orchestrator']),
  )
  for (const call of [cli, storage.set, storage.delete]) expect(call).not.toHaveBeenCalled()
})

it('resumes one authorized upgrade after a worker restart, with no calls to Bots', async () => {
  const data = new Map<string, unknown>()
  const storage = {
    async get(k: string) {
      return data.get(k)
    },
    async set(k: string, v: unknown) {
      data.set(k, v)
    },
    async delete(k: string) {
      data.delete(k)
    },
  }
  const { paths, request } = worker({ storage })
  await request('initialize')
  const target = join(paths.home, '.agents', skill)
  cpSync(skill, target, { recursive: true })
  const missing = join(target, 'references', 'actions.md')
  unlinkSync(missing)
  insert(paths, sample(1, { jobs: { qa: { role: 'QA' } } }))
  const { rev } = (await request('schedulerPreview')) as { rev: string }
  expect(await request('schedulerApply', { rev, confirmed: true, defer: true })).toBe('queued')
  deactivate()
  withDb(
    paths.db,
    (db) => db.run('UPDATE tickets SET data=? WHERE id=1', JSON.stringify(sample(1, { stage: 'done' }))),
    'write',
  )
  const cli = vi.fn(),
    post = vi.fn()
  start({ storage, panels: { handle() {}, post }, commands: { register() {} }, log: vi.fn() }, paths, cli)
  await vi.waitFor(() => expect(post).toHaveBeenCalledWith('pw.schedulerChanged', {}))
  expect(readFileSync(missing, 'utf8')).toEqual(readFileSync(join(skill, 'references', 'actions.md'), 'utf8'))
  expect(data.has('rd-orchestrator.pending')).toBe(false)
  expect(cli).not.toHaveBeenCalled()
})

it('does not follow a redirected user skill directory', async () => {
  const { paths, request } = worker()
  mkdirSync(join(paths.home, '.agents', 'skills'), { recursive: true })
  symlinkSync(join(process.cwd(), skill), join(paths.home, '.agents', skill), 'junction')
  expect(await request('diagnostics')).toMatchObject({
    skill: 'unknown',
    scripts: 'unknown',
    references: 'unknown',
  })
})

it('retains the original consent by default, with an explicit reversible agent event opt-in', () => {
  const manifest = JSON.parse(readFileSync('orca-plugin.json', 'utf8'))
  const optional = !!manifest.contributes.events
  expect(manifest.contributes.events ?? []).toEqual(optional ? [{ on: 'agent.status.changed' }] : [])
  expect(manifest.capabilities.map((c: { kind: string }) => c.kind).sort()).toEqual(
    optional ? ['agent:read', 'storage:own'] : ['storage:own'],
  )
})

it('opts into status events only in the requested copy and round trips the default manifest', () => {
  const { home } = sandbox(false)
  const script = join(home, 'tools', 'status-events.mjs'),
    file = join(home, 'orca-plugin.json')
  mkdirSync(join(home, 'tools'))
  copyFileSync('tools/status-events.mjs', script)
  const original = JSON.parse(readFileSync('orca-plugin.json', 'utf8'))
  delete original.contributes.events
  original.capabilities = [{ kind: 'storage:own' }]
  writeFileSync(file, JSON.stringify(original))
  for (const flag of ['on', 'on', 'off']) {
    execFileSync(process.execPath, [script, flag], { windowsHide: true })
    const out = JSON.parse(readFileSync(file, 'utf8'))
    if (flag === 'off') expect(out).toEqual(original)
    else {
      expect(out.contributes.events).toEqual([{ on: 'agent.status.changed' }])
      expect(out.capabilities).toEqual([{ kind: 'storage:own' }, { kind: 'agent:read' }])
    }
  }
})
it('coalesces native status changes into a read refresh without triggering dispatch or ledger writes', async () => {
  vi.useFakeTimers()
  const dispose = vi.fn()
  let change: ((event: { state: string }) => void) | undefined
  const on = vi.fn((_name, event) => {
    change = event
    return { dispose }
  })
  const { paths, post, cli, request } = worker({ events: { on }, grantedCapabilities: ['agent:read'] })
  expect(on).toHaveBeenCalledWith('agent.status.changed', expect.any(Function))
  expect(vi.getTimerCount()).toBe(0)
  await request('initialize')
  vi.runAllTimers()
  const before = readFileSync(paths.db)
  const first = await request('list')
  expect(await request('list')).toBe(first)
  change!({ state: 'unknown' })
  vi.runAllTimers()
  expect(post).not.toHaveBeenCalled()
  change!({ state: 'working' })
  change!({ state: 'waiting' })
  change!({ state: 'done' })
  vi.runAllTimers()
  expect(post.mock.calls).toEqual([['pw.changed', {}]])
  expect(await request('list')).not.toBe(first)
  expect(readFileSync(paths.db).equals(before)).toBe(true)
  expect(cli).not.toHaveBeenCalled()
  change!({ state: 'blocked' })
  deactivate()
  change!({ state: 'done' })
  vi.runAllTimers()
  expect(dispose).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

it.each([undefined, ['storage:own']])(
  'retains manual reads when the host rejects or lacks event access %j',
  async (grantedCapabilities) => {
    const on = vi.fn(() => {
      throw Error('unsupported')
    })
    const { request } = worker({ events: { on }, grantedCapabilities })
    expect(on).toHaveBeenCalledTimes(grantedCapabilities ? 0 : 1)
    expect(await request('list')).toMatchObject({ missing: true })
  },
)

it('can diagnose and browse the initial panel without writing to the user profile or sending any commands', async () => {
  const { paths, cli, request, storage } = worker()
  cli.mockImplementation(async (...args: string[]) => {
    if (args.join(' ') === 'bot list') return { bots: [{ id: 'one', name: 'Example' }] }
    if (args[0] === 'status') return { app: { running: true }, runtime: { appVersion: '1.4.324' } }
    throw new Error('Unexpected command')
  })
  expect(await request('setupPreview')).toMatchObject({
    readiness: { ledger: 'missing', cli: true, canStart: false },
  })
  const roster = await Promise.all([request('bots'), request('bots')])
  expect(roster[0]).toEqual(roster[1])
  expect(await request('bots')).toEqual([
    { id: 'one', name: 'Example', known: false, skills: [], shared: [] },
  ])
  expect(await request('shared')).toEqual([])
  await expect(request('directory')).rejects.toThrow('岗位目录')
  expect(await request('catalog')).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'rd-orchestrator', local: '缺失' })]),
  )
  expect(await request('settings')).toMatchObject({ version: 0, selected: 0 })
  expect(await request('teamSettings', { name: 'test' })).toMatchObject({ error: 'missing' })
  expect(await request('teamAuthority', { selected: 'test' })).toMatchObject({ error: 'missing' })
  expect(await request('roleDuty', { action: 'apply', botId: 'one', version: 0 })).toEqual({ conflict: true })
  expect(await request('mount', { team: 0 })).toEqual({ conflict: true })
  await expect(request('setupSkills', { confirmed: false })).rejects.toThrow('refresh')
  await expect(request('firstTask', { confirmed: false })).rejects.toThrow('confirmation')
  expect(cli.mock.calls).toEqual([['bot', 'list'], ['status'], ['bot', 'list']])
  expect(storage.set).not.toHaveBeenCalled()
  expect(readdirSync(paths.home)).not.toContain('.agents')
})
it('exposes matching board, run and metrics and invalidates a cached run on force refresh', async () => {
  const { paths, cli, post, request } = worker()
  await request('initialize')
  insert(paths, sample(7))
  expect(await request('list')).toMatchObject({ cards: [{ item: 7, title: 'Sample' }] })
  const item = { item: 7 }
  const first = await request('run', item)
  expect(first).toMatchObject({ ...item, title: 'Sample' })
  expect(await request('run', item)).toBe(first)
  withDb(
    paths.db,
    (db) => db.run('UPDATE tickets SET data=? WHERE id=7', JSON.stringify(sample(7, { title: 'Updated' }))),
    'write',
  )
  expect(await request('run', { ...item, force: true })).toMatchObject({ title: 'Updated' })
  expect(await request('detail', item)).toMatchObject({ title: 'Updated' })
  expect(await request('resources')).toMatchObject({ pools: [] })
  expect(await request('teamView', { section: 'metrics' })).toEqual({ section: 'metrics' })
  expect(post).toHaveBeenCalledWith('pw.showTeam', { section: 'metrics' })
  expect(cli).not.toHaveBeenCalled()
})
