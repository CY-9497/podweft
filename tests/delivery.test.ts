import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { describe, expect, it, vi } from 'vitest'
import * as delivery from '../scheduler/delivery'
import { macTreeInUse } from '../scheduler/mac-process'
import { key } from '../scheduler/fields'
import { fingerprint, registry } from '../scheduler/projects'
import { fresh } from '../scheduler/rd'
import { Connection, git, Path } from '../scheduler/runtime'
import type { TransitionTask } from '../scheduler/transition-types'
import { sandbox, stamp } from './fixture'

// Only the platform-specific process probe is simulated. Git, SQLite and queue
// selection use the same code as the local scheduler, in a separate sandbox.
const usingTree = vi.hoisted(() => vi.fn<(dir: unknown) => boolean>(() => false))
vi.mock('../scheduler/runtime', async (original) => ({
  ...(await original<typeof import('../scheduler/runtime')>()),
  processUsing: usingTree,
}))

const developer = '后端工程师'
const message = '实现查询'
const ref = 'receipt:api'
const source = { candidate: 'v1', validation: 'source' }
function setup(db: Connection, root: string, base: string) {
  mkdirSync(root)
  git(root, 'init', '-b', 'dev')
  git(root, 'config', 'user.name', 'Delivery Test')
  git(root, 'config', 'user.email', 'delivery@example.invalid')
  git(root, 'config', 'commit.gpgsign', 'false')
  git(root, 'config', 'core.hooksPath', join(base, 'no-hooks'))
  writeFileSync(join(root, '.gitignore'), 'ignored.txt\n')
  writeFileSync(join(root, 'protected.txt'), 'private')
  git(root, 'add', '.')
  git(root, 'commit', '-m', '初始化')
  const head = git(root, 'rev-parse', 'HEAD')
  git(root, 'update-ref', 'refs/remotes/origin/main', head)
  const project = {
    name: 'Demo',
    root,
    environment: 'lab',
    personalBranch: 'dev',
    integrationBranch: 'main',
    remote: 'origin',
    temporaryBranchPrefix: 'test',
    autoCommit: true,
    autoCleanup: true,
    protected: ['protected.txt'],
  }
  writeFileSync(
    join(base, 'projects.json'),
    JSON.stringify({
      projects: { demo: project },
      policy: { localHosts: ['labhost'] },
    }),
  )
  writeFileSync(
    join(base, 'environments.json'),
    JSON.stringify({
      environments: { lab: { mode: 'single', services: ['labhost/8080'], nginx: 'proxy' } },
    }),
  )
  const policyHash = fingerprint(registry(db, 'demo'))
  function task(item: number): TransitionTask {
    const t: TransitionTask = fresh({ item, title: '查询', project: 'Demo', criteria: ['list'] }, stamp)
    return Object.assign(t, {
      stage: 'build' as const,
      projectId: 'demo',
      policyHash,
      environment: 'lab',
      coordinatorChat: 'lead',
      dataScope: 'demo/item-' + item,
      skillVersion: { team: 'team-1' },
    })
  }
  return { db, root, head, task, t: task(1) }
}

function projectTest(name: string, run: (fixture: ReturnType<typeof setup>) => void) {
  it(
    name,
    async () => {
      // Give the worker a turn to deliver results between synchronous Git scenarios.
      await setImmediate()
      const paths = sandbox()
      const db = new Connection(paths.db)
      usingTree.mockReturnValue(false)
      try {
        run(setup(db, join(paths.home, 'sample repo'), paths.base))
      } finally {
        db.finish(false)
      }
    },
    90000,
  )
}

function job(root: string) {
  return { role: developer, ref, chat: 'dev-chat', resources: [key('file:' + root)] }
}

describe('project ownership and workspaces', () => {
  projectTest(
    'shares readers, queues writes, then grants the new baseline',
    ({ db, root, head, t, task }) => {
      expect(delivery.inspect(registry(db, 'demo'))).toMatchObject({
        clean: true,
        branch: 'dev',
        commit: head,
        localTracking: head,
      })
      const a = task(2),
        b = task(3),
        rows = [a, b, t]
      delivery.assign(db, a, { mode: 'read' }, rows)
      delivery.assign(db, b, { mode: 'read' }, rows)
      const request = { mode: 'write', branch: 'dev', reviewed: true }
      delivery.handle(db, t, { op: 'workspace', ...request }, rows)
      expect(t.workspace).toBeUndefined()
      expect(t.workspaceWait).toEqual({ owners: [2, 3], mode: 'write', branch: 'dev' })
      a.stage = b.stage = 'done'
      delivery.assign(db, t, request, rows)
      expect(t.workspaceWait).toBeUndefined()
      expect(t.waitingGrant).toBe(true)
      expect(t.workspace).toMatchObject({
        kind: 'primary',
        mode: 'write',
        head,
        path: String(Path(root).resolve()),
      })
      delivery.assign(db, t, { mode: 'read' }, rows)
      expect(t.workspace?.mode).toBe('write')
    },
  )

  projectTest('requires explicit authorization and preserves external changes', ({ db, root, t }) => {
    expect(() => delivery.assign(db, t, { mode: 'write', branch: 'dev' }, [t])).toThrow(/授权/)
    expect(() => delivery.assign(db, t, { mode: 'write', branch: 'main', reviewed: true }, [t])).toThrow(
      /非公共/,
    )
    writeFileSync(join(root, 'local.txt'), 'mine')
    delivery.assign(db, t, { mode: 'write' }, [t])
    expect(() => delivery.resource_keys(db, t, { role: developer }, [key('file:' + root)])).toThrow(
      /保留已有/,
    )
    delivery.candidate(db, t, source)
    expect(t.build).toMatchObject({ localBaseline: expect.stringMatching(/^[a-f0-9]{64}$/) })
    writeFileSync(join(root, 'local.txt'), 'changed')
    expect(() => delivery.verify(db, t)).toThrow(/已有文件发生变化/)
  })

  projectTest('blocks an external commit until explicitly adopted', ({ db, root, t, head }) => {
    delivery.assign(db, t, { mode: 'write' }, [t])
    git(root, 'commit', '--allow-empty', '-m', '外部提交')
    const actual = git(root, 'rev-parse', 'HEAD')
    expect(() => delivery.verify(db, t)).toThrow(/提交基线/)
    const event = { op: 'adopt', previous: head, head: actual, reviewed: true } as const
    expect(() => delivery.handle(db, t, { ...event, previous: actual }, [t])).toThrow(/提交变化/)
    delivery.handle(db, t, event, [t])
    expect(t.workspace?.head).toBe(actual)
    writeFileSync(join(root, 'protected.txt'), 'changed')
    git(root, 'commit', '-am', '外部修改')
    expect(() =>
      delivery.handle(
        db,
        t,
        {
          ...event,
          previous: actual,
          head: git(root, 'rev-parse', 'HEAD'),
        },
        [t],
      ),
    ).toThrow(/受保护文件/)
    expect(t.workspace?.head).toBe(actual)
  })
})

describe('commit and candidate evidence', () => {
  projectTest(
    'checks every target before staging and preserves literal filenames',
    ({ db, root, t, head }) => {
      delivery.assign(db, t, { mode: 'write' }, [t])
      const file = 'query [v1].ts'
      writeFileSync(join(root, file), 'ok')
      writeFileSync(join(root, 'other.txt'), 'unrelated')
      t.jobs.api = job(join(root, file))
      const submit = (files: string[], text = message) =>
        delivery.commit(db, t, { job: 'api', files, message: text })
      expect(() => submit([file], 'commit')).toThrow(/中文说明/)
      expect(() => submit([file, 'protected.txt'])).toThrow(/受保护/)
      expect(() => submit([file, 'other.txt'])).toThrow(/写入范围/)
      expect(() => submit(['../outside.txt'])).toThrow(/相对文件路径/)
      expect(git(root, 'diff', '--cached', '--name-only')).toBe('')
      expect(() => delivery.candidate(db, t, source)).toThrow(/未提交变更/)
      submit([file])
      const next = git(root, 'rev-parse', 'HEAD')
      expect(next).not.toBe(head)
      expect(t.workspace).toMatchObject({ head: next, commits: [next] })
      expect(t.jobs.api).toMatchObject({ commits: [next] })
      expect(git(root, 'show', '--format=', '--name-only', 'HEAD')).toBe(file)
      expect(readFileSync(join(root, 'other.txt'), 'utf8')).toBe('unrelated')
    },
  )

  projectTest('binds self-verification to the exact code and consumes proof only once', ({ db, root, t }) => {
    delivery.assign(db, t, { mode: 'write' }, [t])
    delivery.plan_check(t, {
      verification: 'self',
      validation: 'source',
      risk: 'low',
      role: developer,
      note: '仅查询',
    })
    const j = (t.jobs.api = job(root))
    const file = join(root, 'query.ts')
    const submit = () => delivery.commit(db, t, { job: 'api', files: ['query.ts'], message })
    writeFileSync(file, 'first')
    expect(submit).toThrow(/同版自测/)
    delivery.observe(db, t, { job: 'api', point: 'before', ref })
    delivery.observe(db, t, { job: 'api', point: 'after', ref })
    writeFileSync(file, 'second')
    expect(submit).toThrow(/同版自测/)
    writeFileSync(file, 'first')
    submit()
    delivery.inline_release(t, j, { evidence: '单测通过' })
    delete t.jobs.api
    delivery.candidate(db, t, source)
    expect(t.build).toMatchObject({
      candidate: 'v1',
      head: t.workspace?.head,
      evidence: '单测通过',
      skills: 'team-1',
    })
    expect(t.inlineProof).toBeUndefined()
    expect(t.testRef).toBe(ref)
    expect(() => delivery.candidate(db, t, source)).toThrow(/禁止沿用旧证据/)
  })

  projectTest('design verification permits only the reviewed document', ({ db, root, t }) => {
    delivery.assign(db, t, { mode: 'write' }, [t])
    t.strategy = { workType: 'research' }
    const request = { verification: 'design', documentOnly: true, document: 'docs/spec.md' }
    expect(() => delivery.plan_check(t, { ...request, document: 'docs/../spec.md' })).toThrow(/Markdown/)
    delivery.plan_check(t, request)
    mkdirSync(join(root, 'docs'))
    const file = join(root, request.document)
    writeFileSync(file, 'draft')
    delivery.inline_release(t, { ...job(root), role: '架构师' }, { evidence: '设计完成' })
    writeFileSync(file, 'changed')
    expect(() => delivery.candidate(db, t, source)).toThrow(/文档已变更/)
    writeFileSync(file, 'draft')
    delivery.candidate(db, t, source)
    writeFileSync(join(root, 'other.ts'), 'change')
    expect(() => delivery.verify(db, t, true)).toThrow(/不得修改业务代码/)
  })
})

describe('integration and reclamation', () => {
  const parallel = { mode: 'write', parallel: true, note: '独立验证' }
  projectTest(
    'integrates a released lane and reclaims the merged tree only after macOS probes clear',
    ({ db, t, root, task, head }) => {
      const owner = task(2)
      const rows = [owner, t]
      delivery.assign(db, owner, { mode: 'write' }, rows)
      delivery.assign(db, t, parallel, rows)
      const tree = String(delivery.verify(db, t))
      expect(tree).not.toBe(root)
      writeFileSync(join(tree, 'query.ts'), 'ok')
      t.jobs.api = job(tree)
      delivery.commit(db, t, { job: 'api', message, files: ['query.ts'] })
      delete t.jobs.api
      t.candidate = 'v1'
      delivery.candidate(db, t, source)
      t.stage = 'integrate'
      expect(() => delivery.integrate(db, t, rows)).toThrow(/主工作区另有持有者/)
      expect(git(root, 'rev-parse', 'HEAD')).toBe(head)
      owner.stage = 'done'
      delivery.integrate(db, t, rows)
      expect(t).toMatchObject({
        stage: 'test',
        candidate: expect.stringMatching(/^integrated-1-/),
        integrationOwner: true,
        preIntegration: { candidate: 'v1' },
        temporary: { kind: 'temporary' },
        workspace: { kind: 'primary' },
      })
      expect(readFileSync(join(root, 'query.ts'), 'utf8')).toBe('ok')
      t.stage = 'done'
      expect(delivery.pending_tree(t)).toBe(true)
      expect(() => delivery.cleanup(db, t, { confirmed: false })).toThrow(/确认无占用/)
      // Git uses the actual sandbox. Only translate the path passed to the
      // Darwin process probe so this test also runs on Windows.
      const macPath = '/Users/开发 Team/' + tree.split(/[\\/]/).slice(-3).join('/')
      let state = 'command'
      usingTree.mockImplementation((dir) => {
        expect(String(dir)).toBe(tree)
        return macTreeInUse(macPath, (file, args) => {
          if (file === '/bin/ps')
            return {
              status: 0,
              stdout: state === 'command' ? ' 41 node ' + macPath + '/query.ts' : ' 1 /sbin/launchd',
              stderr: '',
            }
          if (file !== '/usr/sbin/lsof' || args.at(-1) !== macPath) throw Error('unexpected probe')
          if (state === 'file') return { status: 0, stdout: 'p41', stderr: '' }
          return { status: 1, stdout: '', stderr: state === 'unknown' ? 'permission denied' : '' }
        })
      })
      for (state of ['command', 'file', 'unknown']) {
        expect(() => delivery.cleanup(db, t, { confirmed: true })).toThrow(/进程引用/)
        expect(existsSync(tree)).toBe(true)
        expect(delivery.pending_tree(t)).toBe(true)
      }
      state = 'free'
      delivery.cleanup(db, t, { confirmed: true })
      expect(delivery.pending_tree(t)).toBe(false)
      expect(existsSync(tree)).toBe(false)
      expect(git(root, 'branch', '--list', 'test/1-v1')).toBe('')
      expect(git(root, 'branch', '--show-current')).toBe('dev')
    },
  )

  projectTest(
    'keeps unaccepted commits and ignored files, and rejects another ticket’s path',
    ({ db, t, task }) => {
      const owner = task(2)
      delivery.assign(db, owner, { mode: 'write' }, [owner])
      delivery.assign(db, t, parallel, [owner, t])
      const tree = String(delivery.verify(db, t))
      db.run('INSERT INTO tickets VALUES (?,?)', 3, JSON.stringify({ item: 3, temporary: { path: tree } }))
      t.stage = 'done'
      expect(() => delivery.cleanup(db, t, { confirmed: true })).toThrow(/另一事项/)
      writeFileSync(join(tree, 'ignored.txt'), 'output')
      expect(() => delivery.cleanup(db, t, { confirmed: true })).toThrow(/被忽略/)
      t.stage = 'build'
      t.jobs.api = job(tree)
      writeFileSync(join(tree, 'query.ts'), 'ok')
      delivery.commit(db, t, { job: 'api', message, files: ['query.ts'] })
      delete t.jobs.api
      t.stage = 'canceled'
      expect(() => delivery.cleanup(db, t, { confirmed: true })).toThrow(/未验收/)
      expect(existsSync(tree)).toBe(true)
    },
  )
})

projectTest(
  'leaves the primary tree unchanged on merge conflict and resets the stale verdict',
  ({ db, t, task, root }) => {
    const owner = task(2)
    const rows = [owner, t]
    delivery.assign(db, owner, { mode: 'write' }, rows)
    delivery.assign(db, t, { mode: 'write', parallel: true, note: '并行验证' }, rows)
    const tree = String(delivery.verify(db, t))
    writeFileSync(join(tree, 'query.ts'), 'incoming')
    t.jobs.api = job(tree)
    delivery.commit(db, t, { job: 'api', files: ['query.ts'], message })
    delete t.jobs.api
    delivery.candidate(db, t, source)
    t.stage = 'integrate'
    t.candidate = 'v1'
    t.testRef = ref
    t.evidence = '先前验收'
    writeFileSync(join(root, 'query.ts'), 'primary')
    git(root, 'add', 'query.ts')
    git(root, 'commit', '-m', '并行写入')
    owner.stage = 'done'
    expect(() => delivery.integrate(db, t, rows)).toThrow(/merge-tree/)
    expect(readFileSync(join(root, 'query.ts'), 'utf8')).toBe('primary')
    expect(delivery.clean(root)).toBe(true)
    delivery.handle(db, t, { op: 'reconcile-branch' }, rows)
    expect(t).toMatchObject({ stage: 'build', candidate: '', evidence: '', workspace: { kind: 'temporary' } })
    expect(t.testRef).toBeUndefined()
  },
)

describe('runtime and lease boundaries', () => {
  const runtimeDigest = 'a'.repeat(64)
  const component = { deployment: 'test', image: 'sha256:' + 'f'.repeat(64) }
  it('retains individual runtime proofs and rejects missing or nested proofs', () => {
    const runtime = { components: [component, { ...component, deployment: 'worker' }] }
    expect(delivery.proof({ runtime })).toEqual(runtime)
    expect(() => delivery.proof({ runtime: { ...component, image: [component.image] } })).toThrow(/需要文本/)
    expect(() => delivery.proof({ runtime: { components: [runtime] } })).toThrow(/多组件/)
    expect(() => delivery.proof({ runtime: { deployment: 'test' } })).toThrow(/进程或运行镜像/)
  })
  projectTest('checks runtime digest and exclusive data scope before accepting observations', ({ db, t }) => {
    delivery.assign(db, t, { mode: 'runtime' }, [t])
    expect(() => delivery.candidate(db, t, source)).toThrow(/SHA-256/)
    delivery.candidate(db, t, { candidate: 'v1', runtimeDigest })
    const role = '测试工程师'
    t.stage = 'test'
    t.tester = role
    const request = { role, environmentMode: 'exclusive', dataMode: 'write' as const }
    expect(() => delivery.resource_keys(db, t, request, ['data:demo/item-1'])).toThrow(/不能代替目标/)
    const resources = delivery.resource_keys(db, t, request, ['data:demo/entity'])
    expect(resources).toEqual([
      'data:demo/entity',
      'service:env/lab',
      'service:localhost/8080',
      'service-read:nginx/proxy',
      'data:demo/item-1',
    ])
    t.jobs.qa = { role, ref, resources, environmentMode: 'exclusive' }
    const observation = { job: 'qa', point: 'before', ref, runtime: { ...component, runtimeDigest } }
    expect(() => delivery.observe(db, t, { ...observation, runtime: component })).toThrow(/摘要不符/)
    delivery.observe(db, t, observation)
    expect(() => delivery.observe(db, t, observation)).toThrow(/已记录/)
    delivery.observe(db, t, { ...observation, point: 'after' })
    expect(t.jobs.qa.before).toEqual(t.jobs.qa.after)
  })
  it('reuses the original test prefix during takeover without authorizing other targets', () => {
    const t = Object.assign(fresh({ item: 5, title: '测试', project: 'Demo', criteria: ['a'] }, stamp), {
      projectId: 'demo',
      dataScope: 'demo/item-5',
      environment: 'lab',
      caseSource: { copyFrom: 'sample' },
    })
    const x = { dataMode: 'write' as const, environmentMode: 'exclusive' }
    const initial: string[] = [],
      takeover: string[] = []
    delivery.isolate_test_data(t, x, initial)
    delivery.isolate_test_data(t, x, takeover)
    expect(takeover).toEqual(initial)
    expect(x).toMatchObject({ testData: { prefix: expect.stringMatching(/^QA5-V1-/), copyFrom: 'sample' } })
    expect(() => delivery.isolate_test_data(t, x, ['data:demo/existing'])).toThrow(/已有数据/)
  })
})
