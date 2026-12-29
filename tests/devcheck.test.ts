import { mkdirSync, writeFileSync, realpathSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  current,
  kind,
  configure,
  fresh,
  pending,
  suggest,
  prepare,
  record,
  owner,
  candidate,
  unfinished,
  brief,
  transfer_self,
} from '../scheduler/devcheck'
import { fresh as newTask } from '../scheduler/task-card'
import { file_states } from '../scheduler/delivery-workspace'
import { git, Path, fileDigest } from '../scheduler/runtime'
import type { Task } from '../scheduler/delivery-types'
import { tempHome, sandbox, stamp } from './fixture'

const front = '前端工程师',
  back = '后端工程师'
const job = { role: front, ref: 'msg_dev', resources: [] }
const observed = { deployment: 'dev' }
const pass = { completed: true, smokeStatus: 'PASS' as const, evidence: '打开列表' }
const request = { role: front, job: 'joint', jointCheck: true }
const ui = { via: 'ui', action: '打开', ac: 'list', expect: '可见' }
const regression = [
  { scenario: '查询', expect: '返回记录', actual: '已返回', status: 'PASS' as const },
  { scenario: '清空', expect: '恢复全量', actual: '仍筛选', status: 'FAIL' as const },
]

function task(): Task {
  const t: Task = newTask({ item: 8, title: '查询', project: 'demo', criteria: ['list'] }, stamp)
  t.coordinatorChat = 'lead'
  t.stage = 'build'
  t.environment = 'dev'
  t.workspace = { head: 'h2', base: 'h1', mode: 'write', path: 'app' }
  t.cases = { list: ui }
  t.chats = { [front]: 'front-chat' }
  return t
}
function joint(t: Task) {
  return { ...job, jointCheck: true, before: observed, after: observed, smokeBaseline: current(t) }
}

describe('developer integration checks', () => {
  it('selects the UI lead when needed and prevents downgrading real tests', () => {
    const t = task()
    expect(owner(t)).toBe(front)
    expect(() => configure(t, { integration: 'api' })).toThrow(/前端/)
    expect(() => configure(t, { integration: 'source', sourceReason: '仅文本' })).toThrow(/纯源码/)
    t.cases = { list: { ...ui, via: 'api' } }
    expect(owner(t)).toBe(back)
    configure(t, { integration: 'ui' })
    expect(owner(t)).toBe(front)
    t.cases = { list: { ...ui, via: 'source' } }
    configure(t, { integration: 'source', sourceReason: '仅文本' })
    expect(kind(t)).toBe('source')
    expect(pending(t)).toBe(false)
    expect(() => candidate(t, {})).toThrow(/明确 source/)
    expect(candidate(t, { validation: 'source' })).toBeNull()
  })

  it('blocks dispatch until the original engineer corrects all shared regressions', () => {
    const t = task()
    const j = { ...job, sharedLogic: true }
    expect(() => record(t, j, { completed: true, regression: [regression[0]] })).toThrow(/相邻/)
    expect(() => record(t, j, { completed: true, regression: [regression[0], regression[0]] })).toThrow(
      /不同业务意图/,
    )
    record(t, j, { completed: true, evidence: '交付', regression })
    expect(unfinished(t)).toEqual(['清空'])
    expect(suggest(t)).toMatchObject({ action: 'dispatch', gaps: ['清空'] })
    const result = {}
    brief(t, j, result)
    expect(result).toMatchObject({ regressionRequired: true, regressionGaps: ['清空'] })
    expect(() => prepare(t, request, {})).toThrow(/回归未通过/)
    expect(() => candidate(t, {})).toThrow(/清空/)
    record(t, j, {
      completed: true,
      evidence: '重新交付',
      regression: [regression[0], { ...regression[1], actual: '恢复全量', status: 'PASS' }],
    })
    expect(unfinished(t)).toEqual([])
    expect(suggest(t)).toMatchObject({ action: 'joint', chat: 'front-chat', role: front })
  })

  it('requires a matching baseline and clears evidence on environment or code changes', () => {
    const t = task()
    expect(() => prepare(t, { ...request, role: back }, {})).toThrow(/对应原岗/)
    expect(() => prepare(t, { ...request, chat: 'other' }, {})).toThrow(/原岗聊天/)
    expect(() => prepare(t, { ...request, resources: ['builder:test'] }, {})).toThrow(/不分配文件/)
    const actual = { ...request }
    prepare(t, actual, {})
    expect(actual).toMatchObject({ environmentMode: 'exclusive' })
    const j = joint(t)
    const context = { commit: '不要提交', local: '不可运行' }
    brief(t, j, context)
    expect(context).not.toHaveProperty('commit')
    expect(context).not.toHaveProperty('local')
    expect(context).toMatchObject({ jointCheck: { via: 'ui', baseline: current(t) } })
    expect(() => record(t, j, { ...pass, services: { app: { state: 'down' } } })).toThrow(/不可用/)
    expect(() => record(t, { ...j, after: { deployment: 'another' } }, pass)).toThrow(/同一提交/)
    record(t, j, pass)
    expect(fresh(t)).toBe(true)
    expect(candidate(t, {})).toBeNull()
    expect(fresh({ ...t, rounds: t.rounds + 1 })).toBe(false)
    record(t, job, { services: { app: { action: 'hot' } } })
    expect(pending(t)).toBe(true)
    expect(() => candidate(t, {})).toThrow(/真实联调/)
    record(t, j, { ...pass, smokeStatus: 'BLOCKED' })
    expect(suggest(t)).toMatchObject({ action: '先修复或恢复环境' })
    expect(() => prepare(t, request, {})).toThrow(/correction/)
    prepare(t, { ...request, correction: '服务恢复' }, {})
  })

  it('checks all observed artifacts and only skips hashing for the status view', () => {
    const t = task()
    const artifact = join(sandbox().home, 'app.jar')
    writeFileSync(artifact, 'first')
    const proof = { deployment: 'dev', components: [{ artifact, digest: fileDigest([artifact]) }] }
    record(t, { ...joint(t), before: proof, after: proof }, pass)
    expect(fresh(t)).toBe(true)
    writeFileSync(artifact, 'second')
    expect(fresh(t)).toBe(false)
    expect(fresh(t, false)).toBe(true)
  })

  it('accepts the Windows TEMP spelling of a workspace but rejects redirected files', () => {
    const home = sandbox().home
    const path = join(tempHome(home), 'app')
    mkdirSync(path)
    writeFileSync(join(path, 'view.ts'), 'first')
    const expected = file_states(Path(realpathSync.native(path)), ['view.ts'])
    expect(file_states(Path(path), ['view.ts'])).toEqual(expected)
    const other = join(home, 'outside')
    mkdirSync(other)
    writeFileSync(join(other, 'view.ts'), 'other')
    symlinkSync(other, join(path, 'linked'), 'junction')
    expect(() => file_states(Path(path), ['linked/view.ts'])).toThrow(/工作区内/)
  })

  it('transfers same-version self-test observations without copying a QA verdict', () => {
    const t = task()
    const path = join(sandbox().home, 'app')
    mkdirSync(path)
    git(path, 'init', '-b', 'dev')
    git(
      path,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=dev@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=' + join(path, 'no-hooks'),
      'commit',
      '--allow-empty',
      '-m',
      '测试',
    )
    const base = git(path, 'rev-parse', 'HEAD')
    t.workspace = { head: base, mode: 'write', path }
    writeFileSync(join(path, 'view.ts'), 'first')
    const files = file_states(Path(path), ['view.ts'])
    t.verification = { kind: 'self', role: front, validation: 'runtime' }
    t.inlineProof = {
      role: front,
      ref: job.ref,
      evidence: '已自测',
      version: 1,
      rounds: 0,
      observed: { ...observed, code: { base, files } },
    }
    transfer_self(t)
    expect(t.smoke).toBeUndefined()
    t.caseReport = {
      file: 'receipt',
      ref: job.ref,
      role: front,
      version: 1,
      candidate: '',
      observed,
      refs: { list: job.ref },
      results: { list: { status: 'PASS', via: 'ui' } },
    }
    writeFileSync(join(path, 'view.ts'), 'second')
    transfer_self(t)
    expect(t.smoke).toBeUndefined()
    writeFileSync(join(path, 'view.ts'), 'first')
    transfer_self(t)
    expect(t.smoke?.observed).toEqual(observed)
    expect(t.testRef).toBeUndefined()
    expect(t.runtimeProof).toBeUndefined()
  }, 15000)
})
