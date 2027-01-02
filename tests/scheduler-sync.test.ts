import { describe, expect, it } from 'vitest'
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { insert, sandbox, sample } from './fixture'
import { schedulerSync } from '../host/scheduler-sync'
import { withDb, writeFileAtomic } from '../engine/store'
import { diagnostics } from '../host/diagnostics'

function fixture(writer = writeFileAtomic) {
  const paths = sandbox()
  const root = join(paths.home, 'bundle')
  const local = join(paths.home, '.agents', 'skills', 'rd-orchestrator')
  cpSync('skills/rd-orchestrator', root, { recursive: true })
  cpSync(root, local, { recursive: true })
  const storage = new Map()
  const api = schedulerSync(
    paths,
    root,
    {
      async get(k) {
        return storage.get(k)
      },
      async set(k, v) {
        storage.set(k, v)
      },
      async delete(k) {
        storage.delete(k)
      },
    },
    writer,
  )
  return { api, paths, root, local, storage }
}
const engine = 'scripts/engine.cjs'
const guide = 'SKILL.md'
const reference = 'references/actions.md'
const read = (dir: string, name: string) => readFileSync(join(dir, name), 'utf8')
const change = (dir: string, name: string) => writeFileSync(join(dir, name), read(dir, name) + '\n// change')
describe('shared scheduler upgrades', () => {
  it('distinguishes customization, known upgrades and concurrent changes without exposing the files', async () => {
    const { paths, root, api, local, storage } = fixture()
    await api.recordInstall()
    change(local, reference)
    change(root, engine)
    change(local, guide)
    change(root, guide)
    change(root, guide)
    const data = await diagnostics(paths.home, root, {
      async get(key) {
        return storage.get(key)
      },
    })
    expect(data.versions).toMatchObject({
      references: { custom: 1 },
      scripts: { update: 1 },
      skill: { conflict: 1 },
    })
    expect(JSON.stringify(data)).not.toContain('actions.md')
    const plan = await api.preview()
    expect(plan.conflicts).toEqual([guide])
    expect(await api.apply({ confirmed: true, rev: plan.rev })).toBe('updated')
    expect((await api.preview()).conflicts).toEqual([guide])
  })
  it('requires a current explicit single-file reset, and only reads changed bundle members', async () => {
    const { api, local, root, paths } = fixture()
    change(local, reference)
    change(local, guide)
    const { rev } = await api.preview()
    const input = { rev, name: reference }
    expect(await api.inspect({ ...input, name: '../SKILL.md' })).toBeNull()
    expect(await api.inspect({ ...input, name: engine })).toBeNull()
    expect(await api.inspect(input)).toMatchObject({
      local: read(local, reference),
      builtin: read(root, reference),
    })
    expect(await api.resetFile({ ...input, confirmed: false })).toBe('conflict')
    expect(await api.resetFile({ ...input, name: '../SKILL.md', confirmed: true })).toBe('blocked')
    change(local, reference)
    expect(await api.resetFile({ ...input, confirmed: true })).toBe('conflict')
    const reset = { ...input, rev: (await api.preview()).rev, confirmed: true }
    expect(await api.resetFile(reset)).toBe('updated')
    expect(read(local, reference)).toBe(read(root, reference))
    expect(read(local, guide)).not.toBe(read(root, guide))
    const next = await api.preview()
    insert(paths, sample(1, { jobs: { dev: { role: 'Dev' } } }))
    expect(await api.resetFile({ rev: next.rev, name: guide, confirmed: true })).toBe('busy')
    expect(read(local, guide)).not.toBe(read(root, guide))
  })
  it('waits for every assignment and only consumes the confirmed update once', async () => {
    const { api, root, paths, local } = fixture()
    await api.recordInstall()
    change(root, engine)
    const jobs = { a: { role: 'QA' } }
    insert(paths, sample(1, { jobs }), sample(2, { jobs }))
    const { rev } = await api.preview()
    expect(await api.apply({ rev, confirmed: true, defer: true })).toBe('queued')
    expect(await api.cancel('another-window')).toBe(false)
    withDb(paths.db, (db) => db.run('DELETE FROM tickets WHERE id=1'), 'write')
    expect(await api.resume()).toBe(false)
    expect(read(local, engine)).not.toBe(read(root, engine))
    // The developer has released the slot but the lead still has to dispatch QA.
    withDb(
      paths.db,
      (db) =>
        db.run(
          'UPDATE tickets SET data=? WHERE id=2',
          JSON.stringify(sample(2, { run: 'active', stage: 'test' })),
        ),
      'write',
    )
    expect(await api.resume()).toBe(false)
    expect(read(local, engine)).not.toBe(read(root, engine))
    withDb(paths.db, (db) => db.run('DELETE FROM tickets'), 'write')
    expect(await api.resume()).toBe(true)
    expect(read(local, engine)).toBe(read(root, engine))
    expect(api.status()).toBeUndefined()
    change(root, engine)
    expect(await api.resume()).toBe(false)
    expect(read(local, engine)).not.toBe(read(root, engine))
  })
  it('updates at a recorded report block only when every linked chat has settled', async () => {
    const { paths, api, root, local } = fixture()
    await api.recordInstall()
    change(root, engine)
    const t = sample(1, {
      run: 'run_1',
      stage: 'test',
      mode: 'report',
      candidate: 'missing-host',
      currentPhase: 'check',
      evidence: 'host unavailable',
      coordinatorChat: 'lead',
      usedChats: ['qa'],
      assessment: { candidate: 'missing-host', version: 1, testRef: null, result: 'BLOCKED' },
    })
    insert(paths, t)
    const plan = await api.preview()
    expect(plan.busy).toBe(true)
    const file = join(paths.cache, 'agent-session-domain.db')
    const record = (state: string) => JSON.stringify({ lastTurn: { state } })
    withDb(
      file,
      (db) => {
        db.db.exec('CREATE TABLE agent_session_records(session_id,record_json)')
        db.run(
          'INSERT INTO agent_session_records VALUES(?,?),(?,?)',
          'lead',
          record('settled'),
          'qa',
          record('running'),
        )
      },
      'create',
    )
    expect(await api.apply({ confirmed: true, rev: plan.rev, defer: true })).toBe('queued')
    expect(await api.resume()).toBe(false)
    withDb(file, (db) => db.run('UPDATE agent_session_records SET record_json=?', record('settled')), 'write')
    for (const delta of [
      { projectId: 'prod' },
      { mode: 'delivery' },
      { jobs: { x: { role: 'QA' } } },
      { candidate: 'different' },
      { checkStop: { x: { role: 'QA' } } },
      { coordinatorChat: 'unknown' },
      { workspace: { mode: 'write' } },
    ]) {
      withDb(
        paths.db,
        (db) => db.run('UPDATE tickets SET data=?', JSON.stringify({ ...t, ...delta })),
        'write',
      )
      expect(await api.resume()).toBe(false)
    }
    withDb(paths.db, (db) => db.run('UPDATE tickets SET data=?', JSON.stringify(t)), 'write')
    expect(await api.resume()).toBe(true)
    expect(api.status()).toBeUndefined()
    expect(read(local, engine)).toBe(read(root, engine))
    expect(withDb(paths.db, (db) => db.tickets())).toEqual([t])
  })
  it.each(['bundle', 'local'])('requires a new confirmation after a queued %s change', async (side) => {
    const { api, root, paths, local } = fixture()
    await api.recordInstall()
    change(root, engine)
    insert(paths, sample(1, { jobs: { a: { role: 'QA' } } }))
    const { rev } = await api.preview()
    await api.apply({ rev, confirmed: true, defer: true })
    change(side === 'bundle' ? root : local, reference)
    withDb(paths.db, (db) => db.run('DELETE FROM tickets'), 'write')
    expect(await api.resume()).toBe(true)
    expect(api.status()?.state).toBe('review')
    expect(await api.resume()).toBe(false)
    expect(read(local, engine)).not.toBe(read(root, engine))
    expect(await api.cancel(api.status()!.id)).toBe(true)
    expect(api.status()).toBeUndefined()
  })
  it('recognizes an installed version, preserves edits and never exposes local content', async () => {
    const { api, root, local } = fixture()
    await api.recordInstall()
    for (const name of [guide, engine, reference]) change(root, name)
    writeFileSync(join(local, reference), 'private example')
    writeFileSync(join(local, 'references/extra.md'), 'unrelated')
    const plan = await api.preview()
    expect(plan.files).toContainEqual({ name: reference, action: 'keep' })
    expect(JSON.stringify(plan)).not.toContain('private example')
    expect(await api.apply({ rev: plan.rev, confirmed: true })).toBe('updated')
    for (const name of [guide, engine]) expect(read(local, name)).toBe(read(root, name))
    expect(read(local, reference)).toBe('private example')
    expect(read(local, 'references/extra.md')).toBe('unrelated')
    expect((await api.preview()).files).toEqual([{ name: reference, action: 'keep' }])
    change(root, engine)
    expect((await api.preview()).files).toContainEqual({ name: engine, action: 'update' })
  })
  it('refuses stale previews, unconfirmed writes, and assignments started after preview', async () => {
    const { paths, api, root, local } = fixture()
    await api.recordInstall()
    change(root, engine)
    const { rev } = await api.preview()
    expect(await api.apply({ rev, confirmed: false })).toBe('conflict')
    change(local, reference)
    expect(await api.apply({ rev, confirmed: true })).toBe('conflict')
    const again = await api.preview()
    insert(paths, sample(1, { jobs: { qa: { role: 'QA' } } }))
    expect(await api.apply({ rev: again.rev, confirmed: true })).toBe('busy')
    expect((await api.preview()).busy).toBe(true)
    expect(read(local, engine)).not.toBe(read(root, engine))
  })
  it('never partially upgrades a customized executable set or follows a redirected directory', async () => {
    const { api, root, local } = fixture()
    change(local, engine)
    writeFileSync(join(root, 'scripts/new.js'), 'new')
    const plan = await api.preview()
    expect(plan.blocked).toBe(true)
    expect(await api.apply({ rev: plan.rev, confirmed: true })).toBe('blocked')
    expect(existsSync(join(local, 'scripts/new.js'))).toBe(false)
    const other = sandbox()
    mkdirSync(join(other.home, '.agents'))
    symlinkSync(join(local, '..'), join(other.home, '.agents/skills'), 'junction')
    expect(
      (await schedulerSync(other, root, { async get() {}, async set() {}, async delete() {} }).preview())
        .blocked,
    ).toBe(true)
  })
  it('rolls back replacements and additions if a later file cannot be written', async () => {
    let count = 0
    const { api, root, local } = fixture((file, data) => {
      if (++count === 3) throw Error('locked')
      writeFileAtomic(file, data)
    })
    await api.recordInstall()
    change(root, guide)
    change(root, engine)
    change(root, reference)
    writeFileSync(join(root, 'references/aaa.md'), 'added')
    const { rev } = await api.preview()
    expect(await api.apply({ rev, confirmed: true })).toBe('rolledBack')
    expect(count).toBeGreaterThan(2)
    expect(existsSync(join(local, 'references/aaa.md'))).toBe(false)
    for (const name of [guide, engine, reference])
      expect(read(local, name)).toBe(read('skills/rd-orchestrator', name))
  })
})

it('offers the bundled review entry only for the current verified update, even if idle sync is queued', async () => {
  const { api, paths, root, local } = fixture()
  await api.recordInstall()
  change(root, engine)
  const before = read(local, engine)
  let plan = await api.preview()
  expect(await api.reviewEntry(plan.rev)).toBeNull()
  insert(paths, sample(1, { jobs: { editor: { role: 'custom:编辑' } } }))
  plan = await api.preview()
  expect(plan.canReviewWithBundle).toBe(true)
  expect(await api.apply({ rev: plan.rev, confirmed: true, defer: true })).toBe('queued')
  expect(await api.reviewEntry(plan.rev)).toBe(join(root, 'scripts', 'rd.cjs'))
  expect(read(local, engine)).toBe(before)
  expect(api.status()?.state).toBe('waiting')
  change(root, engine)
  expect(await api.reviewEntry(plan.rev)).toBeNull()
  change(local, engine)
  plan = await api.preview()
  expect(plan.blocked).toBe(true)
  expect(await api.reviewEntry(plan.rev)).toBeNull()
})

it('clears a local engine patch conflict only after explicit restoration and keeps other edits', async () => {
  const { api, root, local } = fixture()
  await api.recordInstall()
  change(local, engine)
  change(local, guide)
  const plan = await api.preview()
  expect(plan.conflicts).toEqual([engine])
  expect(await api.apply({ rev: plan.rev, confirmed: true })).toBe('blocked')
  expect(await api.resetFile({ rev: plan.rev, name: engine, confirmed: true })).toBe('updated')
  expect(read(local, engine)).toBe(read(root, engine))
  expect(read(local, guide)).not.toBe(read(root, guide))
  expect((await api.preview()).conflicts).toEqual([])
})
