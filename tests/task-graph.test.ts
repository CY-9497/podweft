import { expect, it } from 'vitest'
import { reset, preview, record } from '../scheduler/task_graph'
import { fresh } from '../scheduler/task-card'

const dev = '后端工程师'
const nodes = [
  { job: 'short', role: dev, artifact: 'short', minutes: 4 },
  { job: 'api', role: dev, artifact: 'endpoint', minutes: 2 },
  { job: 'page', role: '前端工程师', artifact: 'page', after: ['api'], minutes: 5 },
  { job: 'docs', role: '文档工程师', artifact: 'guide' },
]
function sample() {
  const t = fresh({ item: 1, project: 'app', title: 'test', criteria: ['A'] }, '2026-01-01')
  t.stage = 'build'
  reset(t, nodes)
  return t
}
const event = { op: 'release', job: 'api', completed: true, event: 'proof-1', evidence: 'observed' }
const active = { role: dev, graphReady: true }

it('selects the longest dependency path once per available role and leaves the graph advisory', () => {
  const t = sample()
  expect(preview(t).graph).toMatchObject({
    advisory: true,
    ready: ['api', 'docs'],
    waiting: { page: ['api'] },
  })
  t.jobs.api = { role: dev, ref: 'msg_api', resources: [] }
  expect(preview(t).graph).toMatchObject({ ready: ['docs'], active: ['api'] })
  expect(() => reset(t, [])).toThrow('保留当前在途工作')
  delete t.jobs.api
  record(t, event, active)
  expect(preview(t).graph).toMatchObject({ done: ['api'], ready: ['page', 'short', 'docs'] })
  expect(t.jobs).toEqual({})
  expect(preview({ ...t, opsGrant: { request: 'pending' } }).graph?.ready).toEqual([])
})
it('clears obsolete evidence downstream, keeping proof on timing changes only', () => {
  const t = sample()
  record(t, event, active)
  record(t, { ...event, job: 'page' }, { ...active, role: '前端工程师' })
  reset(
    t,
    nodes.map((n) => ({ ...n, minutes: 7 })),
  )
  expect(preview(t).graph?.done).toEqual(['api', 'page'])
  reset(
    t,
    nodes.map((n) => (n.job === 'api' ? { ...n, artifact: 'changed' } : n)),
  )
  expect(preview(t).graph?.done).toEqual([])
  t.version++
  record(t, event, active)
  expect(t).not.toHaveProperty('graph')
})
it('rejects cycles, missing dependencies and procedural instructions, and requires real evidence', () => {
  const t = sample()
  expect(() => reset(t, [{ ...nodes[0], after: ['missing'] }])).toThrow('找不到前置任务')
  expect(() => reset(t, [{ ...nodes[0], after: ['short'] }])).toThrow('循环依赖')
  const unsafe = { ...nodes[0], command: 'extra' }
  expect(() => reset(t, [unsafe])).toThrow('不接收操作指令')
  record(t, event, { ...active, graphReady: false })
  record(t, event, { ...active, jointCheck: true })
  expect(preview(t).graph?.done).toEqual([])
  record(t, { ...event, evidence: ' ' }, active)
  expect(preview(t).graph?.needsProof).toEqual(['api'])
  record(t, event, active)
  expect(preview(t).graph?.needsProof).toEqual([])
  reset(t, [])
  expect(preview(t)).toEqual({})
})
