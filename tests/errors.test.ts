import { expect, it } from 'vitest'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { sandbox } from './fixture'
import { Invalid } from '../engine/config'
import { failure } from '../scheduler/failures'
import { CliError, ValueError } from '../scheduler/collections'
import { CliShapeError } from '../host/cli-contract'
import { configErrorText, configFailure, configMessages, type ConfigCode } from '../engine/config-errors'
import { workflowSettings } from '../engine/workflow'

it('preserves existing CLI errors and exit status and localizes all bundled entry points', () => {
  const p = sandbox()
  function run(name: string, args: string[], language = 'zh') {
    const exe = join(process.cwd(), 'skills', 'rd-orchestrator', 'scripts', name + '.cjs')
    const out = spawnSync(process.execPath, [exe, ...args], {
      env: { ...process.env, HOME: p.home, USERPROFILE: p.home, PODWEFT_LANG: language },
      encoding: 'utf8',
      windowsHide: true,
    })
    expect(out.status, out.stderr).toBe(2)
    expect(out.stdout).not.toContain('do-not-echo')
    return JSON.parse(out.stdout)
  }
  expect(run('rd', ['show', '22', '--sandbox', p.base])).toMatchObject({
    code: 'missing_request',
    error: '事项未登记',
    next: expect.stringContaining('show'),
  })
  expect(run('rd', ['apply', '{do-not-echo', '--sandbox', p.base, '--lang', 'en'])).toMatchObject({
    code: 'invalid_json',
    error: 'Invalid JSON.',
  })
  const invalid = run(
    'rd',
    ['apply', '{"op":"note","item":-1,"event":"do-not-echo"}', '--sandbox', p.base],
    'en',
  )
  expect(invalid).toMatchObject({
    code: 'invalid_input',
    issues: [{ field: 'item', code: expect.any(String) }],
  })
  expect(invalid.error).toContain('item')
  for (const name of ['rd', 'coord', 'recover_all']) {
    const reply = run(name, ['unknown'], 'en')
    expect(reply.code).toBe('invalid_arguments')
    expect(reply.error + reply.next).not.toMatch(/\p{Script=Han}/u)
    expect(run(name, ['unknown', '--lang', 'zh'], 'en').error).toMatch(/\p{Script=Han}/u)
  }
  writeFileSync(p.db, 'do-not-echo')
  expect(run('rd', ['show', '1', '--sandbox', p.base], 'en')).toMatchObject({
    code: 'ledger_unavailable',
    next: expect.stringMatching(/Preserve/),
  })
}, 20000)
it('routes retries, incomplete batches and uncertain sends using codes rather than translated text', () => {
  expect(failure(new ValueError('changed', 'action_stopped'), 'en').next).toContain('correction')
  expect(failure(new ValueError('连续两次')).next).not.toContain('correction')
  expect(failure(new ValueError('部分完成', 'partial_steps', undefined, ['review']), 'en')).toMatchObject({
    completed: ['review'],
    code: 'partial_steps',
    next: expect.stringContaining('next'),
  })
  expect(failure(new CliShapeError('item.chat.id'), 'en')).toMatchObject({
    code: 'orca_incompatible',
    field: 'item.chat.id',
    hostCode: 'incompatible_output',
  })
  expect(failure(new CliError({}, 'orca_unconfirmed'), 'en')).toMatchObject({
    code: 'orca_unconfirmed',
    error: expect.stringContaining('Do not resend'),
  })
  expect(failure(new CliError({ code: 'agent_unknown' }))).toMatchObject({
    code: 'orca_rejected',
    hostCode: 'agent_unknown',
  })
  const busy = Object.assign(Error('do-not-echo'), { code: 'ERR_SQLITE_ERROR', errcode: 5 })
  expect(failure(busy).code).toBe('ledger_busy')
  for (const error of [busy, Error('内部路径 do-not-echo'), new SyntaxError('do-not-echo')])
    expect(JSON.stringify(failure(error))).not.toContain('do-not-echo')
})
it('renders configuration errors by code in either language and accepts older worker replies', () => {
  for (const code of Object.keys(configMessages) as ConfigCode[]) {
    const reply = configFailure(code, 32)
    expect(configErrorText(reply, 'zh')).toBe(reply.error)
    const en = configErrorText(reply, 'en')
    expect(en).toMatch(/[a-z]/i)
    expect(en).not.toMatch(/\p{Script=Han}|\{item\}/u)
  }
  expect(failure(new Invalid('pool_config'), 'en')).toMatchObject({
    code: 'config_invalid',
    configCode: 'pool_config',
    error: expect.stringContaining('authDomain'),
  })
  expect(configErrorText(configFailure('environment_busy', 32), 'en')).toContain('#32')
  expect(configErrorText({ error: '请补充必填字段' }, 'en')).toContain('required')
  const p = sandbox()
  const status = workflowSettings(p.db, undefined, {
    enabled: false,
    confirmed: true,
    version: 0,
    team: 0,
    revision: '1',
    flow: 0,
  })
  expect(status).toMatchObject({ code: 'workflow_stale', revision: '0' })
  expect(configErrorText(status, 'en')).toContain('Workflow settings changed')
})
