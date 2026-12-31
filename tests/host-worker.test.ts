import { decodeRequest, inputs, type Payload, type PanelKey } from '../host/panel-input'
import type { PanelRequests } from '../src/ui/contracts'
import { expectTypeOf } from 'vitest'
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
  const request = async (name: string, payload: unknown = null) => handlers.get('pw.' + name)?.(payload)
  return { paths, post, cli, request, storage, handlers }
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

it('rejects malformed writes at the RPC boundary without changing storage, files or Bots', async () => {
  const { request, storage, cli, paths, post } = worker()
  await request('initialize')
  const bytes = readFileSync(paths.db)
  for (const [name, input] of Object.entries({
    save: { version: 0, settings: { teams: ['team'], templates: [{ roles: 'wrong' }] } },
    pushConsent: { item: 1, digest: 'private-value', confirmed: 'yes' },
    ticketAuthority: {
      item: 1,
      version: 1,
      confirmed: true,
      revision: 0,
      authority: { level: 9, scopes: [] },
    },
    teamAuthority: { selected: 'team', confirmed: true, revision: 1, version: 2, team: 0 },
    'resource-save': {
      kind: 'account',
      confirmed: true,
      create: true,
      fields: { password: ['private-value'] },
      rev: 'old',
    },
    schedulerApply: { rev: 'x', confirmed: 'false' },
    schedulerReset: { confirmed: true, name: 1, rev: 'x' },
    setupOffer: { confirmed: true, missing: 'private-value' },
    publishScope: { confirmed: true, version: 1, revision: -1, team: 0 },
    update: { id: 'rd-orchestrator', op: 'save', rev: 'old', text: null },
    chooseTeam: { index: 0.5 },
  })) {
    await expect(request(name, input), name).rejects.toMatchObject({
      code: 'invalid_input',
      message: expect.not.stringContaining('private-value'),
    })
  }
  expect(await request('workflow', { team: 0, selected: 'team', enabled: true })).toMatchObject({
    active: null,
    code: 'workflow_stale',
  })
  expect(await request('recovery', { item: 1, key: 'old', action: 'resend' })).toEqual({ status: 'changed' })
  for (const call of [storage.set, storage.delete, cli, post]) expect(call).not.toHaveBeenCalled()
  expect(readFileSync(paths.db)).toEqual(bytes)
  expect(readdirSync(paths.home)).not.toContain('.agents')
})
it('handles simultaneous edits and preserves prior resource data on a stale save', async () => {
  const { request, paths, post, cli } = worker()
  await request('initialize')
  const { rev } = (await request('resources')) as { rev: string }
  const data = {
    kind: 'env',
    confirmed: true,
    create: true,
    fields: { key: 'test', entry: 'https://test.invalid' },
    rev,
  }
  const results = await Promise.all([
    request('resource-save', data),
    request('resource-save', { ...data, fields: { ...data.fields, key: 'other' } }),
  ])
  expect(results).toMatchObject([{ saved: true }, { code: 'config_stale' }])
  expect(
    JSON.parse(readFileSync(join(paths.base, 'environments.json'), 'utf8')).environments,
  ).not.toHaveProperty('other')
  expect(post).toHaveBeenCalledExactlyOnceWith('pw.resourcesChanged', {})
  expect(cli).not.toHaveBeenCalled()
})
it('returns stale or busy for valid requests when the team or running jobs change', async () => {
  const { request, paths, cli, storage } = worker()
  await request('initialize')
  const base = { team: 0, version: 3, confirmed: true }
  const role = { id: 'r', on: true, bot: 'b', skills: ['task-recovery'] }
  storage.get.mockImplementation(async (name) =>
    name === 'configuration'
      ? { version: 3, settings: { teams: ['t'], templates: [{ roles: [role] }] } }
      : undefined,
  )
  insert(paths, sample(1, { jobs: { dev: { role: 'dev' } } }))
  const mount = { ...base, id: 'task-recovery', role: 'r', botId: 'b', attach: true }
  expect(await request('mount', { ...mount, version: 2 })).toEqual({ conflict: true })
  expect(await request('mount', mount)).toEqual({ busy: true })
  expect(await request('setupSkills', base)).toEqual({ busy: true })
  expect(
    await request('apply', { id: 'task-recovery', confirmed: true, op: 'apply', rev: 'v', text: null }),
  ).toEqual({ busy: true })
  expect(
    await request('ticketAuthority', { item: 1, revision: 5, version: 1, confirmed: true, authority: null }),
  ).toMatchObject({ error: 'stale' })
  expect(cli).not.toHaveBeenCalled()
})

it('matches panel requests to worker schemas and actual registered handlers', () => {
  type Requests = keyof PanelRequests
  // Loose persisted settings allow plugin extensions without requiring
  // callers to declare an index signature on every nested interface.
  type KnownFields<T> = T extends object
    ? { [P in keyof T as string extends P ? never : P]: KnownFields<T[P]> }
    : T
  type Mismatches = {
    [K in Requests]: NonNullable<Parameters<PanelRequests[K]>[0]> extends KnownFields<Payload<K>> ? never : K
  }[Requests]
  expectTypeOf<Mismatches>().toBeNever()
  expectTypeOf<PanelKey>().toEqualTypeOf<Requests | 'studio' | 'teamView'>()
  const { handlers } = worker()
  expect([...handlers.keys()].sort()).toEqual(
    Object.keys(inputs)
      .map((name) => 'pw.' + name)
      .sort(),
  )
})

it('retains legacy templates and extended settings on concurrent saves and rejects stale role changes', async () => {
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
  const { request, cli } = worker({ storage })
  const definitions = {
    teams: ['team'],
    templates: [{ owners: ['bot'], enabled: [true], skills: [['task-recovery']], extension: 'preserved' }],
  }
  const payload = { settings: definitions, version: 0 }
  expect(await Promise.all([request('save', payload), request('save', payload)])).toEqual([
    { version: 1 },
    { conflict: true },
  ])
  expect(await request('settings')).toMatchObject({ settings: definitions, version: 1 })
  expect(await request('chooseTeam', { index: 0 })).toEqual({ selected: 0 })
  cli.mockResolvedValue({ bots: [{ id: 'bot', name: 'dev', paused: true }] })
  await expect(
    request('mount', {
      team: 0,
      role: 'r0',
      version: 1,
      botId: 'bot',
      id: 'task-recovery',
      attach: true,
      confirmed: true,
    }),
  ).rejects.toThrow(/unknown bot/)
  expect(
    await request('roleDuty', { action: 'preview', botId: 'bot', role: 'r0', version: 0, team: 0 }),
  ).toEqual({ conflict: true })
  expect(cli).toHaveBeenCalledExactlyOnceWith('bot', 'list')
})

it('accepts omitted Orca bridge data as null only where an empty object is valid', () => {
  for (const name of Object.keys(inputs) as PanelKey[]) {
    if (
      [
        'setupPreview',
        'initialize',
        'directory',
        'shared',
        'diagnostics',
        'schedulerPreview',
        'catalog',
        'settings',
        'resources',
        'studio',
        'list',
        'bots',
        'language',
        'teamAuthority',
        'workflow',
      ].includes(name)
    ) {
      expect(decodeRequest(name, null), name).toEqual(decodeRequest(name, {}))
      expect(decodeRequest(name, undefined), name).toEqual(decodeRequest(name, {}))
    } else expect(() => decodeRequest(name, null), name).toThrow()
  }
  for (const raw of [false, 0, '', []]) expect(() => decodeRequest('schedulerPreview', raw)).toThrow()
})

it('rejects saved lead conflicts across teams even for disabled roles, shared roles and stale clients', async () => {
  const { request, storage } = worker()
  const role = (id: string, bot: string, name: string) => ({
    id,
    bot,
    name,
    on: true,
    group: 'g',
    icon: '',
    skills: [],
    duty: 'test',
    allowShared: true,
  })
  const lead = role('r0', 'a', '负责人'),
    dev = role('r2', 'b', '前端工程师')
  const save = (roles: (typeof dev)[], other: (typeof dev)[] = []) =>
    request('save', { version: 0, settings: { teams: ['A', 'B'], templates: [{ roles }, { roles: other }] } })
  for (const on of [true, false]) {
    expect(await save([lead, { ...dev, bot: 'a', on }])).toMatchObject({ conflict: true, reason: 'entry' })
    expect(await save([lead], [{ ...dev, bot: 'a', on }])).toMatchObject({ conflict: true, reason: 'entry' })
  }
  expect(await save([lead, dev, { ...dev, id: 'qa', name: '测试工程师' }])).toMatchObject({
    conflict: true,
    reason: 'independent',
  })
  expect(await save([lead, { ...dev, roleKey: '研发总负责人' } as typeof dev])).toMatchObject({
    conflict: true,
    reason: 'entry',
  })
  expect(await save([lead, dev], [{ ...dev, id: 'reviewer', name: '代码审查工程师' }])).toMatchObject({
    conflict: true,
    reason: 'independent',
  })
  expect(storage.set).not.toHaveBeenCalled()
  expect(await save([lead, dev], [lead])).toEqual({ version: 1 })
})

it('filters workspace cards and refuses a stale team detail even after warming a different workspace', async () => {
  const { paths, request } = worker()
  await request('initialize')
  insert(
    paths,
    sample(1, { teamScope: { team: 'A', revision: 1, bots: {} } }),
    sample(2, { teamScope: { team: 'B', revision: 1, bots: {} } }),
    sample(3),
  )
  expect(await request('list', { selected: 'A' })).toMatchObject({ cards: [{ item: 1 }] })
  expect(await request('list', { selected: 'B' })).toMatchObject({ cards: [{ item: 2 }] })
  expect(await request('list')).toMatchObject({
    cards: expect.arrayContaining([expect.objectContaining({ item: 3 })]),
  })
  for (const k of ['run', 'detail']) {
    expect(await request(k, { item: 1, selected: 'A' })).toMatchObject({ team: 'A' })
    expect(await request(k, { item: 1, selected: 'B' })).toBeNull()
  }
})

it('resolves stable team IDs for old panels without rewriting existing settings', async () => {
  const { storage, request } = worker()
  const settings = { teams: ['研发团队'], templates: [{ roles: [] }] }
  storage.get.mockImplementation(async (key) =>
    key === 'configuration' ? { settings, version: 3 } : undefined,
  )
  const view = (await request('settings')) as { settings: { templates: { teamId: string }[] } }
  expect(view.settings.templates[0].teamId).toMatch(/^[a-f0-9]{32}$/)
  expect(settings.templates[0]).not.toHaveProperty('teamId')
  expect(storage.set).not.toHaveBeenCalled()
})

it('installs dedicated general guides, reuses the runtime and refuses shared Bot replacement', async () => {
  const { paths, request, storage, cli } = worker()
  const roles = [
    { id: 'r0', name: '团队负责人', roleKey: '研发总负责人', bot: 'first', skills: ['rd-orchestrator'] },
    { id: 'editor', name: '编辑', roleKey: 'custom', bot: 'second', skills: ['context-manager'] },
  ].map((r) => ({ group: 'g', icon: '', on: true, duty: '', ...r }))
  const bots = roles.map((r) => ({ id: r.bot, name: r.name }))
  for (const bot of bots) {
    const d = join(paths.home, '.orca', 'bots', bot.id)
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'bot.json'), JSON.stringify(bot))
  }
  cli.mockImplementation(async (...args: string[]) => {
    if (args[0] === 'status') return { app: { running: true }, target: { kind: 'local' } }
    if (args.join(' ') === 'bot list') return { bots }
    throw Error('unexpected command')
  })
  const settings = {
    teams: ['运营', '研发'],
    templates: [
      { teamId: 'd'.repeat(32), general: true, roles },
      { teamId: 'e'.repeat(32), general: false, roles: [] as typeof roles },
    ],
  }
  storage.get.mockImplementation(async (key) =>
    key === 'configuration' ? { settings, version: 1 } : undefined,
  )
  const input = { team: 0, version: 1, confirmed: true }
  const path = (r: (typeof roles)[number]) =>
    join(paths.home, '.orca', 'bots', r.bot, 'skills', r.skills[0], 'SKILL.md')
  const first = await request('setupSkills', input)
  expect(first).toMatchObject({ failed: [], linked: 2 })
  const folder = join(paths.home, '.orca', 'bots', 'first', 'skills', 'rd-orchestrator')
  expect(readFileSync(join(folder, 'references', 'routing.md'), 'utf8')).toContain('requestRef')
  expect(readdirSync(folder).sort()).toEqual(['SKILL.md', 'references'])
  expect(await request('setupPreview', { team: 0 })).toMatchObject({
    readiness: { cli: true, leadLinked: true, specialists: ['editor'] },
  })
  for (const role of roles) {
    expect(realpathSync.native(path(role))).toBe(
      join(paths.base, 'teams', 'd'.repeat(32), 'skills', role.skills[0], 'SKILL.md'),
    )
    expect(readFileSync(path(role), 'utf8')).not.toContain('工作树')
  }
  expect(readFileSync(join(paths.home, '.agents', skill, 'scripts', 'engine.cjs'))).toEqual(
    readFileSync(join(skill, 'scripts', 'engine.cjs')),
  )
  expect(await request('setupSkills', input)).toMatchObject({ failed: [], linked: 0, existing: 2 })
  const mount = { ...input, id: 'context-manager', role: 'editor', botId: 'second' }
  roles[1].skills = []
  expect(await request('mount', { ...mount, attach: false })).toMatchObject({ changed: true })
  roles[1].skills = ['context-manager']
  expect(await request('mount', { ...mount, attach: true })).toMatchObject({ conflict: true })
  settings.templates[1].roles.push({ ...roles[1], on: false })
  expect(await request('setupSkills', input)).toMatchObject({
    linked: 0,
    failed: [expect.stringContaining('context-manager')],
  })
  expect(() => readFileSync(path(roles[1]))).toThrow()
  const ref = join(folder, 'references', 'routing.md')
  const reapply = async () => {
    const input = { id: 'rd-orchestrator', selected: '运营' }
    const { rev } = (await request('read', input)) as { rev: string }
    expect(await request('apply', { ...input, rev, confirmed: true })).toMatchObject({ applied: true })
  }
  writeFileSync(ref, readFileSync(join(skill, 'references', 'routing.md')))
  await reapply()
  expect(readFileSync(ref)).toEqual(readFileSync(join('general-guides', 'routing.md')))
  writeFileSync(ref, 'Owner guide')
  await reapply()
  expect(readFileSync(ref, 'utf8')).toBe('Owner guide')
})
