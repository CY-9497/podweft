import { it, expect } from 'vitest'
import { preset, canDecide, validAuthority, permitted } from '../engine/authority'
import { LEAD } from '../engine/labels'

it('defaults to no delegated choices and limits each role to its own work', () => {
  expect(preset(0)).toEqual({ level: 0, scopes: [] })
  expect(permitted('前端工程师', 2)).not.toContain('prototype')
  expect(permitted(LEAD, 2)).toContain('repair')
  expect(validAuthority({ level: 1, scopes: ['repair'] }, LEAD)).toBe(false)
  expect(validAuthority({ level: 2, scopes: ['operations'] }, LEAD)).toBe(false)
  expect(validAuthority({ level: 1, scopes: [] }, LEAD)).toBe(true)
  expect(canDecide(preset(1), 'testing', 'low', true)).toBe(true)
  expect(canDecide(preset(1), 'testing', 'high', true)).toBe(false)
  expect(canDecide(preset(1), 'testing', 'low', false)).toBe(false)
  expect(canDecide(preset(2), 'architecture', 'high', true)).toBe(true)
  expect(canDecide(preset(2), 'architecture', 'low', false)).toBe(false)
})

import { sandbox, sample, insert } from './fixture'
import { withDb } from '../engine/store'
import { authorityView, effective } from '../engine/authority'
import { teamAuthority, ticketAuthority, snapshotAuthority } from '../engine/authority-store'
import { readCards } from '../engine/ledger'
const config = {
  version: 1,
  settings: {
    teams: ['Demo'],
    templates: [
      {
        roles: [
          { on: true, name: LEAD, authority: preset(1) },
          { on: true, name: '测试工程师', authority: preset(1, '测试工程师') },
        ],
      },
    ],
  },
}
const publish = { team: 0, version: 1, revision: 0, confirmed: true as const }
it('publishes only saved roles and freezes initial authority across later team changes', () => {
  const p = sandbox()
  const read = () => withDb(p.db, (db) => snapshotAuthority(db))
  expect(authorityView(read(), true)).toMatchObject({ level: 0, source: 'default' })
  expect(teamAuthority(p.db, config, publish)).toMatchObject({ revision: 1, team: 'Demo' })
  const old = read()
  expect(effective(old).level).toBe(1)
  expect(teamAuthority(p.db, config, publish)).toMatchObject({ error: 'stale' })
  expect(teamAuthority(p.db, config, { ...publish, version: 0, revision: 1 })).toMatchObject({
    error: 'stale',
  })
  expect(teamAuthority(p.db, config, { ...publish, enabled: false, revision: 1 })).toMatchObject({
    revision: 2,
  })
  expect(effective(read()).level).toBe(0)
  expect(effective(old).level).toBe(1)
  expect(effective(old, '测试工程师').scopes).toContain('testing')
})
it('changes one open request, detects stale editors, preserves history and cannot grant to closed or native-only tickets', () => {
  const p = sandbox()
  teamAuthority(p.db, config, publish)
  const before = withDb(p.db, (db) => snapshotAuthority(db))
  insert(p, sample(1, { authority: before }), sample(2, { authority: before }), sample(3, { stage: 'done' }))
  const input = { item: 1, revision: 0, version: 1, authority: preset(2), confirmed: true as const }
  expect(ticketAuthority(p, input)).toMatchObject({ level: 2, source: 'ticket', revision: 1 })
  expect(ticketAuthority(p, { ...input, authority: preset(0) })).toMatchObject({ error: 'stale' })
  expect(ticketAuthority(p, { ...input, item: 3 })).toMatchObject({ error: 'closed' })
  expect(ticketAuthority(p, { ...input, item: 99 })).toMatchObject({ error: 'closed' })
  expect(readCards(p, 'run', 1)).toMatchObject({ authority: { level: 2 }, decisionLog: [{ kind: 'grant' }] })
  expect(readCards(p, 'detail', 2)).toMatchObject({ authority: { level: 1 }, decisionLog: [] })
  expect(ticketAuthority(p, { ...input, authority: null, revision: 1 })).toMatchObject({
    source: 'team',
    level: 1,
  })
  expect(withDb(p.db, (db) => db.tickets()[0].rev)).toBe(1)
  expect(
    ticketAuthority(p, { ...input, revision: 2, authority: { level: 1, scopes: ['repair'] } }),
  ).toMatchObject({ error: 'invalid' })
})

it('respects manual closure in the host, keeps precise integer data when reopening and shows the scope of the override', () => {
  const p = sandbox()
  insert(p, sample(1))
  withDb(
    p.db,
    (db) => {
      db.run("INSERT INTO config VALUES ('bot','lead')")
      db.run("UPDATE tickets SET data=json_set(data,'$.stamp',132765486513254628)")
    },
    'write',
  )
  const path = p.cache + '/bot-items.sqlite'
  withDb(
    path,
    (db) =>
      db.db.exec(
        "CREATE TABLE items(number INTEGER,owner_bot_id TEXT,status TEXT,version INTEGER);INSERT INTO items VALUES(1,'lead','done',4)",
      ),
    'create',
  )
  const input = { item: 1, version: 1, revision: 0, authority: preset(1), confirmed: true as const }
  expect(ticketAuthority(p, input)).toEqual({ error: 'closed' })
  withDb(path, (db) => db.run("UPDATE items SET status='in_progress',version=5"), 'write')
  expect(ticketAuthority(p, input)).toMatchObject({ level: 1 })
  expect(withDb(p.db, (db) => db.one('SELECT data from tickets')?.data)).toContain('132765486513254628')
  expect(readCards(p, 'run', 1)).toMatchObject({ decisionLog: [{ scopes: preset(1).scopes }] })
})

it('returns only JSON fields to Orca for unconfigured teams, historical decisions and native-only cards', () => {
  const p = sandbox()
  insert(p, sample(1))
  withDb(
    p.db,
    (db) => {
      db.run(
        'INSERT INTO native VALUES(?,?,?)',
        2,
        JSON.stringify({ item: 2, title: 'native', status: 'planned', updated: '2025-12-30T00:00:00Z' }),
        4,
      )
      const records = [
        { op: 'authority', level: 1 },
        { op: 'review', step: 'prototype' },
        { op: 'answer', choice: 'approve', verified: true, replyRef: 'user_a', request: 'a' },
      ]
      records.forEach((e, i) =>
        db.run('INSERT INTO events VALUES(?,?,?,?)', 'e' + i, 1, '2026-01-01T00:00:00Z', JSON.stringify(e)),
      )
    },
    'write',
  )
  const jsonOnly = (value: unknown) => expect(value).toStrictEqual(JSON.parse(JSON.stringify(value)))
  jsonOnly(readCards(p, 'list'))
  for (const id of [1, 2]) {
    jsonOnly(readCards(p, 'run', id))
    jsonOnly(readCards(p, 'detail', id))
  }
  jsonOnly(ticketAuthority(p, { confirmed: true, item: 1, version: 1, revision: 0, authority: preset(1) }))
})
