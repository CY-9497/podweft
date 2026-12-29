import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sandbox, insert, sample } from './fixture'
import { destinationLabel, authorizePush, executePush, previewPush, revokePush } from '../engine/publication'
import { withDb } from '../engine/store'
import { randomUUID } from 'node:crypto'
function repo() {
  const p = sandbox(),
    repo = join(p.home, '本地 repo'),
    origin = join(p.home, 'remote.git')
  const cmd = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', windowsHide: true }).trim()
  cmd('init', '--bare', '-q', origin)
  cmd('init', '-b', 'dev', '-q', repo)
  const git = (...a: string[]) => cmd('-C', repo, ...a)
  const commit = (message: string) => {
    writeFileSync(join(repo, 'main.ts'), message)
    git('add', 'main.ts')
    git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', message)
    return git('rev-parse', 'HEAD')
  }
  const base = commit('base')
  git('remote', 'add', 'origin', origin)
  git('push', '-q', 'origin', 'dev')
  const head = commit('new feature')
  const chat = randomUUID()
  const r = '代码审查工程师'
  const t = sample(1, {
    mode: 'delivery',
    stage: 'done',
    projectId: 'test',
    candidate: 'v1',
    build: { candidate: 'v1', head, version: 1 },
    testRef: 'msg_qa',
    workspace: { base, head, commits: [head], branch: 'dev', path: repo, mode: 'write' },
    teamScope: { team: 'a', bots: { [r]: { id: 'b', name: 'reviewer' } } },
    chats: { [r]: chat },
    codeReview: {
      version: 1,
      head,
      candidate: 'v1',
      status: 'passed',
      required: true,
      ref: 'msg_cr',
      evidence: 'ok',
    },
  })
  insert(p, t)
  const project = { root: repo, personalBranch: 'dev', integrationBranch: 'main', remote: 'origin' }
  writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ projects: { test: project } }))
  const update = () =>
    withDb(p.db, (db) => db.run('UPDATE tickets SET data=? WHERE id=1', JSON.stringify(t)), 'write')
  const plan = previewPush(p.db, 1)
  const grant = () => authorizePush(p.db, 1, plan.digest, true)
  return { git, t, p, head, base, chat, grant, update, plan, commit, origin }
}
it('requires panel confirmation tied to one reviewed version and the actual reviewer, pushes only once', () => {
  const { git, p, chat, head, base, plan, grant } = repo()
  expect(plan.commits).toEqual([head])
  expect(() => executePush(p.db, 1, chat)).toThrow()
  expect(() => authorizePush(p.db, 1, plan.digest, false)).toThrow()
  grant()
  revokePush(p.db, 1, plan.digest)
  expect(() => executePush(p.db, 1, chat)).toThrow()
  grant()
  expect(() => executePush(p.db, 1, 'other')).toThrow()
  expect(git('rev-parse', 'origin/dev')).toBe(base)
  expect(executePush(p.db, 1, chat).head).toBe(head)
  expect(git('ls-remote', 'origin', 'refs/heads/dev')).toContain(head)
  expect(() => executePush(p.db, 1, chat)).toThrow()
}, 30000)
it('rejects mixed batches, failed review and changed tips', () => {
  const { p, update, t, commit, grant } = repo()
  t.workspace.commits = []
  update()
  expect(() => previewPush(p.db, 1)).toThrow()
  t.workspace.commits = [t.workspace.head]
  t.codeReview.status = 'blocked'
  update()
  expect(() => previewPush(p.db, 1)).toThrow()
  t.codeReview.status = 'passed'
  update()
  commit('another task')
  expect(grant).toThrow()
}, 30000)
it('refuses changed remote or unexpected destination after authorization', () => {
  const { p, git, chat, grant, head, origin } = repo()
  grant()
  git('remote', 'set-url', '--push', 'origin', origin + '2')
  expect(() => executePush(p.db, 1, chat)).toThrow()
  git('remote', 'set-url', '--push', 'origin', origin)
  git('push', '-q', 'origin', head + ':refs/heads/dev')
  expect(() => executePush(p.db, 1, chat)).toThrow()
}, 30000)

it('shows only the repository identity, excluding URL credentials and query parameters', () => {
  expect(destinationLabel('https://name:example@forge.example.org/team/demo.git?ref=x')).toBe(
    'forge.example.org/team/demo.git',
  )
  expect(destinationLabel('git@code.example.org:org/project.git')).toBe('code.example.org/org/project.git')
})
