import { expect, it } from 'vitest'
import { define, prepare, record, gaps, services } from '../scheduler/handoff'
import { fresh } from '../scheduler/task-card'

const ui = { ac: 'list', via: 'ui', action: 'open', expect: 'rows' }
function sample() {
  const t = fresh({ item: 1, project: 'test', title: 'scope', criteria: ['list'] }, '2026-01-01')
  t.stage = 'build'
  return t
}
it('freezes UI flows and permits channel correction only for result-only first verification', () => {
  const t = sample()
  t.checks = { list: ['flow'] }
  Object.assign(t, { review: { hasUI: true }, strategy: { workType: 'verify' } })
  expect(() => define(structuredClone(t), { cases: { L: { ...ui, via: 'api' } } })).toThrow(
    '缺少页面操作用例',
  )
  define(t, { cases: { L: { ...ui } } })
  expect(() => define(t, { cases: { L: { ...ui, action: 'different' } } })).toThrow('冻结')
  const change = { channels: { L: 'manual' }, channelReason: 'manual inspection' }
  expect(() => prepare(t, change)).toThrow('不能替代页面')
  t.checks.list = ['result']
  prepare(t, change)
  expect(t.cases?.L.via).toBe('manual')
  t.history = ['candidate-1']
  expect(() => prepare(t, change)).toThrow('仅首次')
})
it('reports missing and mismatched evidence and accepts fixtures only with this test prefix', () => {
  const t = sample()
  t.stage = 'test'
  t.cases = { L: { ...ui } }
  const j = {
    role: '测试工程师',
    ref: 'msg_test',
    testData: { prefix: 'test-group', resource: 'site', scope: 'list' },
  }
  const result = { via: 'api', status: 'PASS', actual: 'rows', evidence: 'returned' }
  const receipt = { completed: true, results: { L: result } }
  const fixture = { name: 'other-object', retained: false, method: 'new', note: 'cleaned' }
  expect(() => record(structuredClone(t), j, { ...receipt, fixture })).toThrow('本轮前缀')
  record(t, j, { ...receipt, fixture: { ...fixture, name: 'test-group-copy' } })
  expect(gaps(t)).toEqual({ L: '缺结果' })
  t.testRef = j.ref
  expect(gaps(t)).toEqual({ L: '需 ui，实测 api' })
  record(t, j, { ...receipt, results: { L: { ...result, via: 'ui' } } })
  expect(gaps(t)).toEqual({})
  t.version++
  expect(gaps(t)).toEqual({ L: '缺结果' })
})
it('enforces read-only service receipts, rejects false ready status and flags unhealthy handoffs', () => {
  const t = sample()
  t.projectId = 'demo'
  t.environment = 'dev'
  const j = { role: '实施运维工程师', ref: 'msg_ops', environmentMode: 'exclusive' }
  const fail = { action: 'failed', state: 'down', health: 'DOWN' }
  expect(() => record(t, j, { completed: true })).toThrow('services 回执')
  expect(() =>
    record(
      t,
      { ...j, environmentMode: 'read' },
      { completed: true, services: { app: { ...fail, action: 'started' } } },
    ),
  ).toThrow('只读诊断')
  expect(() => record(t, j, { completed: true, services: { app: { ...fail, state: 'ready' } } })).toThrow(
    '不能标就绪',
  )
  record(t, j, { completed: true, services: { app: fail } })
  expect(services(t).app).toMatchObject({ state: 'down', stamp: null, ref: 'msg_ops' })
})
