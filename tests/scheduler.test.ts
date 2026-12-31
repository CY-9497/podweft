import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { sandbox } from './fixture'
import { delta, answer } from '../scheduler/approval'
import { inspectCoverage, requireCoverage, recoverCases } from '../scheduler/case_changes'
import { submit, disposition, valid, validateSteps } from '../scheduler/casebook'
import { current, fresh } from '../scheduler/devcheck'
import { encodeLedger, decodeLedger } from '../engine/codec'
import { decodeConfig } from '../engine/config'
import { Connection, git } from '../scheduler/runtime'
import { canonicalJson, digest, iso, withDb } from '../engine/store'
import { transaction, ledger } from '../scheduler/ledger-connection'
import { dump } from '../scheduler/task-helpers'
import { fingerprint, registry } from '../scheduler/projects'
import { summarize, mismatch } from '../scheduler/efficiency'

it('preserves legacy fingerprint bytes, FILETIME precision and UTC timestamp units', () => {
  const data = { z: '预算🚀', a: [true, null, { stamp: 133456789012345678n }] }
  const bytes = '{"a": [true, null, {"stamp": 133456789012345678}], "z": "\\u9884\\u7b97\\ud83d\\ude80"}'
  expect(canonicalJson(data)).toBe(bytes)
  expect(fingerprint(data)).toBe(digest(bytes))
  expect(dump(data)).toBe('{"a": [true, null, {"stamp": 133456789012345678}], "z": "预算🚀"}')
  expect(iso(0)).toBe('1970-01-01T00:00:00+00:00')
  expect(iso(123)).toBe('1970-01-01T00:00:00.123000+00:00')
})
it('shares named SQLite rows across worker and scheduler, committing only managed successes', () => {
  const p = sandbox()
  for (const ok of [false, true]) {
    const db = transaction(p.base)
    try {
      db.run('INSERT INTO config VALUES(?,?)', '例', '{}')
    } finally {
      db.finish(ok)
    }
    expect(withDb(p.db, (s) => s.one('SELECT data FROM config WHERE name=?', '例')?.data)).toBe(
      ok ? '{}' : undefined,
    )
  }
  const db = ledger(p.base)
  try {
    expect(db.one('SELECT data FROM config WHERE name=?', '例')).toMatchObject({ data: '{}' })
    expect(() => db.run('DELETE FROM config')).toThrow()
  } finally {
    db.finish(false)
  }
})

const ui = { ac: 'list', via: 'ui', action: '打开列表', expect: '可见记录' }
const api = { ac: 'detail', via: 'api', action: '请求详情', expect: '返回对应记录' }
const oldCases = { L: ui, D: { ...api, via: 'mock' } }
const cases = { L: ui, D: api }
function ticket(): any {
  return {
    item: 9,
    title: '列表',
    projectId: 'sample',
    environment: 'dev',
    stage: 'build',
    criteria: ['list', 'detail'],
    version: 3,
    rev: 6,
    rounds: 0,
    candidate: '',
    jobs: {},
    cases: oldCases,
    checks: { list: ['flow'], detail: ['result'] },
    review: { hasUI: true },
    workspace: { mode: 'write', head: 'h', path: 'app' },
  }
}
const request = {
  origin: '接口约定',
  impact: '仅更正详情核查方式',
  note: '验证真实接口',
  criteria: ['list', 'detail'],
  affected: ['detail'],
  cases: { D: api },
  risk: 'low',
  reviewed: true,
}
describe('验收范围变更', () => {
  it('保留未受影响的用例，清除上一轮证据', () => {
    const t = { ...ticket(), caseReport: {}, casePlan: {}, smoke: {}, caseRestoration: {}, runtimeProof: {} }
    delta(t, request)
    expect(t.cases).toEqual(cases)
    expect(t.version).toBe(4)
    for (const k of ['caseReport', 'casePlan', 'smoke', 'caseRestoration', 'runtimeProof'])
      expect(t).not.toHaveProperty(k)
    expect(inspectCoverage(t)).toBeNull()
  })
  it('等待在途派工后保留原提案的用例', () => {
    const t = ticket()
    t.jobs = { work: {} }
    delta(t, request)
    expect(t.cases).toEqual(oldCases)
    expect(t.changeDraft.proposal.cases.D).toEqual(api)
    t.jobs = {}
    const { cases: _, ...repeat } = request
    delta(t, repeat)
    expect(t.cases).toEqual(cases)
  })
  it('审批暂缓或退回均不改定义，同意后按原提案生效', () => {
    const t = ticket(),
      change = { ...request, artifact: '范围说明', risk: 'normal' }
    delta(t, change)
    const decide = (choice: string) =>
      answer(t, { request: t.approval.id, replyRef: choice, note: '范围确认', choice })
    decide('hold')
    expect(t.cases).toEqual(oldCases)
    decide('revise')
    expect(t.cases).toEqual(oldCases)
    delta(t, change)
    decide('approve')
    expect(t.cases).toEqual(cases)
  })
  it('提前给出缺项、非法渠道和越界修改，不能改名冒充实测', () => {
    const t = ticket()
    expect(() => requireCoverage(t)).toThrow(/mock/)
    expect(() => delta(t, { ...request, cases: { L: { ...ui, expect: '新值' }, D: api } })).toThrow(
      /变更范围/,
    )
    expect(() => delta(t, { ...request, cases: { D: { ...api, via: 'source' } } })).toThrow(/source/)
    expect(() => requireCoverage({ ...t, cases: { L: ui } })).toThrow(/detail/)
    expect(() =>
      disposition({ ...t, cases }, { L: { status: 'PASS', via: 'ui' }, D: { status: 'PASS', via: 'mock' } }),
    ).toThrow(/渠道/)
    expect(() => disposition({ ...t, cases }, { L: { status: 'PASS', via: 'ui' } })).toThrow(/缺项/)
  })
})
it('按原始事件恢复一次，保留开发联调原件，运行基线变化后失效', () => {
  const p = sandbox(),
    db = new Connection(p.db)
  try {
    const { cases: _, reviewed: __, risk: ___, ...change } = request
    const t = {
      ...ticket(),
      changes: [{ ...change, version: 2, prior: request.criteria }],
      cases: { L: ui },
      lastSmoke: { ref: 'dev', status: 'PASS' },
    }
    t.smoke = { ref: 'dev', via: 'ui', observed: { components: [] }, baseline: current(t) }
    db.run('INSERT INTO tickets VALUES(?,?)', 9, encodeLedger(t))
    for (const [rev, op, defs] of [
      [2, 'build', oldCases],
      [4, 'change', cases],
    ] as const) {
      db.run(
        'INSERT INTO events VALUES(?,?,?,?)',
        op,
        9,
        '2026-01-01',
        encodeLedger({ ...request, event: op, op, rev, version: 2, item: 9, cases: defs }),
      )
    }
    expect(() => recoverCases(db, 9, 5, true)).toThrow(/变化/)
    expect(recoverCases(db, 9, 6)).toMatchObject({ restored: ['D'], keepSmoke: true })
    expect(recoverCases(db, 9, 6, true)).toMatchObject({ rev: 7 })
    expect(recoverCases(db, 9, 6, true)).toMatchObject({ unchanged: true })
    expect(db.one('SELECT count(*) n FROM events')!.n).toBe(3)
    const restored = decodeLedger<typeof t>(db.one('select data from tickets')!.data)
    expect(restored.smoke).toEqual(t.smoke)
    expect(restored.caseReport).toBeUndefined()
    expect(fresh(restored)).toBe(true)
    expect(fresh({ ...restored, workspace: { ...t.workspace, head: 'other' } })).toBe(false)
    expect(fresh({ ...restored, cases: { ...cases, D: { ...api, action: 'other' } } })).toBe(false)
  } finally {
    db.finish(false)
  }
})
it('真实临时 Git 项目中只允许测试会话登记黑盒计划', () => {
  const p = sandbox(),
    db = new Connection(p.db),
    root = join(p.home, 'app')
  try {
    mkdirSync(root)
    git(root, 'init', '-b', 'topic')
    git(
      root,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '--allow-empty',
      '-m',
      'fixture',
    )
    const head = git(root, 'rev-parse', 'HEAD')
    writeFileSync(
      join(p.base, 'projects.json'),
      JSON.stringify({
        projects: {
          sample: { root, environment: 'dev', personalBranch: 'topic', integrationBranch: 'main' },
        },
      }),
    )
    writeFileSync(
      join(p.base, 'environments.json'),
      JSON.stringify({ environments: { dev: { mode: 'single', services: ['app'] } } }),
    )
    const t = {
      ...ticket(),
      stage: 'test',
      candidate: 'candidate-1',
      build: { caseDesign: true },
      cases,
      policyHash: fingerprint(registry(db, 'sample')),
      jobs: { qa: { role: '测试工程师', chat: 'tester', ref: 'q' } },
      workspace: { kind: 'primary', branch: 'topic', mode: 'write', head, path: root },
    }
    const event = {
      job: 'qa',
      ref: 'q',
      plan: {
        module: '目录',
        feature: '详情',
        scope: 'full',
        preconditions: '已有记录',
        limits: '只读',
        steps: {
          L: { priority: 'P0', kind: '主路径', input: '第一页' },
          D: { priority: 'P1', kind: '边界', input: '最后一条' },
        },
      },
    }
    expect(() => submit(db, t, event, 'other')).toThrow(/测试工程师/)
    submit(db, t, event, 'tester')
    expect(valid(t)).toBe(true)
    const content = readFileSync(t.casePlan.file, 'utf8')
    expect(content).toContain(api.action)
    expect(content).toContain(ui.expect)
    expect(t.caseReport).toBeUndefined()
  } finally {
    db.finish(false)
  }
}, 30000)
it('精确保存进程时间戳，拒绝重复的配置键，合并连续命令失败', () => {
  const raw = '{"stamp": 133456789012345678}'
  expect(encodeLedger(decodeLedger(raw))).toBe(raw)
  expect(() => decodeConfig(Buffer.from('{"a":1,"a":2}'))).toThrow(/重复/)
  expect(mismatch('cmd.exe /c Get-Content a', 1)).toBe(true)
  expect(summarize([1000, 1001, 5000, 9000])).toMatchObject({ level: 'lead', batches: 3 })
})

it('空白安装可读取台账和项目列表，不依赖其他运行时', () => {
  const { home } = sandbox()
  const opts = {
    env: { ...process.env, HOME: home, USERPROFILE: home, NODE_NO_WARNINGS: '1' },
    encoding: 'utf8' as const,
  }
  for (const [script, verb] of [
    ['rd', 'list'],
    ['coord', 'projects'],
  ]) {
    const entry = join(process.cwd(), 'skills', 'rd-orchestrator', 'scripts', script + '.cjs')
    const out = execFileSync(process.execPath, [entry, verb], opts)
    expect(JSON.parse(out)).toEqual([])
  }
})

it('一次反馈所有步骤类型、优先级及编码缺陷，不回显输入', () => {
  const data = {
    C1: { priority: 'P1', kind: '???', input: 'sample-123' },
    C2: { priority: 'P9', kind: '边界', input: ' ' },
  }
  let message = ''
  try {
    validateSteps(['C1', 'C2', 'C3'], data)
  } catch (e) {
    message = (e as Error).message
  }
  const encodingHint = process.platform === 'darwin' ? 'zsh 中用 --file' : 'OutputEncoding'
  for (const text of [encodingHint, 'C1', 'C2', 'C3', 'kind', '主路径', 'priority', 'input'])
    expect(message).toContain(text)
  expect(message).not.toContain('sample-123')
})
