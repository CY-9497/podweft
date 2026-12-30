import { afterEach, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { main } from '../scheduler/cli'
import { insert, sample, sandbox, stamp } from './fixture'
import { withDb } from '../engine/store'
import { fresh, execute } from '../scheduler/rd'
import { Path } from '../scheduler/paths'
import { lookup } from '../scheduler/queries'
import * as recovery from '../scheduler/recover_all'
import * as publish from '../engine/publication'
import * as coord from '../scheduler/coord'
import { failure } from '../scheduler/failures'
import { CliError } from '../scheduler/collections'

const transport = vi.hoisted(() => vi.fn())
vi.mock('../host/cli', () => ({
  runOrcaSync: transport,
  orcaProfile: () => {
    throw Error('no live profile')
  },
}))
vi.mock('../engine/publication', () => ({ publicationActor: vi.fn(), executePush: vi.fn() }))
const reviewer = { name: 'review', id: 'r' }
afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
})
function run(name: string, ...args: string[]) {
  const code = process.exitCode
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    process.exitCode = 0
    main(name, [...args, '--lang', 'en'])
    expect(log).toHaveBeenCalledOnce()
    return { status: Number(process.exitCode), out: JSON.parse(log.mock.calls[0][0]) }
  } finally {
    log.mockRestore()
    process.exitCode = code
  }
}
it('refuses stale restores, malformed input, and sandbox writes to the host before dispatch', () => {
  const p = sandbox(),
    file = join(p.home, '用例 sample.json')
  insert(p, sample(1))
  const before = readFileSync(p.db)
  const rd = (...args: string[]) => run('rd', ...args, '--sandbox', p.base)
  expect(rd('restore-cases', '1', '--rev', '0', '--apply').status).toBe(2)
  expect(rd('publish', '1').status).toBe(2)
  expect(rd('next', '1').status).toBe(2)
  expect(rd('act', '0').out.code).toBe('invalid_item')
  expect(rd('summary', 'bad').out.code).toBe('invalid_item')
  expect(rd('apply', '--file', file).out.code).toBe('invalid_file')
  writeFileSync(file, Buffer.from([255]))
  expect(rd('apply', '--file', file).out.code).toBe('invalid_file')
  writeFileSync(file, '{"role":"test","action":"dispatch","accountCount":3}')
  expect(rd('act', '1', '--file', file).out.code).toBe('invalid_input')
  expect(rd('apply', '{}', '--file', file).status).toBe(2)
  expect(rd('show', '1', '--file', file).status).toBe(2)
  expect(rd('list', '--apply').status).toBe(2)
  expect(rd('list', '--phase', 'p').status).toBe(2)
  expect(readFileSync(p.db)).toEqual(before)
  expect(transport).not.toHaveBeenCalled()
  expect(publish.executePush).not.toHaveBeenCalled()
})
it('checks reviewer binding and chat ownership before handing a request to the push executor', () => {
  vi.mocked(publish.publicationActor).mockReturnValue({ reviewer, chat: 'child' })
  transport
    .mockReturnValueOnce({ bots: [{ ...reviewer, paused: true }] })
    .mockReturnValueOnce({ bots: [reviewer] })
    .mockReturnValueOnce({ bot: 'review', chats: [{ id: 'other', self: true }] })
    .mockReturnValueOnce({ bots: [reviewer] })
    .mockReturnValueOnce({ bot: 'review', chats: [{ id: 'child', self: true }] })
  for (let i = 0; i < 2; i++) expect(run('rd', 'publish', '2').status).toBe(2)
  expect(publish.executePush).not.toHaveBeenCalled()
  vi.mocked(publish.executePush).mockImplementation(() => {
    throw new CliError({}, 'orca_unconfirmed')
  })
  expect(run('rd', 'publish', '2')).toMatchObject({ status: 2, out: { code: 'orca_unconfirmed' } })
  expect(publish.executePush).toHaveBeenCalledExactlyOnceWith(expect.any(String), 2, 'child')
})
it('limits recovery to the specified request and rejects invalid decisions before touching the host', () => {
  const scan = vi.spyOn(recovery, 'inspect_all').mockImplementation(() => {
    throw new CliError({}, 'orca_unavailable')
  })
  const act = vi.spyOn(recovery, 'transition').mockImplementation(() => {
    throw new CliError({}, 'orca_unconfirmed')
  })
  const recover = (...args: string[]) => run('recover_all', ...args)
  for (const args of [
    ['scan', '--item', '2'],
    ['take'],
    ['confirm', '2', '--notice', 'n'],
    ['resolve', '2', '--notice', 'n', '--proof', 'guess'],
    ['finish', '2', '--notice', 'n', '--outcome', 'guess'],
  ])
    expect(recover(...args).status).toBe(2)
  expect(act).not.toHaveBeenCalled()
  expect(scan).not.toHaveBeenCalled()
  expect(recover('notify', '--item', '2').out.code).toBe('orca_unavailable')
  expect(scan).toHaveBeenCalledExactlyOnceWith(null, true, 2)
  expect(recover('take', '2', '--notice', 'n', '--message', 'msg_1').out.code).toBe('orca_unconfirmed')
  expect(act).toHaveBeenCalledTimes(1)
  expect(transport).not.toHaveBeenCalled()
})
it('preserves independent coordination failures in one response and never retries a submission', () => {
  const open = vi.spyOn(coord, 'main').mockReturnValueOnce([failure(new CliError({}, 'orca_unavailable'))])
  expect(run('coord', 'open').status).toBe(2)
  expect(open).toHaveBeenCalledOnce()
})
it('keeps queries read-only on missing, stale or ambiguous data', () => {
  const p = sandbox(false),
    home = Path(p.base)
  const query = (action: string, arg: string, inputText?: string) =>
    lookup({ action, arg, orca: null, sandbox: home, inputText }, home, (db) => db.run('DELETE FROM tickets'))
  expect(() => query('context', 'ref')).toThrow(/台账/)
  expect(existsSync(p.db)).toBe(false)
  const stored = sandbox()
  const read = (action: string, arg: string, inputText?: string) =>
    lookup({ action, arg, orca: null, sandbox: Path(stored.base), inputText }, Path(stored.base), (db) =>
      db.run('DELETE FROM tickets'),
    )
  insert(stored, sample())
  const before = readFileSync(stored.db)
  expect(() => read('context', 'ref')).toThrow(/readonly/i)
  expect(() => read('efficiency', '1')).toThrow(/模拟/)
  expect(read('deliveries', '1')).toEqual([])
  expect(() => read('related', '', '{"projectId":"absent"}')).toThrow(/项目/)
  expect(() => read('environment', '', '{"projectId":"absent"}')).toThrow(/项目/)
  expect(readFileSync(stored.db)).toEqual(before)
  expect(transport).not.toHaveBeenCalled()
})
it('rolls back a rejected environment switch and rejects stale replies after reopening on the original run', () => {
  const p = sandbox()
  const t = {
    ...fresh({ item: 1, project: 'demo', criteria: ['old'], title: 'task' }, stamp),
    stage: 'done',
    rev: 1,
    projectId: 'demo',
    run: 'run_x',
    workspace: { kind: 'primary', path: p.home },
    testRef: 'msg_old',
  }
  insert(p, t)
  writeFileSync(
    join(p.base, 'projects.json'),
    JSON.stringify({
      projects: { demo: { environment: 'dev', personalBranch: 'mine', integrationBranch: 'main' } },
    }),
  )
  writeFileSync(
    join(p.base, 'environments.json'),
    JSON.stringify({
      environments: {
        dev: { mode: 'single', services: ['localhost/9910'] },
        next: { mode: 'single', projects: ['demo'], services: ['localhost/9911'] },
      },
    }),
  )
  const apply = (fields: object) =>
    execute({
      sandbox: Path(p.base),
      action: 'apply',
      arg: JSON.stringify({
        item: 1,
        rev: 1,
        version: 1,
        event: 'resume',
        op: 'reopen',
        criteria: ['new'],
        note: 'continue',
        ...fields,
      }),
      orca: null,
    })
  expect(() => apply({ environment: 'absent' })).toThrow(/环境/)
  expect(withDb(p.db, (db) => db.tickets()[0])).toEqual(t)
  expect(withDb(p.db, (db) => db.all('SELECT * FROM events'))).toHaveLength(0)
  expect(apply({ environment: 'next' })).toMatchObject({ version: 2, rev: 2 })
  expect(apply({ environment: 'next' })).toMatchObject({ duplicate: true })
  expect(() => apply({ event: 'late', op: 'release', ref: 'msg_old', job: 'qa', confirmed: true })).toThrow(
    /变更/,
  )
  const [updated] = withDb(p.db, (db) => db.tickets())
  expect(updated).toMatchObject({
    version: 2,
    run: 'run_x',
    stage: 'plan',
    environment: 'next',
    criteria: ['new'],
  })
  expect(updated.workspace).toBeUndefined()
  expect(updated.testRef).toBeUndefined()
  expect(withDb(p.db, (db) => db.all('SELECT * FROM events'))).toHaveLength(1)
})

it('preserves the original account hold until the matching event is explicitly cleared', () => {
  const p = sandbox(),
    account = 'account:local/id-1'
  const key = 'hold:' + account
  withDb(p.db, (db) => db.put(key, { event: 'hold1', item: 1, reason: 'unknown' }), 'write')
  const clear = (event: string, confirmedOffline: boolean) =>
    execute({
      action: 'account-clear',
      arg: null,
      sandbox: Path(p.base),
      orca: null,
      inputText: JSON.stringify({ event, account, confirmedOffline }),
    })
  const hold = () => withDb(p.db, (db) => db.one('SELECT name FROM config WHERE name=?', key))
  expect(() => clear('hold1', false)).toThrow(/离线/)
  expect(() => clear('old', true)).toThrow(/变更/)
  expect(hold()).toBeDefined()
  expect(clear('hold1', true)).toMatchObject({ wake: [] })
  expect(hold()).toBeUndefined()
  expect(() => clear('hold1', true)).toThrow(/变更/)
  expect(transport).not.toHaveBeenCalled()
})
it('precheck returns exit status 1 for an empty queue without producing an error or scheduling a job', () => {
  const p = sandbox()
  const previous = process.exitCode
  const output = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    main('rd', ['patrol', '--precheck', '--sandbox', p.base])
    expect(process.exitCode).toBe(1)
    expect(output).not.toHaveBeenCalled()
    expect(transport).not.toHaveBeenCalled()
  } finally {
    process.exitCode = previous
  }
})

it.each(['handoff', 'test-results'])(
  'explains %s --help without a receipt, host call or write',
  (command) => {
    const result = run('rd', command, '--help')
    expect(result.status).toBe(0)
    expect(result.out.usage).toContain(command + ' <ref> --file')
    expect(result.out).toHaveProperty('fields')
    expect(transport).not.toHaveBeenCalled()
    expect(run('rd', command, '--help', '--apply').status).toBe(2)
  },
)
