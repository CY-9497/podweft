import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { nativeEvent } from '../engine/native'
import { canonicalJson, digest, withDb, type Row } from '../engine/store'
import { available, overlap, pending } from '../engine/queue'
import { readCards } from '../engine/ledger'
import { sandbox, sample, insert } from './fixture'
function scenario(status: string = 'done', actor = 'owner', busy = false) {
  const p = sandbox(),
    root = join(p.home, 'demo'),
    first = randomUUID(),
    next = randomUUID()
  mkdirSync(root)
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'test')
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '--allow-empty',
    '-qm',
    'base',
  )
  const head = git('rev-parse', 'HEAD')
  const project = {
    name: '临时项目',
    root,
    personalBranch: 'test',
    integrationBranch: 'main',
    environment: 'e',
  }
  const runtime = { mode: 'single', services: ['localhost/9001'] }
  const projectId = 'demo'
  const policyHash = digest(canonicalJson({ ...project, id: projectId, runtime }))
  writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ projects: { demo: project } }))
  writeFileSync(join(p.base, 'environments.json'), JSON.stringify({ environments: { e: runtime } }))
  writeFileSync(join(p.base, 'manual-workspace-events.enabled'), '')
  writeFileSync(join(root, 'preserved.txt'), 'existing work')
  const workspace = {
    head,
    kind: 'primary',
    branch: 'test',
    mode: 'write',
    path: root,
    preserved: { 'preserved.txt': digest('existing work') },
  }
  const a = sample(1, {
    coordinatorChat: first,
    projectId,
    policyHash,
    workspace,
    startedNative: true,
    nativeVersion: 1,
  })
  const b = sample(2, { coordinatorChat: next, projectId, policyHash, workspaceWait: { mode: 'write' } })
  insert(p, a, b)
  withDb(
    p.db,
    (db) => {
      db.run("INSERT INTO config VALUES ('bot','lead')")
      for (const t of [a, b])
        db.run(
          'INSERT INTO native VALUES(?,?,1)',
          t.item,
          JSON.stringify({ status: 'working', chat: t.coordinatorChat, title: t.title }),
        )
    },
    'write',
  )
  withDb(
    join(p.cache, 'bot-items.sqlite'),
    (db) => {
      db.db.exec(
        'CREATE TABLE items(uid,owner_bot_id,number,status,version,updated_at,title,chat_id); CREATE TABLE item_events(id,item_uid,kind,created_at,actor,data)',
      )
      for (const t of [a, b]) {
        const state = t === a ? status : 'working'
        db.run(
          "INSERT INTO items VALUES (?,'lead',?,?,2,1798440230581,?,?)",
          t.item,
          t.item,
          state,
          t.title,
          t.coordinatorChat!,
        )
        db.run(
          "INSERT INTO item_events VALUES (?,?,'status',1798440230581,?,?)",
          t.item,
          t.item,
          JSON.stringify({ kind: actor }),
          JSON.stringify({ to: state }),
        )
      }
    },
    'create',
  )
  withDb(
    join(p.cache, 'agent-session-domain.db'),
    (db) => {
      db.db.exec('CREATE TABLE agent_session_records(session_id,record_json)')
      for (const id of [first, next])
        db.run(
          'INSERT INTO agent_session_records VALUES (?,?)',
          id,
          JSON.stringify({ lastTurn: { state: busy && id === first ? 'running' : 'settled' } }),
        )
    },
    'create',
  )
  const sent: string[][] = []
  const mock = async (...args: string[]): Promise<Row> => {
    if (args[0] === 'bot') return { bot: '研发总负责人', chats: [{ id: first }, { id: next }] }
    sent.push(args)
    return { status: 'accepted', receipt: { orcaSessionId: next, requestId: 'local-fixture' } }
  }
  return { p, root, next, sent, mock }
}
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
