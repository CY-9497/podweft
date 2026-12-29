import { it, expect } from 'vitest'
import { writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { nativeEvent } from '../engine/native'
import { withDb } from '../engine/store'
import { available, overlap, pending } from '../engine/queue'
import { readCards } from '../engine/ledger'
import { tempHome, sandbox, sample } from './fixture'
import { scenario } from './manual-fixture'
it('completes only an idle matching primary lease and directs one notification to the waiting child', async () => {
  const { p, mock, sent, next } = scenario()
  // FILETIME doesn't fit in a JS number. A panel-only edit must leave the evidence intact.
  withDb(
    p.db,
    (db) =>
      db.run(
        `UPDATE tickets SET data=json_set(data,'$.services',json('{"app":{"stamp":134123456789012347}}')) WHERE id=1`,
      ),
    'write',
  )
  expect(await nativeEvent(p, mock)).toMatchObject({ released: [1], held: [], notified: ['sent'] })
  expect(withDb(p.db, (db) => db.one('SELECT data FROM tickets WHERE id=1')?.data)).toContain(
    '134123456789012347',
  )
  expect((await nativeEvent(p, mock)).released).toEqual([])
  expect(sent).toHaveLength(1)
  expect(sent[0][2]).toBe('orca_session_id:' + next)
  expect(withDb(p.db, (db) => db.tickets()[0])).toMatchObject({
    stage: 'done',
    externalClosure: true,
    rev: 2,
    synced: 2,
  })
  expect(readCards(p, 'run', 1)).toMatchObject({ phase: '已结束·未验收', verdict: null })
  expect(withDb(p.db, pending)).toMatchObject([{ target: { item: 2 }, status: 'sent' }])
})
it('recognizes the same Git workspace through the Windows TEMP alias', async () => {
  const { p, root, mock } = scenario()
  const alias = join(tempHome(p.home), basename(root))
  withDb(
    p.db,
    (db) => db.run("UPDATE tickets SET data=json_set(data,'$.workspace.path',?) WHERE id=1", alias),
    'write',
  )
  expect(await nativeEvent(p, mock)).toMatchObject({ released: [1], held: [] })
})
it('holds a dirty baseline without changing files or notifying another task', async () => {
  const { p, root, mock, sent } = scenario()
  writeFileSync(join(root, 'preserved.txt'), 'changed')
  expect(await nativeEvent(p, mock)).toMatchObject({ released: [], held: [1] })
  expect(sent).toEqual([])
  expect(withDb(p.db, (db) => db.tickets()[0].stage)).toBe('build')
})
it('does not release a busy workspace', async () => {
  const { p, mock } = scenario('canceled', 'owner', true)
  expect((await nativeEvent(p, mock)).held).toEqual([1])
})
it('ignores status events not issued by the owner', async () => {
  const { p, mock } = scenario('done', 'bot')
  expect(await nativeEvent(p, mock)).toMatchObject({ released: [], held: [] })
})
it('preserves a paused workspace without claiming acceptance', async () => {
  const { p, mock } = scenario('planned')
  expect((await nativeEvent(p, mock)).released).toEqual([1])
  const t = withDb(p.db, (db) => db.tickets()[0])
  expect(t.stage).toBe('paused')
  expect(t.pausedWorkspace.kind).toBe('primary')
  expect(t.workspace).toBeUndefined()
})
it('never treats manual closure as successful completion of a dependency', () => {
  const p = sandbox()
  const t = sample(2, {
    dependsOn: [1],
    dependencyVersions: { 1: 1 },
    slotWait: { dev: { resources: ['service-read:localhost/x'] } },
  })
  const prior = sample(1, { stage: 'done', externalClosure: true })
  const evaluate = () =>
    withDb(p.db, (db) =>
      available(
        db,
        { projects: {}, environments: {}, 'account-pools': {} },
        { tickets: [prior, t], held: {}, meta: {} },
      ),
    )
  expect(evaluate()).toHaveLength(0)
  prior.externalClosure = false
  expect(evaluate()).toHaveLength(1)
  expect(overlap('service-read:localhost/x', 'service-read:localhost/x')).toBe(false)
  expect(overlap('service:localhost', 'service-read:localhost/x')).toBe(true)
})
it('requires local opt-in before processing workspace events', async () => {
  expect(
    (
      await nativeEvent(sandbox(), async () => {
        throw Error('forbidden')
      })
    ).enabled,
  ).toBe(false)
})
