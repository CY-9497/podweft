import { it, expect } from 'vitest'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { sandbox, sample, insert } from './fixture'
import { saveResources, resourceView } from '../engine/resources'
import { type Row, withDb, writeFileAtomic } from '../engine/store'
import { identity, cleanUrl, names } from '../engine/config'
const site = 'https://one.example'
const pool = { key: site, domain: 'demo', name: '共享测试池', idle: '10', workers: '4', browsers: '2' }
const env = {
  key: 'test',
  entry: site,
  projects: 'sample',
  jenkins: 'https://ci.example',
  front: 'demo/web',
  back: 'demo/api',
  branchParameter: 'branch',
  k8s: 'https://k.example',
  ns: 'test',
  deployBack: 'api',
  nacos: 'https://config.example',
  space: 'testing',
  group: 'DEFAULT_GROUP',
  dataIds: 'a.properties，b.properties',
}
const account = { pool: site, login: 'example-user', password: 'mock/value', alias: 'mock', on: true }
const key = identity('demo', account.login)
// Snapshot the common, home-independent initial configuration once. Every
// scenario still has its own real SQLite file, project path and writes.
let seed: { files: [string, Buffer][]; db: Buffer } | undefined
function setup() {
  const p = sandbox()
  const project = {
    key: 'sample',
    name: '示例项目',
    env: 'test',
    repo: p.base,
    branch: 'main',
    mine: 'dev',
    remote: 'origin',
    aliases: '演示',
    pool: site,
  }
  const view = () => resourceView(p)
  const put = (kind: string, fields: Row, create = true, rev = view().rev) =>
    saveResources(p, { kind, fields, create, rev, confirmed: true })
  const edit = (fields: Row, rev?: string) =>
    put('account', { ...view().accounts[0], on: true, ...fields }, false, rev)
  const hold = (event: string) =>
    withDb(p.db, (db) => db.put('hold:' + key, { reason: 'unknown', event }), 'write')
  const get = (name: string) => JSON.parse(readFileSync(join(p.base, name + '.json'), 'utf8'))
  if (!seed) {
    put('pool', pool)
    put('env', env)
    put('account', account)
    const files = names.map((name) => name + '.json').filter((name) => existsSync(join(p.base, name)))
    seed = { db: readFileSync(p.db), files: files.map((name) => [name, readFileSync(join(p.base, name))]) }
  } else {
    writeFileSync(p.db, seed.db)
    for (const [name, contents] of seed.files) writeFileSync(join(p.base, name), contents, { flag: 'wx' })
  }
  put('project', project)
  return { p, view, put, edit, get, hold, project }
}
it('round trips projects, environments, and policy without exposing credentials', () => {
  const { view, get } = setup()
  expect(view()).toMatchObject({
    limit: 4,
    projects: [{ mine: 'dev', branch: 'main', env: 'test' }],
    envs: [{ back: '/job/demo/job/api/', dataIds: 'a.properties, b.properties' }],
  })
  expect(JSON.stringify(view())).not.toContain(account.password)
  expect(get('environments').systems['podweft-test-k8s'].mutation).toBe('ask-each-time')
  expect(cleanUrl('https://example.org/a?token=test')).toBe('')
  expect(cleanUrl('https://user:dummy@example.org/')).toBe('')
})
it('prevents stale writes without clearing a password containing a slash', () => {
  const { view, edit, get } = setup(),
    old = view()
  edit({ alias: 'new', on: false })
  expect(view().accounts[0]).toMatchObject({ state: '停用', alias: 'new' })
  expect(get('account-pools').pools[site][0]).toBe(account.login + '/' + account.password)
  expect(() => edit({ on: true }, old.rev)).toThrow(
    expect.objectContaining({ code: 'config_stale', message: expect.stringContaining('刷新') }),
  )
  edit({ password: 'changed' })
  expect(get('account-pools').pools[site][0]).toBe(account.login + '/changed')
})
it('keeps resources on active work and preserves the workspace baseline', () => {
  const { view, edit, put, p, project } = setup()
  insert(
    p,
    sample(1, {
      projectId: 'sample',
      environment: 'test',
      jobs: { qa: { role: 'qa', accountPool: site, resources: [key] } },
    }),
  )
  expect(view().jobs[0].account).toBe(account.login)
  expect(view().accounts[0].state).toBe('占用中')
  edit({ alias: '在用时改备注', password: 'changed' })
  expect(() => edit({ login: 'different', password: 'another' })).toThrow('正在使用')
  expect(() => put('project', { ...project, mine: 'another' }, false)).toThrow(
    expect.objectContaining({ code: 'project_busy', item: 1, message: expect.stringContaining('基线') }),
  )
  expect(() => put('env', { ...env, note: 'new' }, false)).toThrow('环境')
})
it('honours shared-domain status and rejects a stale review', () => {
  const { view, edit, put, hold } = setup(),
    other = 'https://two.example'
  put('pool', { ...pool, key: other })
  put('account', { ...account, login: account.login.toUpperCase(), pool: other })
  expect(view().accounts[0].shared).toBe(2)
  expect(() => edit({ on: false })).toThrow('其他站点')
  edit({ on: false, confirmDomain: true })
  expect(view().accounts.map((a) => a.state)).toEqual(['停用', '停用'])
  hold('event1')
  const rev = view().rev
  hold('event2')
  expect(() => edit({ review: 'available', confirmDomain: true }, rev)).toThrow('刷新')
  expect(() => edit({ review: 'available' })).toThrow('其他站点')
  edit({ review: 'available', confirmDomain: true })
  expect(view().accounts.every((r) => r.state === '可用')).toBe(true)
})
it('retains the original URL when editing a shared environment', () => {
  const { get, p, put, view } = setup()
  const doc = get('environments')
  doc.environments.other = structuredClone(doc.environments.test)
  writeFileSync(join(p.base, 'environments.json'), JSON.stringify(doc))
  put('env', { ...env, k8s: 'https://second.example', ns: 'changed' }, false)
  expect(view().envs[0]).toMatchObject({ ns: 'changed', k8s: 'https://second.example' })
  expect(view().envs[1].k8s).toBe(env.k8s)
})
it('restores both SQLite state and files after a partial write failure', () => {
  const { view, p } = setup(),
    before = view()
  let count = 0
  expect(() =>
    saveResources(
      p,
      {
        kind: 'pool',
        create: true,
        confirmed: true,
        rev: before.rev,
        fields: { ...pool, workers: '2', key: 'https://new.example' },
      },
      (file, data) => {
        if (++count === 2) throw Error('fixture write failure')
        writeFileAtomic(file, data)
      },
    ),
  ).toThrow('fixture write failure')
  expect(view()).toEqual(before)
})
it('won’t overwrite malformed or duplicated pool entries', () => {
  const { p, view, put } = setup()
  expect(() => put('pool', { ...pool, key: site + ':443/' })).toThrow()
  writeFileSync(join(p.base, 'account-pools.json'), '{"pools":{},"pools":{}}')
  expect(view).toThrow('重复')
})
it('enabling an account publishes one pending notification for its waiter', () => {
  const { p, edit, hold } = setup()
  hold('previous')
  insert(
    p,
    sample(1, {
      priority: 'P1',
      coordinatorChat: 'test-chat',
      accountWait: { qa: { role: 'Tester', pool: site, resources: [] } },
    }),
  )
  edit({ review: 'available' })
  edit({ alias: 'new' })
  const list = withDb(p.db, (db) => db.all("SELECT data FROM config WHERE name LIKE 'wake:%'"))
  expect(list).toHaveLength(1)
  expect(JSON.parse(list[0].data)).toMatchObject({
    status: 'pending',
    target: { item: 1, job: 'qa', version: 1, coordinatorChat: 'test-chat' },
  })
})
