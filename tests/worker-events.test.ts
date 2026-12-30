import { it, expect, afterEach, vi } from 'vitest'
import { sandbox } from './fixture'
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
  const log = vi.fn(),
    post = vi.fn(),
    run = vi.fn()
  start(
    {
      storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
      panels: { handle() {}, post },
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
  return { log, post, run, emit, tick, ledger }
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
