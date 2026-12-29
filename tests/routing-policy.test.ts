import { describe, expect, it } from 'vitest'
import {
  assess,
  brief,
  compact,
  compare,
  configure,
  engine,
  extend,
  joint,
  limit_worker,
  options,
  preview,
  reset,
  route,
  scope,
  track_scope,
} from '../scheduler/routing_policy'

describe('existing materials and routing', () => {
  it.each([
    [{ plan: 'plan', sql: 'sql' }, 'implement'],
    [{ architecture: 'architecture', prototype: 'draft' }, 'plan'],
    [{ sql: 'sql', prototype: 'draft' }, 'mapping'],
    [{ contract: 'api', requirements: 'spec' }, 'mapping'],
    [{ prototype: 'draft' }, 'prototype'],
    [{ requirements: 'spec' }, 'gap'],
    [{ baseline: 'base' }, 'scope'],
  ] as const)('prefers the most advanced reusable materials %j', (materials, entry) => {
    expect(route({ materials })).toMatchObject({ entry, workType: 'delivery', materials })
  })
  it('honors document-only research, independent review and existing maintenance limits', () => {
    expect(preview({ workType: 'research', documentOnly: true, size: 'L' })).toMatchObject({
      independent: false,
      role: '架构师',
      verification: 'design',
      validation: 'source',
    })
    expect(preview({ workType: 'research', documentOnly: true, exposure: 'high' })).toMatchObject({
      independent: true,
    })
    const maintenance = {
      workType: 'maintenance',
      operation: 'createBranch',
      branch: 'dev',
      newBranch: 'test',
    }
    expect(options(maintenance)).toEqual(maintenance)
    expect(route(maintenance)).toMatchObject({ ...maintenance, materials: {} })
    expect(() => route({ ...maintenance, smallBatch: true })).toThrow('维护仅支持')
    expect(() => route({ ...maintenance, exposure: 'high' })).toThrow('维护仅支持')
    expect(() => route({ materials: { custom: 'path' } })).toThrow('材料类型')
  })
  it('only forwards selected model arguments to Worker and preserves profile precedence', () => {
    const cfg = { profiles: { deep: { model: 'test-model', effort: 'high' } } }
    const t = { stage: 'plan', review: { size: 'L' } }
    expect(engine(t, 'Worker', cfg)).toEqual({
      tier: 'deep',
      args: ['--model', 'test-model', '--effort', 'high'],
      source: 'configured',
    })
    expect(engine(t, '文档工程师', cfg)).toEqual({ tier: 'deep', args: [], source: 'inherit' })
    expect(engine({ stage: 'build' }, '文档工程师', cfg).tier).toBe('light')
    expect(() => engine(t, 'Worker', { profiles: { deep: { model: 'bad model' } } })).toThrow('模型配置')
  })
})

describe('scope, evidence and handoff', () => {
  const criteria = ['A', 'B', 'C']
  it('separates deferred batch criteria and removes stale observations on advancing', () => {
    const t = {
      stage: 'build',
      criteria,
      intakeId: 'intake',
      nextBatch: ['D', 'E'],
      checks: { A: ['result'] },
      cases: { one: { ac: 'A' } },
      touches: { A: ['local'] },
      assessment: {},
      jointReasons: ['shared'],
    }
    extend(t, { criteria: ['D'], checks: { D: ['flow'] } }, true)
    expect(t.checks).toEqual({ A: ['result'] })
    reset(t, {}, true)
    expect(t.checks).toEqual({ D: ['flow'], E: ['result'] })
    for (const k of ['cases', 'assessment', 'touches', 'jointReasons', 'nextPolicy'])
      expect(t).not.toHaveProperty(k)
  })
  it('retains unaffected cases and combines shared files with declared impact', () => {
    const t = {
      stage: 'fix',
      smallBatch: true,
      criteria,
      checks: { A: ['result'], old: ['flow'] },
      cases: { one: { ac: 'A' }, two: { ac: 'B' }, three: { ac: 'old' } },
      touches: { A: ['list'], B: ['list'] },
    }
    reset(t, { affected: ['B'], checks: { A: ['flow'] } })
    expect(t.cases).toEqual({ one: { ac: 'A' } })
    expect(t.checks).toEqual({ A: ['flow'], B: ['result'], C: ['result'] })
    for (const ac of ['B', 'C', 'B'])
      track_scope(t, { scope: [ac], resources: ['file:demo/same.ts', 'slot:dev'] })
    expect(joint(t)).toEqual({ list: ['A', 'B'], '共同文件 · same.ts': ['B', 'C'] })
    expect(() => configure(t, { checks: { A: ['extra'] } })).toThrow('可用 logic')
  })
  it('requires each observation and every shared impact before PASS', () => {
    const task = {
      criteria,
      candidate: 'v1',
      version: 1,
      testRef: 'msg_qa',
      checks: { A: ['flow'], B: ['result'], C: ['layout'] },
      jointReasons: ['shared'],
    }
    const result = {
      result: 'PASS',
      passed: criteria,
      observations: { A: { flow: 'ok' }, B: { result: 'ok' }, C: { layout: 'ok' } },
    }
    expect(() => assess(task, result)).toThrow('待补本轮关联验证')
    const full = { ...result, jointEvidence: { shared: 'ok' } }
    expect(() => assess(task, { ...full, observations: { A: { flow: 'ok' } } })).toThrow('B 缺可核实结果')
    expect(() => assess(task, { ...full, failed: ['A'] })).toThrow('同时通过和失败')
    assess(task, full)
    expect(task).toMatchObject({ assessment: { ...full, candidate: 'v1', version: 1, testRef: 'msg_qa' } })
  })
  it('constrains auxiliary work to parent materials and enforces full tester scope', () => {
    const parent = { role: '前端工程师', scope: ['B'] }
    const request = { include: ['prototype'] }
    limit_worker(request, parent)
    expect(request).toMatchObject({ scope: ['B'] })
    expect(() => limit_worker({ include: ['sql'] }, parent)).toThrow('主岗材料范围')
    expect(() => limit_worker({ scope: ['A'] }, parent)).toThrow('主岗验收范围')
    const test = { stage: 'test', criteria, tester: '测试工程师' }
    expect(() => scope(test, { scope: ['A'] }, '测试工程师')).toThrow('完整验收范围')
    expect(() => scope(test, { scope: ['A', 'A'] }, 'Worker')).toThrow('本批验收项')
  })
  it('keeps role-specific evidence, materials and workspace fields in the compact dispatch', () => {
    const t = {
      stage: 'test',
      criteria,
      smallBatch: true,
      repair: { failed: ['A'] },
      touches: { A: ['page'], B: ['page'] },
      usage: { open: { ac: ['B'], text: 'click' }, other: { ac: ['C'], text: 'ignore' } },
      strategy: { materials: { sql: 'sql', prototype: 'draft', architecture: 'design' } },
      cases: { L: { ac: 'B' }, M: { ac: 'C' } },
    }
    const j = { role: '测试工程师', scope: ['A', 'B'], checkpoint: { next: 'continue' } }
    const out = compact(t, j, {
      workspace: { branch: 'dev', preserved: { a: 'b' } },
      skillVersion: { team: 'x', files: ['private'] },
    })
    expect(out).toMatchObject({
      materials: { sql: 'sql', prototype: 'draft' },
      focus: ['A', 'B'],
      joint: { page: ['A', 'B'] },
      usage: { open: 'click' },
      instruction: 'continue',
    })
    expect(out.workspace).toEqual({ branch: 'dev' })
    expect(out.skillVersion).toEqual({ team: 'x' })
    expect(out.cases).toEqual({ L: { ac: 'B' } })
    expect(brief(t, { role: 'Worker' }).materials).toEqual({})
    expect(
      brief({ ...t, stage: 'plan', review: { steps: ['prototype'] } }, { role: '前端工程师' }).materials,
    ).toEqual({ prototype: 'draft', architecture: 'design' })
  })
  it('scores two alternatives with the same metrics, keeping a tie undecided', () => {
    const metrics = [
      { name: 'speed', weight: 2 },
      { name: 'cost', weight: 1 },
    ]
    const a = { name: 'A', proof: 'measured', scores: [3, 2] },
      b = { ...a, name: 'B', scores: [2, 4] }
    expect(compare({ metrics, options: [a, b] })).toEqual({ scores: { A: 8, B: 8 }, preferred: null })
    expect(compare({ metrics, options: [a, { ...b, scores: [2, 3] }] }).preferred).toBe('A')
    expect(() => compare({ metrics, options: [a, { ...b, scores: [2] }] })).toThrow('量表')
  })
})
