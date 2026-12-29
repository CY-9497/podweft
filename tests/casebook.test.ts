import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sandbox, stamp } from './fixture'
import { fresh } from '../scheduler/rd'
import { Connection, git, Path } from '../scheduler/runtime'
import { fingerprint, registry } from '../scheduler/projects'
import type { TransitionTask } from '../scheduler/transition-types'
import * as cases from '../scheduler/casebook'

const role = '测试工程师',
  actor = 'qa-chat',
  ref = 'dispatch:42'
const definitions = {
  A: { ac: 'search', action: '查看 <列表>', via: 'ui', expect: '显示 A|B' },
  B: { ac: 'empty', action: '筛选', via: 'api', expect: '返回空集合' },
}
const steps = {
  A: { priority: 'P0', kind: '主路径', input: '条件一\r\n条件二' },
  B: { priority: 'P1', kind: '边界', input: '无匹配' },
}
const plan = {
  module: '订单',
  feature: '查询',
  scope: 'full',
  preconditions: '本地样本',
  limits: '只读',
  steps,
}
const observed = { deployment: 'app' }
const results = {
  A: { status: 'PASS' as const, via: 'ui', actual: 'A|B', evidence: '列表断言' },
  B: { status: 'BLOCKED' as const, via: 'api', actual: '服务不可用', evidence: '状态码' },
}
function task(item = 42): TransitionTask {
  const t: TransitionTask = fresh(
    { item, title: '订单', project: 'Demo', criteria: ['search', 'empty'] },
    stamp,
  )
  return Object.assign(t, {
    coordinatorChat: 'lead',
    projectId: 'demo',
    environment: 'local',
    stage: 'test' as const,
    tester: role,
    candidate: 'rc-1',
    cases: structuredClone(definitions),
    testRef: ref,
    build: {
      caseDesign: true,
      validation: 'runtime',
      environment: 'local',
      candidate: 'rc-1',
      head: 'abcd',
      version: 1,
    },
    jobs: { qa: { role, ref, chat: actor, resources: [], before: observed, after: observed } },
    casePlan: { ...plan, candidate: 'rc-1', version: 1, ref, changed: [] },
  })
}

function withProject(run: (db: Connection, t: TransitionTask, root: string) => void) {
  const p = sandbox()
  const db = new Connection(p.db)
  try {
    const root = String(Path(p.home).resolve())
    const app = join(root, 'app')
    mkdirSync(app)
    git(app, 'init', '-b', 'dev')
    git(
      app,
      '-c',
      'user.name=Tester',
      '-c',
      'user.email=qa@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=' + join(root, 'no-hooks'),
      'commit',
      '--allow-empty',
      '-m',
      '测试',
    )
    const head = git(app, 'rev-parse', 'HEAD')
    const demo = { root: app, environment: 'local', personalBranch: 'dev', integrationBranch: 'main' }
    writeFileSync(join(p.base, 'projects.json'), JSON.stringify({ projects: { demo } }))
    writeFileSync(
      join(p.base, 'environments.json'),
      JSON.stringify({
        environments: { local: { mode: 'single', services: ['app'] } },
      }),
    )
    const t = task()
    Object.assign(t, {
      policyHash: fingerprint(registry(db, 'demo')),
      workspace: { kind: 'primary', branch: 'dev', path: app, head, mode: 'write' },
    })
    run(db, t, app)
  } finally {
    db.finish(false)
  }
}

describe('reusable case library', () => {
  it('preserves manual notes and refuses silent replacements or malformed catalog markers', () => {
    const dir = sandbox().home
    const file = Path(join(dir, 'cases.md')).resolve()
    const t = task()
    const p = { ...plan, changed: [] as string[] }
    writeFileSync(String(file), '用户前言\n')
    cases.catalog(file, t, p)
    const prior = file.read_text()
    expect(prior).toContain('查看 &lt;列表&gt;')
    expect(prior).toContain('条件一<br>条件二')
    expect(prior).toContain('显示 A&#124;B')
    t.cases!.A.expect = '更新的预期'
    expect(() => cases.catalog(file, t, p)).toThrow(/changed/)
    expect(file.read_text()).toBe(prior)
    p.changed.push('A')
    cases.catalog(file, t, p)
    expect(file.read_text()).toContain('用户前言')
    expect(file.read_text()).toContain('更新的预期')
    writeFileSync(String(file), prior + prior)
    expect(() => cases.catalog(file, t, p)).toThrow(/标记/)
    expect(() => cases.save(file, Buffer.from(prior), Buffer.from('并发更新'))).toThrow(/其他操作更新/)
    expect(readdirSync(dir).filter((x) => x.startsWith('.rd-'))).toEqual([])
  })

  it('remaps only matching cases in the project and checks that the stored definition still exists', () => {
    withProject((db, t, app) => {
      const file = cases.publish(db, t)
      expect(file.startsWith(app)).toBe(false)
      const original = {
        ...t,
        usage: { ui: { ac: ['search'], text: '选列表' }, api: { ac: ['empty'], text: '选空值' } },
      }
      db.execute('INSERT INTO tickets VALUES (?,?)', [t.item, JSON.stringify(original)])
      const current = { ...t, item: 99, criteria: ['new'] }
      const request = { fromItem: t.item, select: { A: 'new' } }
      const picked = cases.selected(db, current, request)
      expect(picked.cases).toEqual({ A: { ...definitions.A, ac: 'new' } })
      expect(picked.source).toMatchObject({ usage: { ui: '选列表' }, steps: { A: steps.A } })
      expect(picked.source.usage).not.toHaveProperty('api')
      expect(() => cases.selected(db, { ...current, projectId: 'other' }, request)).toThrow(/本项目/)
      writeFileSync(file, '已修改')
      expect(() => cases.selected(db, current, request)).toThrow(/已变化/)
      writeFileSync(join(app, '.gitignore'), 'docs/\n')
      const local = cases.location(db, t, plan.module, plan.feature)
      expect(String(local)).toBe(join(app, 'docs', plan.module, 'testing', plan.feature))
      expect(() => cases.location(db, t, '../other', plan.feature)).toThrow(/module/)
      expect(() => cases.location(db, t, 'NUL', plan.feature)).toThrow(/module/)
    })
  }, 20000)

  it('allows copying only a retained or explicitly proven fixture from the same project and environment', () => {
    const t = task(99)
    const copyFrom = 'QA42-V1-aabbccddeeff-样本'
    const request = { select: { A: 'search' }, copyFrom }
    const original = {
      ...task(),
      stage: 'done' as const,
      caseReport: {
        candidate: 'rc-1',
        ref,
        role,
        version: 1,
        file: 'receipt.md',
        observed,
        refs: { A: ref },
        results: { A: { ...results.A, actual: '已创建 ' + copyFrom } },
      },
    }
    expect(cases.reuse_info(t, original, request)).toMatchObject({ copyFrom })
    expect(() => cases.reuse_info(t, original, { ...request, copyFrom: copyFrom.slice(0, -1) })).toThrow(
      /不能证明/,
    )
    const saved = {
      ...original,
      caseReport: { ...original.caseReport, fixture: { name: copyFrom, retained: false } },
    }
    expect(() => cases.reuse_info(t, saved, request)).toThrow(/保留/)
    saved.caseReport.fixture.retained = true
    expect(cases.reuse_info(t, saved, request)).toMatchObject({ copyFrom })
    expect(() => cases.reuse_info({ ...t, environment: 'other' }, saved, request)).toThrow(/同项目同环境/)
    expect(cases.reuse_info({ ...t, environment: 'other' }, saved, { select: {} })).toEqual({})
  })
})

describe('independent receipts', () => {
  it('validates plan scope, distinct actions, coverage and actor before registering steps', () => {
    withProject((db, t) => {
      delete t.casePlan
      delete t.jobs.qa.before
      const submit = (value: object) => cases.submit(db, t, { job: 'qa', ref, plan: value }, actor)
      expect(() => submit({ ...plan, extra: { X: { ...definitions.A, via: 'mock' } } })).toThrow(/黑盒/)
      expect(() => submit({ ...plan, steps: { ...steps, B: { ...steps.B, kind: '交接' } } })).toThrow(/全量/)
      t.cases!.B = { ...definitions.A, ac: 'empty' }
      expect(() => submit({ ...plan, steps: { ...steps, B: { ...steps.B, input: steps.A.input } } })).toThrow(
        /重复/,
      )
      t.cases!.B = { ...definitions.B }
      submit(plan)
      expect(cases.valid(t)).toBe(true)
      expect(t.jobs.qa.checkpoint).toMatchObject({ done: '已登记 2 项用例' })
      expect(() => submit(plan)).toThrow(/已有用例/)
    })
  }, 20000)

  it('inherits the selected steps and permits new black-box cases only within the original feature', () => {
    withProject((db, t) => {
      delete t.casePlan
      delete t.jobs.qa.before
      t.cases = { A: definitions.A }
      Object.assign(t, {
        caseSource: { fromItem: 41, module: plan.module, feature: plan.feature, steps: { A: steps.A } },
      })
      const submit = (p: object) => cases.submit(db, t, { job: 'qa', ref, plan: p }, actor)
      expect(() => submit({ feature: '其他功能' })).toThrow(/沿用原功能目录/)
      const { scope, preconditions, limits } = plan
      submit({ scope, preconditions, limits, extra: { B: definitions.B }, steps: { B: steps.B } })
      expect(t.casePlan).toMatchObject({ module: plan.module, feature: plan.feature, steps })
      expect(t.cases).toEqual(definitions)
    })
  }, 20000)

  it('distinguishes missing results from evidence on the wrong channel in the report', () => {
    withProject((db, t) => {
      Object.assign(t.casePlan!, { file: cases.publish(db, t) })
      const wrongChannel = { ...results.A, via: 'api' }
      const receipt = {
        ref,
        role,
        version: 1,
        candidate: t.candidate,
        observed,
        refs: { A: ref },
        results: { A: wrongChannel },
        file: '',
      }
      t.caseReport = receipt
      const text = readFileSync(cases.publish(db, t, true), 'utf8')
      expect(text).toContain('通过 0 · 失败 0 · 阻塞 0 · 未测 1 · 渠道不符 1')
      expect(text).toContain('需 ui，实测 api')
      expect(text).toContain('UNTESTED | 未回传')
      expect(text).toContain('存在未通过项，不能判定整体通过')
    })
  }, 20000)

  it('refuses mismatched receipts and never stages a verdict while recording QA progress', () => {
    const t = task()
    const submit = (receipt: object) => cases.submit_results(t, { job: 'qa', ref, receipt }, actor)
    expect(() => submit({ results, accountStatus: 'unused' })).toThrow(/未分配/)
    t.jobs.qa.account = 'qa'
    expect(() => submit({ results })).toThrow(/accountStatus/)
    submit({ results, accountStatus: 'logged-out' })
    expect(t.caseReport).toBeUndefined()
    expect(t.jobs.qa.checkpoint?.next).toBe('负责人核实结论')
    expect(() => submit({ results, accountStatus: 'unknown' })).toThrow(/不能覆盖/)
    expect(cases.disposition(t, results)).toEqual({
      result: 'BLOCKED',
      counts: { PASS: 1, BLOCKED: 1, FAIL: 0 },
      issues: { B: 'BLOCKED' },
    })
    expect(cases.disposition(t, { ...results, A: { ...results.A, status: 'FAIL' } }).result).toBe('FAIL')
  })

  it('writes one report per receipt and reconciles a blocked report without promoting it to PASS', () => {
    withProject((db, t) => {
      const file = cases.publish(db, t)
      Object.assign(t.casePlan!, { file })
      const report = {
        ref,
        role,
        version: 1,
        candidate: t.candidate,
        observed,
        refs: { A: 'prior', B: ref },
        results,
        retested: { B: 'UNTESTED' },
        restart: { case: 'A' },
        file: '',
      }
      t.caseReport = report
      for (const [op, ts] of [
        ['attach', '00'],
        ['test-plan', '12'],
      ]) {
        db.execute('INSERT INTO events VALUES (?,?,?,?)', [
          op,
          t.item,
          '2026-01-01T00:00:' + ts + 'Z',
          JSON.stringify({ op, ref }),
        ])
      }
      report.file = cases.publish(db, t, true)
      const text = readFileSync(report.file, 'utf8')
      expect(text).toContain('接单至用例登记 12 秒')
      expect(text).toContain('本轮实测 0 · 同版沿用 1')
      expect(text).toContain('通过 1 · 失败 0 · 阻塞 1 · 未测 0 · 渠道不符 0')
      expect(text).toContain('PASS（同版沿用）')
      expect(text).toContain('BLOCKED（前次 UNTESTED）')
      expect(text).toContain('重启前后进程已分别核对')
      expect(() => cases.publish(db, t, true)).toThrow()
      t.jobs = {}
      t.stage = 'blocked'
      t.previous = 'test'
      t.assessment = { result: 'BLOCKED', version: 1, candidate: t.candidate, testRef: ref }
      t.runtimeProof = { ref, observed, candidate: t.candidate }
      t.evidence = '阻塞项已说明'
      expect(() => cases.blocked_report(t)).toThrow(/仍需复验/)
      t.strategy = { workType: 'verify' }
      const request = { reviewed: true, reportOnly: true, candidate: t.candidate, note: '交付验收报告' }
      expect(() => cases.reconcile(db, t, request, stamp)).toThrow(/原生卡/)
      db.execute('INSERT INTO native VALUES (?,?,?)', [
        t.item,
        JSON.stringify({ status: 'done', title: t.title, chat: t.coordinatorChat }),
        3,
      ])
      cases.reconcile(db, t, request, stamp)
      expect(t).toMatchObject({
        stage: 'done',
        mode: 'report',
        reportedFailures: ['empty'],
        reportGaps: { B: 'BLOCKED' },
        nativeVersion: 3,
        synced: t.rev + 1,
        assessment: { result: 'BLOCKED' },
      })
      expect(t.previous).toBeUndefined()
    })
  }, 20000)
})
