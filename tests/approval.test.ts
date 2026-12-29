import { expect, it, vi } from 'vitest'
import {
  answer,
  ask,
  guard,
  intent,
  options,
  pending,
  policy,
  review,
  start,
  update,
} from '../scheduler/approval'
import { fresh } from '../scheduler/task-card'
import { apply } from '../scheduler/transition'

function sample() {
  const t = fresh({ item: 1, project: 'test', title: 'test', criteria: ['A'] }, '2026-01-01')
  t.run = 'run_1'
  t.stage = 'plan'
  t.review = policy({ size: 'L' })
  return t
}
const proposal = { step: 'experience', artifact: 'prototype 1', note: 'scope and layout' }
it('keeps smart defaults, requested and required steps in review order', () => {
  expect(policy({ size: 'M' }).steps).toEqual([])
  expect(policy({ size: 'L', hasUI: false }).steps).toEqual(['requirements', 'solution'])
  expect(policy({ size: 'XL' }).steps).toEqual(['requirements', 'prototype', 'solution'])
  expect(policy({ size: 'L', reviewSteps: ['prototype'], requiredSteps: ['architecture'] }).steps).toEqual([
    'requirements',
    'prototype',
    'architecture',
    'solution',
  ])
  expect(policy({ reviewMode: 'auto', reviewReason: 'user', requiredSteps: ['prototype'] }).steps).toEqual([
    'prototype',
  ])
  expect(options({ size: 'M', reviewSteps: ['solution'], workType: 'verify' })).toEqual({
    size: 'M',
    reviewSteps: ['solution'],
  })
  expect(() => policy({ reviewMode: 'specified', reviewSteps: ['solution'] })).toThrow('明确选择')
  expect(() => policy({ reviewMode: 'auto' })).toThrow('明确选择')
  expect(() => policy({ requiredSteps: ['operations'] })).toThrow('节点无效')
  expect(() => policy({ size: 'L', smallBatch: true })).toThrow('大需求')
  expect(() => policy({ workType: 'maintenance', reviewMode: 'staged' })).toThrow('维护不承接')
})
it('prevents product changes while pending and rejects unverified, duplicate or outdated replies', () => {
  const t = sample()
  expect(pending(t)).toBe('experience')
  expect(intent(t)).toEqual({ nextAction: 'prepare-review', reviewStep: 'experience' })
  expect(() => guard(t, { op: 'reserve', role: '测试工程师' })).toThrow('不派测试')
  expect(() => guard(t, { op: 'reserve', resources: ['file:/src'] })).toThrow('不写业务')
  review(t, proposal)
  const request = t.approval!.id
  expect(intent(t)).toMatchObject({ awaiting: 'user', request })
  expect(() => guard(t, { op: 'resume' })).toThrow('等待本次明确答复')
  expect(() => guard(t, { op: 'cancel' })).toThrow('取消整单')
  const reply = {
    op: 'answer',
    request,
    replyRef: 'msg_a',
    choice: 'approve',
    note: 'approved',
    verified: false,
  } as const
  expect(() => apply(t, reply, [t], null)).toThrow('用户本人')
  answer(t, { ...reply, choice: 'hold' })
  expect(t.stage).toBe('decision')
  expect(() => answer(t, reply)).toThrow('已经处理')
  const freshReply = { ...reply, replyRef: 'msg_b', verified: true }
  t.version++
  expect(() => answer(t, freshReply)).toThrow('迟到答复')
  t.version--
  apply(t, freshReply, [t], null)
  expect(t.stage).toBe('plan')
  expect(pending(t)).toBe('solution')
  expect(t.review?.accepted.experience).toMatchObject({ artifact: 'prototype 1', request, version: 1 })
  expect(() => apply(t, freshReply, [t], null)).toThrow('迟到答复')
})
it('keeps the original item and version on card prompts and distinguishes scope cancellation', () => {
  const t = sample()
  start(t, proposal, 'change')
  const host = vi.fn()
  ask(host, null, 1, t.approval!, 7)
  expect(host.mock.calls[0].slice(1, 7)).toEqual(['bot', 'item', 'set', 1, '--expected-version', 7])
  expect(host.mock.calls[0].at(-1)).toBe('放弃本次变更')
  answer(t, { request: t.approval!.id, choice: 'cancel', note: 'keep', replyRef: 'msg_cancel' })
  expect(t.stage).toBe('plan')
  const out = {
    item: 1,
    version: 2,
    board: { status: 'in-progress', next: 'next' },
    scopeUpdate: { impact: 'change', criteria: ['A', 'B'] },
  }
  update(host, null, { version: 8, doneMeans: 'old' }, out)
  expect(host.mock.calls[1]).toContain('old\n当前生效 v2 · A、B')
  expect(() => update(host, null, { version: 8 }, out)).toThrow('核实原卡')
  expect(host).toHaveBeenCalledTimes(2)
})
