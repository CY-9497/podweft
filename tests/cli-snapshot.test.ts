import { it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { cliIssue } from '../host/cli-contract'
import { projectContract, compareContract, commands } from '../host/contract-snapshot'
const baseline = JSON.parse(readFileSync('tests/fixtures/orca-cli.json', 'utf8'))
it('replays the recorded local host shapes through the production read contracts', () => {
  for (const [name, args] of Object.entries(commands)) {
    const fixture = baseline.responses[name]
    expect(fixture, name).toBeDefined()
    expect(cliIssue(args, fixture), name).toBeUndefined()
    expect(projectContract(name, fixture)).toEqual(fixture)
  }
})
it('never records message data, private keys or host values. Empty lists supply no evidence of field loss', () => {
  const old = baseline.responses['orchestration inbox']
  const message = {
    ...old.messages[0],
    id: 'private',
    body: 'private',
    subject: 'private',
    payload: 'private',
    private: 'private',
  }
  const capture = projectContract('orchestration inbox', { messages: [message], other: 'private' })
  expect(JSON.stringify(capture)).not.toContain('private')
  expect(compareContract(old, capture)).toEqual([])
  expect(compareContract(old, { messages: [] })).toEqual([])
  delete message.from_handle
  expect(compareContract(old, projectContract('orchestration inbox', { messages: [message] }))).toContain(
    'messages[].from_handle',
  )
})
it('allows extra host fields but reports lost fields and type changes', () => {
  const example = baseline.responses['bot chats']
  expect(compareContract(example, { ...example, extra: 'test' })).toEqual([])
  expect(compareContract(example, { ...example, chats: [{ ...example.chats[0], home: 1 }] })).toEqual([
    'chats[].home',
  ])
})
