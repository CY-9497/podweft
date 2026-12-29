import { expect, it, vi, afterEach } from 'vitest'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apply, ask, busy, dispatch_guard, guard, target } from '../scheduler/ops_guard'
import { answer } from '../scheduler/approval'
import { fresh } from '../scheduler/task-card'
import { ledger } from '../scheduler/runtime'
import { sandbox } from './fixture'

const request = {
  op: 'ops-review',
  targetEnv: 'sit',
  system: 'jenkins',
  component: 'backend',
  operation: 'deploy',
  revision: 'a'.repeat(40),
  change: 'release',
  impact: 'test users',
} as const
const k8s = { ...request, system: 'k8s', operation: 'restart', revision: 'sha256:' + '2'.repeat(64) }
function scenario() {
  const paths = sandbox()
  const t = fresh({ item: 1, project: 'test', title: 'test', criteria: ['A'] }, '2026-01-01')
  Object.assign(t, {
    stage: 'build',
    run: 'run_1',
    projectId: 'demo',
    coordinatorChat: 'original',
    candidate: 'candidate',
  })
  const cfg = {
    environments: {
      sit: {
        mode: 'single',
        services: ['site/app'],
        entry: 'https://test.invalid',
        systems: {
          jenkins: { site: 'ci', jobs: { backend: '/job/build/' } },
          k8s: { site: 'cluster', namespace: 'ns', workloads: { backend: 'svc' } },
        },
      },
    },
    systems: {
      ci: { url: 'https://jenkins.invalid', access: 'read-only' },
      cluster: { url: 'https://cluster.invalid', workspace: 'team', cluster: 'demo' },
    },
  }
  writeFileSync(
    join(paths.base, 'projects.json'),
    JSON.stringify({ projects: { demo: { environment: 'sit' } } }),
  )
  const save = () => writeFileSync(join(paths.base, 'environments.json'), JSON.stringify(cfg))
  save()
  const db = ledger(paths.base)
  const approve = () => {
    ask(db, t, request)
    const id = t.approval!.id
    answer(t, { request: id, choice: 'approve', replyRef: 'msg_approve', note: 'one change' })
    return { ...request, op: 'ops-take' as const, request: id }
  }
  return { db, t, cfg, save, approve }
}
afterEach(() => vi.useRealTimers())
it('keeps remote sites read-only in role requests and rejects disguised authorizations', () => {
  expect(dispatch_guard({ op: 'reserve', system: 'K8s', environmentMode: 'read' })).toBeNull()
  expect(() =>
    dispatch_guard({ op: 'reserve', system: 'Jenkins', environmentMode: 'read', dataMode: 'write' }),
  ).toThrow('只读')
  for (const resources of [['builder:jenkins/site'], ['service:Kubernetes/ns'], ['deploy:service']]) {
    expect(() => dispatch_guard({ op: 'reserve', resources })).toThrow('ops-review')
  }
  expect(() => dispatch_guard({ op: 'reserve', operation: 'restart' })).toThrow('ops-review')
})
it('binds approvals to registered sites, workloads and exact immutable revisions', () => {
  const { db, t, cfg, save } = scenario()
  try {
    expect(target(db, t, request)).toMatchObject({ job: '/job/build/', site: 'https://jenkins.invalid' })
    expect(target(db, t, k8s)).toMatchObject({
      deployment: 'svc',
      cluster: 'demo',
      workspace: 'team',
      namespace: 'ns',
    })
    expect(() => target(db, t, { ...k8s, revision: 'latest' })).toThrow('完整目标镜像')
    expect(() => target(db, t, { ...request, revision: 'main' })).toThrow('完整目标 Git')
    expect(() => target(db, t, { ...request, component: 'frontend' })).toThrow('Jenkins 作业')
    cfg.systems.ci.access = 'admin'
    save()
    expect(() => target(db, t, request)).toThrow('保持只读')
  } finally {
    db.finish(false)
  }
})
it('permits a single take by the same Run and keeps an uncertain execution locked until a matching result', () => {
  const { db, t, approve, cfg, save } = scenario()
  try {
    const take = approve()
    expect(busy(t)).toMatchObject({ request: take.request })
    expect(() => guard(t, { op: 'build' })).toThrow('待取用')
    for (const field of ['run', 'stage', 'coordinatorChat', 'candidate', 'version']) {
      const changed = { ...t, [field]: 'different' }
      expect(() => apply(db, changed, take, [t])).toThrow('禁止沿用批准')
    }
    cfg.environments.sit.systems.jenkins.jobs.backend = '/job/another/'
    save()
    expect(() => apply(db, t, take, [t])).toThrow('禁止沿用批准')
    cfg.environments.sit.systems.jenkins.jobs.backend = '/job/build/'
    save()
    const other = {
      ...t,
      item: 2,
      jobs: { qa: { role: 'Tester', ref: 'msg_qa', resources: ['service-read:site/app'] } },
    }
    expect(() => apply(db, t, take, [t, other])).toThrow('目标环境正在使用')
    apply(db, t, take, [t])
    expect(busy(t)).toMatchObject({
      request: take.request,
      resources: ['service:env/sit', 'service:site/app'],
    })
    expect(() => apply(db, t, take, [t])).toThrow('已取用')
    expect(() => guard(t, { op: 'cancel' })).toThrow('执行结果待核对')
    const result = { op: 'ops-result', request: take.request, outcome: 'failed', note: 'no update' } as const
    expect(() => apply(db, t, { ...result, request: 'wrong' }, [t])).toThrow('已取用操作')
    apply(db, t, result, [t])
    expect(busy(t)).toBeFalsy()
    expect(t.lastOperation).toMatchObject({ request: take.request, outcome: 'failed', evidence: 'no update' })
    expect(() => apply(db, t, take, [t])).toThrow('已取用')
  } finally {
    db.finish(false)
  }
})
it('expires a one-use authorization after fifteen minutes and allows explicit abandonment', () => {
  vi.useFakeTimers()
  const { db, t, approve } = scenario()
  try {
    const take = approve()
    vi.advanceTimersByTime(901000)
    expect(() => apply(db, t, take, [t])).toThrow('15 分钟')
    apply(db, t, { op: 'ops-drop', request: take.request, note: 'expired' }, [t])
    expect(busy(t)).toBeFalsy()
    expect(() => apply(db, t, take, [t])).toThrow('已取用')
  } finally {
    db.finish(false)
  }
})
it('never grants on decline and blocks a remote operation while the product review is pending', () => {
  const { db, t } = scenario()
  try {
    t.review = { steps: ['requirements'], accepted: {} }
    expect(() => ask(db, t, request)).toThrow('待审事项')
    delete t.review
    ask(db, t, request)
    answer(t, { request: t.approval!.id, choice: 'cancel', replyRef: 'msg_no', note: 'not now' })
    expect(t.stage).toBe('build')
    expect(busy(t)).toBeFalsy()
  } finally {
    db.finish(false)
  }
})
