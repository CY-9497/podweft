import { it, expect, vi, afterEach } from 'vitest'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { withDb } from '../engine/store'
import { usage } from '../engine/usage'
import { idle } from '../engine/manual-policy'
import { contextLoad } from '../scheduler/session-policy'
import { probe } from '../scheduler/efficiency'
import { sandbox } from './fixture'
import { checkSessions, sessionPath } from '../host/sessions'

afterEach(() => vi.unstubAllEnvs())
it('separates activity, token ownership, context, manual release and optional signals on older schemas', () => {
  const p = sandbox(),
    file = sessionPath(p.cache)
  vi.stubEnv('ORCA_USER_DATA_PATH', p.cache)
  expect(checkSessions(p.cache).status).toBe('missing')
  expect(existsSync(file)).toBe(false)
  withDb(
    file,
    (db) => {
      db.db.exec(
        'PRAGMA user_version=912; CREATE TABLE journal_items(session_id,kind,payload_json,private_name); CREATE TABLE agent_session_records(session_id,private_column)',
      )
      db.run(
        "INSERT INTO journal_items VALUES('a','turn',?,NULL)",
        JSON.stringify({ body: { startedAt: 100, completedAt: 200 } }),
      )
      db.run("INSERT INTO journal_items VALUES('a','tool-call','{}',NULL)")
    },
    'create',
  )
  const before = readFileSync(file)
  const report = checkSessions(p.cache)
  expect(report).toMatchObject({
    status: 'limited',
    userVersion: 912,
    features: {
      activity: true,
      context: false,
      threads: false,
      notices: false,
      signals: false,
      settlement: false,
    },
  })
  expect(JSON.stringify(report)).not.toContain('private')
  const stats = usage(p, new Map([['a', new Set([1])]]), new Map(), 1).stats.get('a')
  expect(stats).toMatchObject({ activity: { tools: 1, turns: 1 }, execution: { windows: [[100, 200]] } })
  expect(stats?.usage).toBeUndefined()
  expect(contextLoad('a')).toBeUndefined()
  expect(probe('a', new Date(0).toISOString())).toBeNull()
  expect(idle(p.cache, { item: 1, stage: 'done', title: 'work', coordinatorChat: 'a' })).toBe(false)
  expect(readFileSync(file)).toEqual(before)
})
it('reports capability loss without dropping unrelated usage, rejecting ambiguous settled state', () => {
  const p = sandbox(),
    file = sessionPath(p.cache)
  withDb(
    file,
    (db) => {
      db.db.exec(
        'CREATE TABLE journal_items(session_id,codex_thread_id);CREATE TABLE agent_session_records(session_id,record_json)',
      )
      db.run("INSERT INTO journal_items VALUES('a','test-thread')")
      db.run(
        "INSERT INTO agent_session_records VALUES('a',?)",
        JSON.stringify({ lastTurn: { state: 'settled' } }),
      )
      db.run("INSERT INTO agent_session_records VALUES('a','malformed')")
    },
    'create',
  )
  writeFileSync(
    join(p.cache, 'orca-codex-usage.json'),
    JSON.stringify({ sessions: [{ sessionId: 'test-thread', totalTokens: 111 }] }),
  )
  expect(checkSessions(p.cache)).toMatchObject({
    status: 'limited',
    features: { activity: false, threads: true, settlement: true },
  })
  expect(usage(p, new Map([['a', new Set([1])]]), new Map(), 1).stats.get('a')?.usage.total).toBe(111)
  expect(idle(p.cache, { item: 1, stage: 'done', title: 'work', coordinatorChat: 'a' })).toBe(false)
})
it('recognizes independent capabilities at unknown versions and rejects unrelated and corrupt files', () => {
  const p = sandbox(),
    file = sessionPath(p.cache)
  withDb(file, (db) => db.db.exec('CREATE TABLE other(private);'), 'create')
  expect(checkSessions(p.cache).status).toBe('incompatible')
  withDb(
    file,
    (db) =>
      db.db.exec(
        'PRAGMA user_version=9999; CREATE TABLE journal_items(session_id,kind,payload_json,codex_thread_id,ordinal,hidden,message_role);CREATE TABLE agent_session_records(session_id,record_json)',
      ),
    'write',
  )
  expect(checkSessions(p.cache)).toMatchObject({ status: 'ready', issues: [], userVersion: 9999 })
  writeFileSync(file, 'not a database')
  expect(checkSessions(p.cache).status).toBe('unavailable')
})
