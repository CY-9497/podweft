import { afterEach, expect, it, vi } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { CliError, orca } from '../scheduler/runtime'
import * as adapter from '../host/cli'
import { sandbox } from './fixture'

const fake = vi.hoisted(() => ({ spawnSync: vi.fn(), execFile: vi.fn() }))
vi.mock('node:child_process', () => fake)

const bin = process.platform === 'win32' ? 'orca.exe' : 'orca'
function executable(path: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, 'not executable')
  return path
}

function host() {
  const { home } = sandbox(false)
  const resources = join(home, 'Orca Test', 'resources')
  vi.stubEnv('ORCA_CLI_COMMAND', undefined)
  vi.stubEnv('ORCA_APP_RESOURCES_PATH', resources)
  vi.stubEnv('ORCA_USER_DATA_PATH', join(home, 'private profile'))
  vi.stubEnv('LOCALAPPDATA', home)
  fake.spawnSync.mockReturnValue({
    status: 0,
    stdout: '\uFEFF{"ok":true,"result":{"bots":[],"plugins":[],"id":137555555555555555}}',
  })
  return { home, resources, cli: executable(join(resources, 'bin', bin)) }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

it('uses the active resources directory, local environment and exact JSON integers', () => {
  const { cli } = host()
  expect(orca(null, 'bot', 'list')).toEqual({ bots: [], plugins: [], id: 137555555555555555n })
  const [exe, args, options] = fake.spawnSync.mock.calls[0]
  expect(exe).toBe(cli)
  expect(args).toEqual(['bot', 'list', '--environment', 'local', '--json'])
  expect(options.timeout).toBe(45000)
  expect(options.windowsHide).toBe(true)
  expect(options.env.ORCA_USER_DATA_PATH).toBe(process.env.ORCA_USER_DATA_PATH)
})

it('uses explicit and session CLI selections before resources, rejecting conflicts before dispatch', () => {
  const { cli, home } = host()
  const pinned = executable(join(home, 'standalone app', bin))
  orca(pinned, 'bot', 'list')
  vi.stubEnv('ORCA_CLI_COMMAND', pinned)
  orca(null, 'bot', 'list')
  expect(fake.spawnSync.mock.calls.map((c) => c[0])).toEqual([pinned, pinned])
  expect(() => orca(cli, 'agent', 'send')).toThrow(/指定/)
  expect(fake.spawnSync).toHaveBeenCalledTimes(2)
})

it('never searches PATH or switches to another installed instance for a broken selection', () => {
  const { home } = host()
  executable(join(home, 'Programs', 'orca', 'resources', 'bin', bin))
  for (const value of ['orca', './orca', join(home, 'absent', bin)]) {
    vi.stubEnv('ORCA_CLI_COMMAND', value)
    expect(() => orca(null, 'orchestration', 'send')).toThrow()
  }
  vi.stubEnv('ORCA_CLI_COMMAND', undefined)
  vi.stubEnv('ORCA_APP_RESOURCES_PATH', join(home, 'missing'))
  expect(() => orca(null, 'orchestration', 'send')).toThrow()
  expect(fake.spawnSync).not.toHaveBeenCalled()
})

it.runIf(process.platform === 'win32')(
  'uses the per-user Windows install when no instance identifies its executable',
  () => {
    const { home } = host()
    vi.stubEnv('ORCA_APP_RESOURCES_PATH', undefined)
    const fallback = executable(join(home, 'Programs', 'orca', 'resources', 'bin', bin))
    orca(null, 'plugin', 'list')
    expect(fake.spawnSync.mock.calls[0][0]).toBe(fallback)
  },
)

it.each([
  { status: null, stdout: '{"ok":true,"result":{}}' },
  { status: 0, stdout: '{"ok":"true","result":{}}' },
  { status: 0, stdout: '{"ok":true}' },
  { status: 0, stdout: '{"ok":true,"result":false}' },
  { status: 0, stdout: 'not JSON' },
  { status: 2, stdout: '{"ok":true,"result":{}}' },
  { error: Error('private path'), status: null, stdout: '' },
])('does not retry or accept an uncertain send %j', (response) => {
  host()
  fake.spawnSync.mockReturnValue(response)
  expect(() => orca(null, 'agent', 'send')).toThrow(CliError)
  expect(fake.spawnSync).toHaveBeenCalledTimes(1)
})

it('distinguishes malformed reads from unconfirmed commands without retrying either', () => {
  host()
  fake.spawnSync.mockReturnValue({ status: 0, stdout: 'private' })
  for (const args of [
    ['bot', 'chats', '--bot', 'demo'],
    ['bot', 'item', 'show', '1'],
    ['orchestration', 'inbox'],
  ]) {
    expect(() => orca(null, ...args)).toThrow(expect.objectContaining({ reason: 'orca_incompatible' }))
  }
  for (const args of [
    ['bot', 'chats', 'open', 'c'],
    ['bot', 'item', 'create'],
    ['orchestration', 'send'],
  ]) {
    expect(() => orca(null, ...args)).toThrow(expect.objectContaining({ reason: 'orca_unconfirmed' }))
  }
  expect(fake.spawnSync).toHaveBeenCalledTimes(6)
})

it('retains the original reported agent code but no private error output', () => {
  host()
  fake.spawnSync.mockReturnValue({
    status: 2,
    stdout: '{"ok":false,"error":{"code":"agent_unknown","message":"private path"}}',
  })
  expect(() => orca(null, 'agent', 'show')).toThrow(
    expect.objectContaining({
      code: 'agent_unknown',
      message: expect.not.stringContaining('private path'),
    }),
  )
})

it.each([
  { args: ['status'], result: { app: {} }, issue: 'app.running' },
  { args: ['bot', 'list'], result: { bots: 'private' }, issue: 'bots' },
  { args: ['bot', 'list'], result: { bots: [null] }, issue: 'bots[].id' },
  { args: ['bot', 'list'], result: { bots: [{ id: 'a', name: 'n', paused: 0 }] }, issue: 'bots[].paused' },
  {
    args: ['plugin', 'list'],
    result: { plugins: [{ pluginKey: 'p', panels: [null] }] },
    issue: 'plugins[].panels',
  },
  {
    args: ['orchestration', 'inbox', '--full'],
    result: { messages: [{ delivered_at: {} }] },
    issue: 'messages[].delivered_at',
  },
  {
    args: ['orchestration', 'inbox', '--full'],
    result: { messages: [{ thread_id: 3 }] },
    issue: 'messages[].thread_id',
  },
  {
    args: ['bot', 'item', 'show'],
    result: { item: { number: 1, version: 1, status: 'open', updatedAt: 'bad' } },
    issue: 'item.updatedAt',
  },
  { args: ['bot', 'chats'], result: { chats: [{}] }, issue: 'chats[].id' },
  { args: ['bot', 'item', 'show'], result: { item: { number: 1 } }, issue: 'item.version' },
  { args: ['orchestration', 'inbox'], result: { messages: {} }, issue: 'messages' },
  { args: ['orchestration', 'inbox'], result: { messages: [null] }, issue: 'messages[]' },
  {
    args: ['orchestration', 'inbox'],
    result: { messages: [{ from_handle: 42 }] },
    issue: 'messages[].from_handle',
  },
  { args: ['bot', 'chats'], result: { chats: [{ id: 'c', title: {} }] }, issue: 'chats[].title' },
  {
    args: ['bot', 'item', 'list'],
    result: { items: [{ number: 1, version: 1, status: 'active', title: 3 }] },
    issue: 'item.title',
  },
  { args: ['bot', 'chats'], result: { chats: [], truncated: 'false' }, issue: 'truncated' },
  {
    args: ['bot', 'item', 'show'],
    result: { item: { number: 1, version: 2, status: 'done', chat: { id: 3 } } },
    issue: 'item.chat.id',
  },
])(
  'rejects malformed $issue on both CLI paths without returning CLI text',
  async ({ args, result, issue }) => {
    host()
    const stdout = JSON.stringify({ ok: true, result: { ...result, extra: 'private' } })
    fake.spawnSync.mockReturnValueOnce({ status: 0, stdout })
    fake.execFile.mockImplementationOnce((_exe, _args, _options, done) => done(null, stdout))
    const error = expect.objectContaining({
      issue,
      code: 'incompatible_output',
      message: expect.not.stringContaining('private'),
    })
    expect(() => orca(null, ...args)).toThrow(error)
    await expect(adapter.createOrcaCli()(...args)).rejects.toThrow(error)
    expect(fake.spawnSync).toHaveBeenCalledOnce()
    expect(fake.execFile).toHaveBeenCalledOnce()
  },
)

it('pins a worker to one profile, without duplicating local flags or exposing stderr', async () => {
  const { cli } = host()
  const { createOrcaCli } = await import('../host/cli')
  const profile = process.env.ORCA_USER_DATA_PATH
  const run = createOrcaCli()
  vi.stubEnv('ORCA_USER_DATA_PATH', 'another')
  fake.execFile.mockImplementationOnce((_exe, _args, _options, done) =>
    done(null, '\uFEFF{"ok":true,"result":{"chats":[]}}'),
  )
  await expect(run('bot', 'chats', '--environment', 'local')).resolves.toEqual({ chats: [] })
  const [exe, args, options] = fake.execFile.mock.calls[0]
  expect(exe).toBe(cli)
  expect(args).toEqual(['bot', 'chats', '--environment', 'local', '--json'])
  expect(options.timeout).toBe(18000)
  expect(options.env.ORCA_USER_DATA_PATH).toBe(profile)
  fake.execFile.mockImplementationOnce((_exe, _args, _options, done) =>
    done(Object.assign(Error('private'), { killed: true, code: 'ETIMEDOUT' }), '{"ok":true,"result":{}}'),
  )
  await expect(run('orchestration', 'send')).rejects.toThrow(CliError)
  expect(fake.execFile).toHaveBeenCalledTimes(2)
})

it('an unsupported instance does not block worker creation or permit remote fallback', async () => {
  host()
  vi.stubEnv('ORCA_CLI_COMMAND', 'relative')
  const { createOrcaCli } = await import('../host/cli')
  const run = createOrcaCli()
  await expect(run('orchestration', 'send')).rejects.toThrow(CliError)
  expect(fake.execFile).not.toHaveBeenCalled()
})

it('uses the pinned data directory for cache reads and keeps the original default otherwise', () => {
  const { home } = host()
  expect(adapter.orcaProfile()).toBe(join(home, 'private profile'))
  const fallback = adapter.orcaProfile({ APPDATA: home })
  if (process.platform === 'darwin')
    expect(fallback.toLowerCase()).toBe(join(homedir(), 'Library/Application Support/orca').toLowerCase())
  else expect(fallback).toBe(join(home, 'Orca'))
})

it('rejects duplicate or inline flags selecting another environment', () => {
  host()
  for (const args of [['--environment=remote'], ['--environment', 'local', '--environment', 'remote']])
    expect(() => orca(null, 'agent', 'send', ...args)).toThrow(CliError)
  expect(fake.spawnSync).not.toHaveBeenCalled()
})

it('rejects a nonzero worker exit even if stdout says success', async () => {
  host()
  fake.execFile.mockImplementationOnce((_exe, _args, _options, done) =>
    done(Object.assign(Error('private'), { code: 2 }), '{"ok":true,"result":{}}'),
  )
  await expect(adapter.createOrcaCli()('orchestration', 'send')).rejects.toThrow(CliError)
  expect(fake.execFile).toHaveBeenCalledTimes(1)
})

it('recognizes a negative send receipt with no contradictory message ID as an explicit refusal', () => {
  host()
  fake.spawnSync.mockReturnValueOnce({
    status: 0,
    stdout: JSON.stringify({ ok: true, result: { sent: false } }),
  })
  expect(() => orca(null, 'orchestration', 'send')).toThrow(
    expect.objectContaining({ reason: 'orca_rejected' }),
  )
})
it.each(['send', 'reply'])(
  'treats contradictory orchestration %s acknowledgements as uncertain',
  async (action) => {
    host()
    const stdout = JSON.stringify({ ok: true, result: { sent: false, messageId: 'msg_one' } })
    fake.spawnSync.mockReturnValueOnce({ status: 0, stdout })
    fake.execFile.mockImplementationOnce((_exe, _args, _options, done) => done(null, stdout))
    const failure = expect.objectContaining({ reason: 'orca_unconfirmed' })
    expect(() => orca(null, 'orchestration', action)).toThrow(failure)
    await expect(adapter.createOrcaCli()('orchestration', action)).rejects.toThrow(failure)
    expect(fake.spawnSync).toHaveBeenCalledOnce()
    expect(fake.execFile).toHaveBeenCalledOnce()
  },
)

it('keeps contradictory or timed out send responses unconfirmed', () => {
  host()
  for (const doc of [
    { ok: false, error: { code: 'timeout' } },
    { ok: false, result: { messageId: 'msg_a' } },
    { ok: false, error: { code: 'runtime_timeout' } },
  ]) {
    fake.spawnSync.mockReturnValueOnce({ status: 1, stdout: JSON.stringify(doc) })
    expect(() => orca(null, 'orchestration', 'send')).toThrow(
      expect.objectContaining({ reason: 'orca_unconfirmed' }),
    )
  }
})

it.each([
  ['working', 'in-progress'],
  ['in_progress', 'in-progress'],
  ['needs_you', 'needs-you'],
  ['cancelled', 'canceled'],
  ['paused', 'paused'],
  ['new-state', 'new-state'],
])('normalizes native %s on reads without rewriting commands', (status, expected) => {
  host()
  const item = { number: 1, version: 2, status }
  for (const op of ['show', 'list']) {
    fake.spawnSync.mockReturnValue({
      status: 0,
      stdout: JSON.stringify({ ok: true, result: op === 'show' ? { item } : { items: [item] } }),
    })
    const data = orca(null, 'bot', 'item', op)
    expect((data.item ?? data.items[0]).status).toBe(expected)
  }
})
