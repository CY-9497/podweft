import { it, expect, afterEach, vi } from 'vitest'
import { sandbox, insert, sample } from './fixture'
import { withDb } from '../engine/store'
import { start, deactivate } from '../worker.js'
import { nativeEvent } from '../engine/native'
const watchers = vi.hoisted(() => new Map<string, (event: string, file: string) => void>())
vi.mock('../engine/native', () => ({ nativeEvent: vi.fn() }))
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  watch: (path: string, options: unknown, listener: (event: string, file: string) => void) => {
    watchers.set(path, listener)
    return {
      on() {},
      close() {
        watchers.delete(path)
      },
    }
  },
}))
afterEach(() => {
  deactivate()
  vi.clearAllMocks()
  vi.useRealTimers()
})
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((success, failure) => {
    resolve = success
    reject = failure
  })
  return { resolve, reject, promise }
}
function scenario() {
  vi.useFakeTimers()
  const paths = sandbox()
  const handlers = new Map<string, (input: unknown) => unknown>()
  const log = vi.fn(),
    post = vi.fn(),
    run = vi.fn()
  start(
    {
      storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
      panels: {
        handle(k, fn) {
          handlers.set(k, fn)
        },
        post,
      },
      commands: { register() {} },
      log,
    },
    paths,
    run,
  )
  const item = watchers.get(paths.cache)
  const ledger = watchers.get(paths.base)
  if (!item || !ledger) throw Error('missing watcher')
  const emit = () => item('change', 'bot-items.sqlite-wal')
  const tick = () => vi.advanceTimersByTimeAsync(700)
  const request = async (name: string, data: unknown = {}) => handlers.get('pw.' + name)!(data)
  return { paths, request, log, post, run, emit, tick, ledger }
}
it('coalesces bursts and reconciles exactly once more after an item changes mid-read', async () => {
  const { log, post, run, emit, tick, ledger } = scenario()
  const first = deferred<{ held: number[] }>()
  vi.mocked(nativeEvent)
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ released: [1] })
  ledger('change', 'unrelated')
  ledger('change', 'state.sqlite')
  ledger('change', 'state.sqlite-wal')
  emit()
  emit()
  await tick()
  expect(nativeEvent).toHaveBeenCalledOnce()
  emit()
  emit()
  await tick()
  expect(nativeEvent).toHaveBeenCalledOnce()
  first.resolve({ held: [1] })
  await tick()
  expect(nativeEvent).toHaveBeenCalledTimes(2)
  expect(log).toHaveBeenCalledWith(expect.stringContaining('保留工作区'))
  expect(post).toHaveBeenCalledWith('pw.changed', {})
  expect(run).not.toHaveBeenCalled()
})
it('does not drop the next independent item change on a failed read or run again after shutdown', async () => {
  const { emit, tick, log } = scenario()
  const first = deferred<never>()
  vi.mocked(nativeEvent)
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ released: [3] })
  emit()
  await tick()
  emit()
  await tick()
  first.reject(Error('private'))
  await tick()
  expect(log).toHaveBeenCalledWith(expect.stringContaining('待确认'))
  expect(nativeEvent).toHaveBeenCalledTimes(2)
  emit()
  deactivate()
  await tick()
  expect(nativeEvent).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(log.mock.calls)).not.toContain('private')
})

it('shows a live reservation without an alarm, invalidates the last cached second once and never polls', async () => {
  const { paths, request, post, run } = scenario()
  const since = new Date().toISOString()
  insert(paths, sample(1, { jobs: { a: { role: '后端工程师', ref: '', target: 'new', since } } }))
  const card = () => request('run', { item: 1 })
  expect(await card()).toMatchObject({ health: [{ code: 'dispatching' }] })
  expect(await card()).not.toHaveProperty('recovery')
  expect(await request('list')).toMatchObject({ cards: [{ attention: false }] })
  await vi.advanceTimersByTimeAsync(29999)
  expect(await card()).toMatchObject({ health: [{ code: 'dispatching' }] })
  await request('list')
  expect(post).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(post).toHaveBeenCalledExactlyOnceWith('pw.changed', {})
  expect(await card()).toMatchObject({ recovery: [{ code: 'unbound' }] })
  expect(await request('list')).toMatchObject({ cards: [{ attention: true }] })
  await vi.advanceTimersByTimeAsync(120000)
  expect(post).toHaveBeenCalledOnce()
  expect(run).not.toHaveBeenCalled()
})
it('cancels the deadline on attach and shutdown and tracks parallel jobs separately', async () => {
  const { paths, request, post, ledger, run } = scenario()
  const start = Date.now()
  const a = { role: '前端工程师', target: 'new', since: new Date(start - 20000).toISOString() }
  const b = { role: '后端工程师', target: 'new', since: new Date(start).toISOString() }
  insert(paths, sample(1, { jobs: { a, b } }))
  await request('list')
  const card = () => request('run', { item: 1 })
  expect(await card()).toMatchObject({ health: [{ code: 'dispatching' }, { code: 'dispatching' }] })
  await vi.advanceTimersByTimeAsync(10000)
  expect(post).toHaveBeenCalledOnce()
  expect(await card()).toMatchObject({
    recovery: [{ role: a.role, code: 'unbound' }],
    health: [{ code: 'unbound' }, { code: 'dispatching' }],
  })
  withDb(
    paths.db,
    (db) => db.run("UPDATE tickets SET data=json_set(data,'$.jobs.a.ref','msg_a','$.jobs.b.ref','msg_b')"),
    'write',
  )
  ledger('change', 'state.sqlite')
  await vi.advanceTimersByTimeAsync(700)
  expect(await card()).not.toHaveProperty('recovery')
  expect(await card()).not.toHaveProperty('health')
  post.mockClear()
  await vi.advanceTimersByTimeAsync(30000)
  expect(post).not.toHaveBeenCalled()
  insert(paths, sample(2, { jobs: { b: { ...b, since: new Date().toISOString() } } }))
  await request('detail', { item: 2 })
  deactivate()
  await vi.advanceTimersByTimeAsync(31000)
  expect(post).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
})

it('does not reuse a pre-commit read when the watcher notifies the panel after the write', async () => {
  const { paths, request, post, ledger, tick } = scenario()
  insert(
    paths,
    sample(1, { jobs: { dev: { role: '后端工程师', since: new Date().toISOString(), target: 'new' } } }),
  )
  ledger('change', 'state.sqlite-journal')
  expect(await request('run', { item: 1 })).toMatchObject({ health: [{ code: 'dispatching' }] })
  withDb(paths.db, (db) => db.run("UPDATE tickets SET data=json_set(data,'$.jobs.dev.ref','msg_a')"), 'write')
  await tick()
  expect(post).toHaveBeenCalledOnce()
  expect(await request('run', { item: 1 })).not.toHaveProperty('health')
  await vi.advanceTimersByTimeAsync(31000)
  expect(post).toHaveBeenCalledOnce()
})
it('uses the durable attachment at the deadline if the final filesystem event was missed', async () => {
  const { paths, request, post, run } = scenario()
  insert(
    paths,
    sample(1, { jobs: { dev: { role: '后端工程师', since: new Date().toISOString(), target: 'new' } } }),
  )
  await request('list')
  await vi.advanceTimersByTimeAsync(29500)
  await request('run', { item: 1 })
  withDb(paths.db, (db) => db.run("UPDATE tickets SET data=json_set(data,'$.jobs.dev.ref','msg_a')"), 'write')
  await vi.advanceTimersByTimeAsync(500)
  expect(post).toHaveBeenCalledOnce()
  expect(await request('run', { item: 1 })).not.toHaveProperty('recovery')
  expect(await request('run', { item: 1 })).not.toHaveProperty('health')
  expect(run).not.toHaveBeenCalled()
})
