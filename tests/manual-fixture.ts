import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { canonicalJson, digest, withDb, type Row } from '../engine/store'
import { sandbox, sample, insert } from './fixture'
export function scenario(status: string = 'done', actor = 'owner', busy = false) {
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
  return { p, root, first, next, sent, mock }
}
