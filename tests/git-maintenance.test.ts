import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import * as maintenance from '../scheduler/git_maintenance'
import { assign } from '../scheduler/delivery-workspace'
import { fresh } from '../scheduler/task-card'
import { Connection, git, Path } from '../scheduler/runtime'
import { registry, fingerprint } from '../scheduler/projects'
import { versions } from '../scheduler/evolution'
import type { Task } from '../scheduler/delivery-types'
import { sandbox, stamp } from './fixture'

const request = { mode: 'write', branch: 'dev', reviewed: true }
const receipt = { ref: 'msg_job', receipt: 'msg_reply', note: '核实维护', reviewed: true }
function project(
  operation: 'createBranch' | 'history' | 'inspect',
  run: (db: Connection, t: Task, root: string, base: string, head: string) => void,
) {
  const p = sandbox()
  const root = join(String(Path(p.home).resolve()), 'app')
  mkdirSync(root)
  git(root, 'init', '-b', 'dev')
  git(root, 'config', 'user.name', 'Test')
  git(root, 'config', 'user.email', 'dev@example.invalid')
  git(root, 'config', 'commit.gpgsign', 'false')
  git(root, 'config', 'core.hooksPath', join(p.home, 'no-hooks'))
  git(root, 'commit', '--allow-empty', '-m', '基线')
  const base = git(root, 'rev-parse', 'HEAD')
  writeFileSync(join(root, 'query.ts'), 'first')
  git(root, 'add', 'query.ts')
  git(root, 'commit', '-m', '变更')
  const head = git(root, 'rev-parse', 'HEAD')
  const demo = {
    root,
    environment: 'dev',
    autoCommit: true,
    personalBranch: 'dev',
    integrationBranch: 'main',
  }
  writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ projects: { demo } }))
  writeFileSync(
    join(p.base, 'environments.json'),
    JSON.stringify({ environments: { dev: { mode: 'single', services: ['app'] } } }),
  )
  const db = new Connection(p.db)
  try {
    const t: Task = fresh({ item: 5, title: '本地维护', project: 'demo', criteria: ['git'] }, stamp)
    Object.assign(t, {
      projectId: 'demo',
      coordinatorChat: 'lead',
      stage: 'plan',
      policyHash: fingerprint(registry(db, 'demo')),
      strategy: { workType: 'maintenance', operation, branch: 'dev', newBranch: 'topic' },
    })
    run(db, t, root, base, head)
  } finally {
    db.finish(false)
  }
}

it('keeps maintenance isolated from business changes and verifies the new local branch', () => {
  project('createBranch', (db, t, root, base, head) => {
    expect(() => maintenance.guard(t, { op: 'candidate' })).toThrow(/本地 Git/)
    expect(() => assign(db, t, { ...request, parallel: true }, [t])).toThrow(/授权/)
    expect(() => assign(db, t, { ...request, branch: 'main' }, [t])).toThrow(/非公共/)
    assign(db, t, request, [t])
    const dispatch = { op: 'reserve', job: 'dev', role: '后端工程师' }
    expect(() => maintenance.guard(t, { ...dispatch, resources: ['slot:1'] })).toThrow(/额外资源/)
    expect(maintenance.guard(t, dispatch)).toBeNull()
    expect(() => maintenance.guard(t, { op: 'checked', completed: true })).toThrow(/补记/)
    git(root, 'branch', 'topic', base)
    expect(() => maintenance.complete(db, t, { ...receipt, head }, stamp)).toThrow(/指向不符/)
    git(root, 'branch', '-f', 'topic', head)
    expect(() => maintenance.complete(db, t, { ...receipt, head, receipt: receipt.ref }, stamp)).toThrow(
      /原岗位回复/,
    )
    maintenance.complete(db, t, { ...receipt, head }, stamp)
    expect(t).toMatchObject({
      stage: 'done',
      candidate: head,
      verification: { kind: 'maintenance' },
      maintenance: { newBranch: 'topic', before: head, after: head, receipt: receipt.receipt },
    })
    expect(versions(db, t.item)).toMatchObject([{ result: 'PASS', head, validation: 'git' }])
    expect(git(root, 'branch', '--show-current')).toBe('dev')
  })
}, 25000)

it('rejects staged drift and duplicate maintenance receipts', () => {
  project('inspect', (db, t, root, _, head) => {
    assign(db, t, request, [t])
    db.execute('INSERT INTO tickets VALUES (?,?)', [
      1,
      JSON.stringify({ item: 1, maintenance: { receipt: receipt.receipt } }),
    ])
    expect(() => maintenance.complete(db, t, { ...receipt, head }, stamp)).toThrow(/另一维护/)
    writeFileSync(join(root, 'query.ts'), 'changed')
    git(root, 'add', 'query.ts')
    expect(() => maintenance.complete(db, t, { ...receipt, head }, stamp)).toThrow(/暂存/)
    expect(t.stage).toBe('plan')
  })
}, 20000)

it('accepts an equivalent history only when the base is older and the branch stays local', () => {
  project('history', (db, t, root, base, head) => {
    expect(() => assign(db, t, { ...request, base: head }, [t])).toThrow(/祖先/)
    git(root, 'update-ref', 'refs/remotes/origin/dev', head)
    expect(() => assign(db, t, { ...request, base }, [t])).toThrow(/已推送/)
    git(root, 'update-ref', 'refs/remotes/origin/dev', base)
    assign(db, t, { ...request, base }, [t])
    expect(() => maintenance.verify_history(root, head, head, base)).toThrow(/线性/)
    git(root, 'commit', '--amend', '-m', '重新整理')
    const after = git(root, 'rev-parse', 'HEAD')
    maintenance.complete(db, t, { ...receipt, head: after }, stamp)
    expect(t.maintenance).toMatchObject({ before: head, base, after, commits: [after] })
    writeFileSync(join(root, 'query.ts'), 'changed')
    git(root, 'commit', '-am', '内容不同')
    expect(() => maintenance.verify_history(root, head, git(root, 'rev-parse', 'HEAD'), base)).toThrow(/tree/)
  })
}, 25000)

it('reconciles a closed maintenance card against the previous accepted version and matching decision only', () => {
  project('history', (db, t, root, base, before) => {
    t.version = 2
    git(root, 'commit', '--amend', '-m', '重新整理')
    const head = git(root, 'rev-parse', 'HEAD')
    const event = { ...receipt, head, base, before, branch: 'dev', misappliedReply: 'msg_misapplied' }
    const reconcile = () => maintenance.reconcile(db, t, event, [t], stamp)
    expect(reconcile).toThrow(/原生已关闭/)
    db.execute('INSERT INTO native VALUES (?,?,?)', [
      t.item,
      JSON.stringify({ status: 'done', chat: t.coordinatorChat, title: t.title }),
      8,
    ])
    expect(reconcile).toThrow(/原验收/)
    db.execute('INSERT INTO config VALUES (?,?)', [
      'delivery:5:1',
      JSON.stringify({ result: 'PASS', version: 1, head: before }),
    ])
    t.review = { steps: [], accepted: { plan: { request: 'review', version: 2, artifact: 'plan.md' } } }
    expect(reconcile).toThrow(/历史决策/)
    const decision = { version: 2, step: 'plan', replyRef: event.misappliedReply, id: 'review' }
    Object.assign(t, { decisions: [decision] })
    reconcile()
    expect(t).toMatchObject({
      stage: 'done',
      review: { accepted: {} },
      nativeVersion: 8,
      maintenance: { operation: 'history', before, after: head, base },
    })
    expect(decision).toHaveProperty('superseded')
    expect(versions(db, t.item)).toHaveLength(1)
  })
}, 25000)
