import { it, expect } from 'vitest'
import { diagnoseEmptyBoard } from '../src/ui/empty-board'
import type { SetupPreview } from '../src/ui/contracts'
const ready = {
  nodeReady: true,
  cli: true,
  ledger: 'ready',
  parity: { skill: 'match', scripts: 'match' },
  index: 0,
  leadLinked: true,
  specialists: ['dev'],
  published: true,
  ownerMatches: true,
} as SetupPreview['readiness']
const roles = [
  { on: true, bot: 'a', name: '研发总负责人' },
  { on: true, bot: 'b', name: '开发人员' },
]
const diagnose = (change: Partial<typeof ready>, bindings = roles, index = 0) =>
  diagnoseEmptyBoard({ ...ready, ...change }, bindings, index)
it('distinguishes host failures, incomplete roles, and a genuinely empty board', () => {
  expect(diagnoseEmptyBoard(null, roles, 0)).toBe('unknown')
  expect(diagnose({ cli: false }, [])).toBe('env')
  expect(diagnose({ nodeReady: false })).toBe('env')
  expect(diagnose({ leadLinked: false })).toBe('roles')
  expect(diagnose({ published: false })).toBe('roles')
  expect(diagnose({ specialists: [] })).toBe('roles')
  expect(diagnose({ ownerMatches: false })).toBe('roles')
  expect(diagnose({}, [{ on: false, bot: 'x', name: '开发' }])).toBe('roles')
  expect(diagnose({}, [{ on: true, bot: 'x', name: '开发' }])).toBe('roles')
  expect(diagnose({}, [{ on: true, bot: 'x', name: '开发' }, roles[1]], 1)).toBe('roles')
  expect(diagnose({})).toBe('tasks')
  expect(diagnose({ published: false }, roles, 1)).toBe('tasks')
})
