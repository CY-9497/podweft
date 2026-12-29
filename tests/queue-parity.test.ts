import { expect, it } from 'vitest'
import { basename, join, sep } from 'node:path'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { tempHome, sandbox, sample, insert } from './fixture'
import { available } from '../engine/queue'
import { withDb, type Ticket } from '../engine/store'
import { resources, config, bytes } from '../engine/config'
import { Connection } from '../scheduler/runtime'
import { available as cliReady, rows } from '../scheduler/rd'
import { plan } from '../scheduler/schedule'
import { status, ready, assigned_login } from '../scheduler/account_pool'
import { permits, unmet } from '../engine/queue-policy'

it('does not grant jobs from an incomplete native mirror or an unversioned dependency', () => {
  const t = sample(1, { dependsOn: [2] })
  expect(permits(t, { title: t.title })).toBe(false)
  expect(unmet(t, new Map([[2, sample(2, { stage: 'done', version: undefined })]]))).toEqual([2])
})

function setup(extra: Partial<Ticket>[] = []) {
  const p = sandbox(),
    root = join(p.home, '开发 工作区')
  const tickets = extra.map((e, i) =>
    sample(i + 1, { priority: 'P1', projectId: 'demo', coordinatorChat: 'c' + i, ...e }),
  )
  insert(p, ...tickets)
  const configure = (path = root + sep) =>
    writeFileSync(
      join(p.base, 'projects.json'),
      JSON.stringify({ projects: { demo: { root: path } }, policy: { maxExecutors: 1 } }),
    )
  configure()
  const check = () => {
    const view = withDb(p.db, (db) => available(db, config(bytes(p)), resources(db)))
    const cli = new Connection(p.db)
    try {
      expect(cliReady(cli, rows(cli))).toEqual(view)
      return view.map((d) => [d.item, d.job])
    } finally {
      cli.finish(false)
    }
  }
  return { p, tickets, root, configure, check }
}
it('keeps a busy Windows workspace fenced regardless of trailing separators', () => {
  const { p, root, configure, check } = setup([{}, { workspaceWait: { mode: 'write' } }])
  withDb(
    p.db,
    (db) =>
      db.run(
        "UPDATE tickets SET data=json_set(data,'$.workspace',json(?)) WHERE id=1",
        JSON.stringify({ path: root, mode: 'write' }),
      ),
    'write',
  )
  for (const path of [
    root,
    root + sep,
    root.replaceAll('\\', '/') + '/',
    ...(process.platform === 'win32' ? [root.toUpperCase()] : []),
  ]) {
    configure(path)
    expect(check()).toEqual([])
  }
})
it('fences a project registered through the Windows TEMP alias in both queue adapters', () => {
  const { p, root, configure, check } = setup([{}, { workspaceWait: { mode: 'write' } }])
  mkdirSync(root)
  // On hosted Windows runners tmpdir() can use RUNNER~1 even when Git
  // and the scheduler store the long user profile path in the ticket.
  const fromEnv = join(tempHome(p.home), basename(root))
  const fromGit = realpathSync.native(root)
  for (const [project, lease] of [
    [fromEnv, fromGit],
    [fromGit, fromEnv],
  ]) {
    configure(project)
    withDb(
      p.db,
      (db) =>
        db.run(
          "UPDATE tickets SET data=json_set(data,'$.workspace',json(?)) WHERE id=1",
          JSON.stringify({ path: lease, mode: 'write' }),
        ),
      'write',
    )
    expect(check()).toEqual([])
  }
})
it('does not let an empty recovery marker suppress just the worker decision', () => {
  const { check } = setup([{ recoveryLimit: {}, slotWait: { qa: { resources: [] } } }])
  expect(check()).toEqual([[1, 'qa']])
})
it('keeps unrelated work available when a paused request names an invalid pool', () => {
  const pool = 'https://demo.invalid'
  const { check, p } = setup([
    { stage: 'paused', accountWait: { qa: { resources: [], pool } } },
    { workspaceWait: { mode: 'read' } },
  ])
  writeFileSync(
    join(p.base, 'account-pools.json'),
    JSON.stringify({ authDomain: 'local', pools: { [pool]: ['one/fixture', 'one/fixture'] } }),
  )
  expect(check()).toEqual([[2, 'workspace']])
})
it('orders the integration lane ahead of workspace grants, and retains paused write fences', () => {
  const { check, p } = setup([
    { workspaceWait: { mode: 'read' } },
    { stage: 'integrate' },
    { stage: 'paused', integrationOwner: true, workspace: { mode: 'write' } },
  ])
  expect(check()).toEqual([])
  withDb(p.db, (db) => db.run('DELETE FROM tickets WHERE id=3'), 'write')
  expect(check()).toEqual([[2, 'integrate']])
})
it('uses a stable tie break, respects manual holds and versioned dependencies', () => {
  const w = { resources: ['service:local/dev'], since: 1 }
  const { p, check } = setup([
    { stage: 'done' },
    { dependsOn: [1], dependencyVersions: { 1: 1 }, slotWait: { z: w, a: w } },
    { slotWait: { m: w } },
  ])
  expect(check()).toEqual([[2, 'a']])
  withDb(
    p.db,
    (db) => db.run("UPDATE tickets SET data=json_set(data,'$.externalClosure',1) WHERE id=1"),
    'write',
  )
  expect(check()).toEqual([[3, 'm']])
  withDb(
    p.db,
    (db) =>
      db.run('INSERT INTO native VALUES(?,?,1)', 3, JSON.stringify({ title: 'Sample', status: 'paused' })),
    'write',
  )
  expect(check()).toEqual([])
})
it('never allocates half of a pair and does not mutate live tickets during preview', () => {
  const pool = 'https://demo.invalid'
  const { p, tickets, check } = setup([
    { accountWait: { qa: { resources: [], pool, accountCount: 2, since: 1 } } },
    { slotWait: { dev: { resources: [], since: 3 } } },
  ])
  const accounts = (users: string[]) =>
    writeFileSync(
      join(p.base, 'account-pools.json'),
      JSON.stringify({ authDomain: 'local', pools: { [pool]: users.map((u) => u + '/fixture') } }),
    )
  accounts(['one'])
  expect(check()).toEqual([[2, 'dev']])
  const first = new Connection(p.db)
  try {
    expect(ready(first, tickets)).toEqual([])
    expect(status(first, tickets).ready).toEqual([])
  } finally {
    first.finish(false)
  }
  accounts(['one', 'two'])
  expect(check()).toEqual([[1, 'qa']])
  const db = new Connection(p.db),
    before = JSON.stringify(tickets)
  try {
    expect(plan(db, tickets)[0][1]).toHaveLength(2)
    expect(ready(db, tickets)).toEqual([1])
    const active = sample(3, { jobs: { dev: { role: 'demo', resources: [] } } })
    expect(ready(db, [...tickets, active])).toEqual([])
    const id = status(db, tickets).pools[pool][1]
    expect(assigned_login(db, { accountPool: pool, account: id })).toMatchObject({
      user: 'two',
      origin: pool,
    })
    expect(JSON.stringify(status(db, tickets))).not.toContain('fixture')
    expect(JSON.stringify(tickets)).toBe(before)
  } finally {
    db.finish(false)
  }
})
