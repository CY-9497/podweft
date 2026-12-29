import { afterEach, expect, it, vi } from 'vitest'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import type { Host } from '../host/types'
// An extensionless import would resolve to the previously built worker.mjs.
import { deactivate, start } from '../worker.js'
import { sandbox } from './fixture'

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
  const request = async (name: string) => handlers.get('pw.' + name)?.({})
  return { paths, post, cli, request, storage }
}

afterEach(() => {
  deactivate()
  vi.useRealTimers()
})

const skill = join('skills', 'rd-orchestrator')

it('compares only the bundled scheduler and scripts without overwriting custom content or reading settings', async () => {
  const { paths, request, storage, cli } = worker()
  const target = join(paths.home, '.agents', skill)
  expect(await request('diagnostics')).toEqual({ skill: 'missing', scripts: 'missing' })
  mkdirSync(join(target, 'scripts'), { recursive: true })
  const text = readFileSync(join(skill, 'SKILL.md'), 'utf8')
  writeFileSync(join(target, 'SKILL.md'), text.replace(/\r?\n/g, '\r\n'))
  for (const name of readdirSync(join(skill, 'scripts')))
    copyFileSync(join(skill, 'scripts', name), join(target, 'scripts', name))
  expect(await request('diagnostics')).toEqual({ skill: 'match', scripts: 'match' })
  const custom = text + '\nprivate instructions'
  writeFileSync(join(target, 'SKILL.md'), custom)
  expect(await request('diagnostics')).toEqual({ skill: 'different', scripts: 'match' })
  writeFileSync(join(target, 'scripts', 'engine.cjs'), 'private code')
  expect(await request('diagnostics')).toEqual({ skill: 'different', scripts: 'different' })
  expect(readFileSync(join(target, 'SKILL.md'), 'utf8')).toBe(custom)
  expect(readFileSync(join(target, 'scripts', 'engine.cjs'), 'utf8')).toBe('private code')
  for (const call of [cli, storage.get, storage.set, storage.delete]) expect(call).not.toHaveBeenCalled()
})

it('does not follow a redirected user skill directory', async () => {
  const { paths, request } = worker()
  mkdirSync(join(paths.home, '.agents', 'skills'), { recursive: true })
  symlinkSync(join(process.cwd(), skill), join(paths.home, '.agents', skill), 'junction')
  expect(await request('diagnostics')).toEqual({ skill: 'unknown', scripts: 'unknown' })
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
