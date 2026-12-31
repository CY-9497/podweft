import { accepted } from '../engine/manual-policy'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nativeEvent } from '../engine/native'
import { withDb } from '../engine/store'
import { pending } from '../engine/queue'
import { event, check } from '../scheduler/manual_state'
import { Path } from '../scheduler/runtime'
import { scenario } from './manual-fixture'

const cli = vi.hoisted(() => vi.fn())
vi.mock('../scheduler/coord-host', () => ({ cli, MANAGER: '研发总负责人' }))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

it('requires a nonblank request ID for a workspace wake', () => {
  expect(
    accepted({ status: 'accepted', receipt: { orcaSessionId: 'c', requestId: '  ' } }, 'c'),
  ).toBeUndefined()
})
describe.each(['CLI', 'Worker'])('%s handles owner events', (entry) => {
  function setup(status: string, wrongReceipt = false) {
    const { p, first, next, root } = scenario(status)
    vi.stubEnv('ORCA_USER_DATA_PATH', p.cache)
    const sends: string[][] = []
    const host = (...args: string[]) => {
      if (args[0] === 'bot') return { bot: '研发总负责人', chats: [{ id: first }, { id: next }] }
      sends.push(args)
      return {
        status: 'accepted',
        receipt: { orcaSessionId: wrongReceipt ? first : next, requestId: 'req-1' },
      }
    }
    cli.mockImplementation((_exe, ...args) => host(...args))
    const run = () =>
      entry === 'Worker' ? nativeEvent(p, async (...args) => host(...args)) : event(Path(p.base), null)
    return { p, next, root, sends, run }
  }
  it.each(['planned', 'paused', 'canceled', 'done'])(
    'releases %s once and only wakes the waiting child',
    async (status) => {
      const { p, run, next, sends } = setup(status)
      expect(await run()).toEqual({ released: [1], held: [], notified: ['sent'] })
      expect(await run()).toEqual({ released: [], held: [], notified: [] })
      const [task, waiting] = withDb(p.db, (db) => db.tickets())
      expect(task).toMatchObject({ nativeVersion: 2, rev: 2, synced: 2 })
      if (status === 'planned' || status === 'paused') {
        expect(task).toMatchObject({
          stage: 'paused',
          previous: 'plan',
          pausedWorkspace: { kind: 'primary' },
        })
        expect(task).not.toHaveProperty('workspace')
        expect(task).not.toHaveProperty('externalClosure')
      } else {
        expect(task).toMatchObject({ stage: status, externalClosure: true, workspace: { kind: 'primary' } })
      }
      expect(waiting.workspaceWait).toEqual({ mode: 'write' })
      expect(withDb(p.db, (db) => db.all('SELECT token FROM events'))).toEqual([
        { token: 'manual-state-1-1' },
      ])
      expect(sends).toHaveLength(1)
      expect(sends[0][2]).toBe('orca_session_id:' + next)
      expect(sends[0][4]).toContain('[RD-READY] #2 v1')
      expect(withDb(p.db, pending)).toMatchObject([{ status: 'sent', requestId: 'req-1' }])
    },
  )
  it('keeps a mismatched receipt in verify across repeat events', async () => {
    const { p, run, sends } = setup('done', true)
    expect(await run()).toMatchObject({ notified: ['verify'] })
    expect(await run()).toMatchObject({ notified: [] })
    expect(sends).toHaveLength(1)
    expect(withDb(p.db, pending)).toMatchObject([{ status: 'verify' }])
  })
  // Three separate reconciliation passes run real Git commands in this
  // temporary workspace. Under the Orca runner on Windows this exceeds 5s.
  it(
    'holds an outstanding stop, then rechecks protected files before releasing',
    { timeout: 45000 },
    async () => {
      const { p, run, root, sends } = setup('done')
      withDb(
        p.db,
        (db) =>
          db.run("UPDATE tickets SET data=json_set(data,'$.checkStop',json('{\"dev\":{}}')) WHERE id=1"),
        'write',
      )
      expect(await run()).toMatchObject({ held: [1], released: [] })
      withDb(
        p.db,
        (db) => db.run("UPDATE tickets SET data=json_remove(data,'$.checkStop') WHERE id=1"),
        'write',
      )
      const path = join(root, 'preserved.txt')
      writeFileSync(path, 'changed')
      expect(await run()).toMatchObject({ held: [1], released: [] })
      expect(readFileSync(path, 'utf8')).toBe('changed')
      expect(sends).toHaveLength(0)
      writeFileSync(path, 'existing work')
      expect(await run()).toMatchObject({ released: [1], notified: ['sent'] })
    },
  )
})

it('CLI suppresses a wake to the local workspace applicant and honors project scope', () => {
  const { p } = scenario()
  const sync = (project: string) => check(Path(p.base), Path(p.cache), null, project, null, 2)
  expect(sync('other')).toEqual({ released: [], held: [], wake: [] })
  expect(sync('demo')).toEqual({ released: [1], held: [], wake: [] })
  expect(withDb(p.db, pending)).toEqual([])
})
