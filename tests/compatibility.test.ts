import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { readCards } from '../engine/ledger'
import { probeSchema } from '../engine/schema'
import { withDb, type Paths, type Row } from '../engine/store'
import { onboarding } from '../host/onboarding'
import { insert, sample, sandbox } from './fixture'

const itemsPath = (p: Paths) => join(p.cache, 'bot-items.sqlite')
const status = { app: { running: true }, runtime: { appVersion: '4.8.200-pre' }, target: { kind: 'local' } }
async function preview(p: Paths, roster: Row = { bots: [] }, runtime: Row = status) {
  const run = vi.fn(async (...args: string[]) => (args[0] === 'status' ? runtime : roster))
  const storage = { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
  const { readiness } = await onboarding(p, storage, run, join('skills', 'rd-orchestrator'))
  expect(storage.set).not.toHaveBeenCalled()
  expect(storage.delete).not.toHaveBeenCalled()
  return readiness
}

it('probes known fields and capabilities in-place without imposing a version ceiling or writing data', async () => {
  const p = sandbox()
  withDb(
    p.db,
    (db) => {
      db.put('local-customization', { private: 'do-not-echo' })
      db.db.exec('PRAGMA user_version=9999')
    },
    'write',
  )
  const file = itemsPath(p)
  withDb(
    file,
    (db) =>
      db.db.exec(
        'PRAGMA user_version=801;' +
          'CREATE TABLE items(uid,owner_bot_id,number,status,version,updated_at,title,chat_id,extension);' +
          'CREATE TABLE item_events(id,item_uid,kind,created_at,actor,data)',
      ),
    'create',
  )
  const before = [p.db, file].map((path) => readFileSync(path))
  const readiness = await preview(p)
  expect(readiness.compatibility).toEqual({
    state: { status: 'ready', userVersion: 9999, issues: [] },
    items: { status: 'ready', userVersion: 801, issues: [] },
    cli: { status: 'ready', version: '4.8.200' },
    sessions: { status: 'missing', issues: [] },
  })
  expect(readiness.ledger).toBe('ready')
  for (const [i, path] of [p.db, file].entries()) expect(readFileSync(path).equals(before[i])).toBe(true)
})

it('keeps historical boards readable and distinguishes status-only mirrors from manual event support', async () => {
  const p = sandbox()
  insert(p, sample())
  withDb(p.db, (db) => db.db.exec('ALTER TABLE native DROP COLUMN version'), 'write')
  withDb(
    itemsPath(p),
    (db) => db.db.exec('CREATE TABLE items(owner_bot_id,number,status,version,updated_at)'),
    'create',
  )
  expect(await preview(p)).toMatchObject({
    ledger: 'unknown',
    canStart: false,
    compatibility: {
      state: { status: 'limited', userVersion: 0, issues: ['native.version'] },
      items: {
        status: 'limited',
        issues: ['items.uid', 'items.title', 'items.chat_id', 'item_events'],
      },
    },
  })
  expect(readCards(p, 'list')).toMatchObject({ cards: [{ item: 1 }] })
})

it('only reports known identifiers when incompatible schemas include private names and values', async () => {
  const p = sandbox()
  withDb(p.db, (db) => db.db.exec('ALTER TABLE tickets RENAME COLUMN data TO private_column'), 'write')
  withDb(itemsPath(p), (db) => db.db.exec('CREATE TABLE private_table(secret)'), 'create')
  const readiness = await preview(p)
  expect(readiness.compatibility).toMatchObject({
    state: { status: 'incompatible', issues: ['tickets.data'] },
    items: { status: 'incompatible', issues: expect.arrayContaining(['items']) },
  })
  expect(JSON.stringify(readiness)).not.toContain('private')
})

it('recognizes incompatible positional writes and non-unique claims before sending the first task', () => {
  const p = sandbox()
  withDb(
    p.db,
    (db) => db.db.exec('ALTER TABLE config RENAME TO previous_config; CREATE TABLE config(data,name);'),
    'write',
  )
  expect(withDb(p.db, (db) => probeSchema(db, 'state'))).toMatchObject({
    status: 'limited',
    issues: ['config.layout', 'config.primaryKey'],
  })
})

it('does not create missing files, repair unreadable databases or expose malformed CLI output', async () => {
  const p = sandbox(false)
  writeFileSync(itemsPath(p), 'private text, not sqlite')
  const readiness = await preview(p, { bots: [{ id: 'secret-id', name: { confidential: true } }] })
  expect(readiness).toMatchObject({
    cli: false,
    canStart: false,
    compatibility: {
      state: { status: 'missing' },
      items: { status: 'unavailable' },
      cli: { status: 'incompatible', issue: 'bots[].name' },
    },
  })
  expect(JSON.stringify(readiness)).not.toMatch(/secret-id|confidential|private text/)
  expect(existsSync(p.db)).toBe(false)
  expect(readFileSync(itemsPath(p), 'utf8')).toBe('private text, not sqlite')
})

it('accepts a legacy runtime without metadata, rejecting a remote target or an offline runtime', async () => {
  const p = sandbox(false)
  const roster = { bots: [] }
  const check = async (runtime: Row) => (await preview(p, roster, runtime)).compatibility.cli
  expect(await check({ app: { running: true } })).toEqual({ status: 'ready' })
  expect(await check({ ...status, runtime: { appVersion: 'private' } })).toEqual({ status: 'ready' })
  expect(await check({ ...status, target: { kind: 'remote' } })).toEqual({
    status: 'incompatible',
    issue: 'target.kind',
  })
  expect(await check({ app: { running: false } })).toEqual({ status: 'unavailable' })
})

it('keeps history readable but disables initial dispatch if text keys cannot be stored', () => {
  const p = sandbox()
  withDb(
    p.db,
    (db) =>
      db.db.exec(
        'ALTER TABLE events RENAME TO previous_events; CREATE TABLE events(token INTEGER PRIMARY KEY,item INTEGER,ts TEXT,data TEXT);' +
          'ALTER TABLE config RENAME TO previous_config; CREATE TABLE config(name INTEGER PRIMARY KEY,data TEXT);',
      ),
    'write',
  )
  expect(withDb(p.db, (db) => probeSchema(db, 'state'))).toMatchObject({
    status: 'limited',
    issues: ['events.token.type', 'config.name.type'],
  })
  expect(readCards(p, 'list')).toMatchObject({ cards: [] })
})
it('does not report a healthy runtime if the CLI loses contact after listing bots', async () => {
  const p = sandbox()
  const run = vi.fn().mockResolvedValueOnce({ bots: [] }).mockRejectedValueOnce(Error('timeout'))
  const { readiness } = await onboarding(
    p,
    { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
    run,
    join('skills', 'rd-orchestrator'),
  )
  expect(readiness).toMatchObject({
    cli: false,
    canStart: false,
    compatibility: { cli: { status: 'unavailable' } },
  })
})
