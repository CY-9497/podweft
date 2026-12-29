import { it, expect, expectTypeOf } from 'vitest'
import { randomUUID } from 'node:crypto'
import {
  assignment,
  check_chat,
  fresh,
  register_route,
  waits,
  next_step,
  val,
  names,
  key,
} from '../scheduler/rd'
import { stamp } from './fixture'
import { mutate, execute } from '../scheduler/rd'
const ticket = (item = 1): ReturnType<typeof fresh> => ({
  ...fresh({ item, title: 'demo', project: 'sample', criteria: ['check'] }, stamp),
  run: 'run-' + item,
  stage: 'test',
})
it('uses typed route and decision boundaries for the coordinator and runtime projection', () => {
  expectTypeOf<Parameters<typeof next_step>[0]>().not.toBeAny()
  expectTypeOf<Parameters<typeof mutate>[1]>().not.toBeAny()
  type Task = ReturnType<typeof fresh>
  expectTypeOf<string extends keyof Task ? true : false>().toEqualTypeOf<false>()
  expectTypeOf<string extends keyof Task['jobs'][string] ? true : false>().toEqualTypeOf<false>()
  expectTypeOf<ReturnType<typeof mutate>>().not.toBeAny()
  expectTypeOf<Parameters<typeof execute>[0]>().not.toBeAny()
  expectTypeOf<ReturnType<typeof next_step>>().not.toBeAny()
  expectTypeOf<Parameters<typeof check_chat>[0]>().not.toBeAny()
  expectTypeOf<ReturnType<typeof val>>().toEqualTypeOf<string>()
  expectTypeOf<ReturnType<typeof names>>().toEqualTypeOf<string[]>()
})
it('protects coordinator, owner and existing execution chats across tasks in either direction', () => {
  const t = ticket(),
    other = ticket(2)
  const role = '前端工程师',
    id = randomUUID(),
    lead = randomUUID(),
    home = randomUUID()
  const initial = { coordinatorChat: lead, parentChat: home, requestRef: 'msg_home', intakeId: 'work' }
  register_route(t, initial, [])
  const current = { role, chat: id, ref: 'msg', resources: [] }
  t.jobs.dev = current
  expect(check_chat(t, role, 'orca_session_id:' + id, [t], current)).toBe(id)
  for (const reserved of [home, lead]) expect(() => check_chat(t, role, reserved, [t], current)).toThrow()
  expect(() => check_chat(t, role, id, [t], {})).toThrow()
  expect(() => register_route(other, { ...initial, coordinatorChat: randomUUID() }, [t])).toThrow()
  other.usedChats = [id]
  expect(() => check_chat(t, role, id, [t, other], current)).toThrow()
})
it('respects approval, stop, workspace, handoff and deployment waits before dispatch', () => {
  const t = ticket()
  expect(assignment(t)).toBe('测试工程师')
  expect(next_step(t)).toMatchObject({ dispatch: { role: '测试工程师', chat: 'new' } })
  t.chats = { 测试工程师: 'qa' }
  expect(next_step(t)).toMatchObject({ dispatch: { chat: 'qa' } })
  t.testRef = 'msg'
  expect(next_step(t)).toEqual({ awaiting: 'verdict' })
  t.handoffs = { dev: { job: 'dev', role: 'dev', resources: [] } }
  expect(next_step(t)).toMatchObject({ dispatch: { step: 'recover', job: 'dev' } })
  t.slotWait = { dev: { role: 'dev', resources: [] } }
  expect(Object.keys(waits(t))).toEqual(['dev'])
  expect(next_step(t)).toEqual({})
  expect(next_step({ ...t, opsRunning: { request: 'perm' } })).toEqual({
    awaiting: 'ops-result',
    request: 'perm',
  })
  t.workspaceWait = { mode: 'write' }
  expect(next_step(t)).toEqual({ awaiting: 'workspace' })
  t.approval = { id: 'a', step: 'solution', artifact: 'document', version: 1, prior: 'test', summary: '确认' }
  expect(next_step(t)).toMatchObject({ awaiting: 'user' })
  t.checkStop = { x: { ref: 'other', role: 'dev', resources: [] } }
  expect(next_step(t)).toEqual({ awaiting: 'check-stop' })
  t.stage = 'done'
  t.temporary = {
    kind: 'temporary',
    mode: 'write',
    path: 'work',
    branch: 'feature',
    base: 'base',
    head: 'head',
    generation: 1,
  }
  expect(next_step(t)).toEqual({ nextAction: 'cleanup' })
})
it('normalizes service aliases, preserves Unicode limits and rejects duplicate scope after trimming', () => {
  expect(key('Service:127.0.0.1/8080/')).toBe('service:localhost/8080')
  expect(key('service-read:[::1]/api')).toBe('service-read:localhost/api')
  expect(() => key('account:x/')).toThrow()
  expect(val({ a: ' 🐋 ' }, 'a', 1)).toBe('🐋')
  expect(() => names({ a: [' v', 'v '] }, 'a')).toThrow()
})
