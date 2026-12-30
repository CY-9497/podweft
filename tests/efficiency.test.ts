import { expect, it, vi, afterEach } from 'vitest'
import { join } from 'node:path'
import { sandbox } from './fixture'
import { Connection, Path } from '../scheduler/runtime'
import { withDb } from '../engine/store'
import { CallSignals, summarizeSignals } from '../engine/call-signals'
import {
  aggregate,
  build_key,
  classify,
  category,
  probe,
  progress_hint,
  report,
  observe,
} from '../scheduler/efficiency'
afterEach(() => vi.unstubAllEnvs())

it('distinguishes repeated reads from changes, search misses, assertion runs and browser setup', () => {
  const signals = new CallSignals()
  signals.record({ name: 'shell', command: 'Get-Content foo.ts', digest: 'abc', bytes: 400, code: 0 })
  signals.record({ name: 'shell', command: 'cat foo.ts', digest: 'abc', bytes: 400, code: 0 })
  signals.record({ name: 'shell', command: 'cat foo.ts', digest: 'xyz', bytes: 400, code: 0 })
  signals.record({ name: 'shell', command: 'rg missing src', bytes: 0, code: 1 })
  signals.record({ name: 'shell', command: 'npm test', code: 1 })
  signals.record({ name: 'shell', command: 'pnpm exec playwright install chromium', code: 1, ms: 97000 })
  expect(signals.counts()).toMatchObject({
    duplicateContent: 1,
    searchMiss: 1,
    testExit: 1,
    browserSetup: 1,
    unclassified: 1,
  })
  expect(JSON.stringify(signals.counts())).not.toMatch(/foo|chromium|abc|xyz/)
})

it('keeps test preparation hints per chat and does not infer a test from filenames', () => {
  const signals = new CallSignals()
  for (let i = 0; i < 16; i++) signals.record({ command: 'Get-Content vitest.config.ts' })
  signals.record({ command: 'rg jest tests' })
  expect(signals.counts()).toMatchObject({ checks: 0, lookupsBeforeTest: 17 })
  const row = { activity: { signals: signals.counts() } }
  expect(summarizeSignals([row, row])).toMatchObject({ maxLookupsBeforeTest: null, recommendations: [] })
  for (let i = 0; i < 15; i++) signals.record({ command: 'git grep abc' })
  signals.record({ command: 'mvn -pl module test' })
  expect(summarizeSignals([{ activity: { signals: signals.counts() } }], true)).toMatchObject({
    maxLookupsBeforeTest: 32,
    recommendations: [expect.stringContaining('targeted')],
  })
})
it('coalesces interpreter mismatches into batches, excluding explicit bridges and no-match searches', () => {
  const cmd = 'cmd /d /c Get-Content tests.log'
  expect(
    classify([
      [2000, cmd, 1],
      [1000, cmd, 9009],
      [4000, cmd, 255],
      [6000, cmd, 1],
      [301000, cmd, 1],
      [350000, 'cmd /c pwsh Get-Content', 1],
    ]),
  ).toEqual({ errors: 5, batches: 3, level: 'lead', firstAlert: '1970-01-01T00:05:01+00:00' })
  expect(category('rg missing src', 1, '')).toEqual([null, null])
  expect(category('npx playwright test', 1, 'strict mode violation')).toEqual(['test', 'locator'])
  expect(category('node tests.mjs', 1, 'regex parse error')).toEqual(['script', 'script'])
})
it('separates expensive builds by goal and ignores canceled work', () => {
  expect(build_key('mvn.cmd -pl api test')).toEqual(['mvn', '-pl api test'])
  expect(build_key('$mvn test')).toBeNull()
  expect(build_key("$mvn='C:\\tools\\mvn.cmd'; & $mvn test")).toEqual(['mvn', 'test'])
  expect(
    aggregate([
      [0, 'bun run build', 1, 60000, 'TypeError', 'failed'],
      [4000, 'bun run build', 0, 30000, '', 'done'],
      [8000, 'bun run build', 0, 40000, '', 'done'],
      [10000, 'bun run build', 1, 50000, 'timeout', 'canceled'],
      [12000, 'bun run test', 1, null, 'timeout', 'failed'],
      [14000, 'rg missing src', 1, 120, '', 'failed'],
    ]),
  ).toMatchObject({
    calls: 6,
    failedCalls: 3,
    knownFailedMs: 60120,
    unknownDuration: 1,
    repeatedBuild: { count: 3, ms: 130000 },
    groups: { script: 1, timeout: 1 },
  })
})
it('limits diagnostics to the assignment window and strips session identifiers and command text', () => {
  const p = sandbox()
  vi.stubEnv('ORCA_USER_DATA_PATH', p.cache)
  const file = join(p.cache, 'agent-session-domain.db')
  withDb(
    file,
    (db) => {
      db.db.exec('CREATE TABLE journal_items(session_id,kind,hidden,payload_json)')
      for (const [when, hidden] of [
        [2000, 0],
        [6000, 0],
        [7000, 1],
        [10000, 0],
      ]) {
        const payload = {
          observedAt: when,
          body: {
            exitCode: 1,
            state: 'failed',
            durationMs: 30000,
            input: { command: 'node example.mjs' },
            output: { head: 'AssertionError' },
          },
        }
        db.run("INSERT INTO journal_items VALUES('chat-1','tool-call',?,?)", hidden, JSON.stringify(payload))
      }
    },
    'create',
  )
  const since = new Date(1000).toISOString(),
    until = new Date(6000).toISOString()
  expect(probe('orca_session_id:chat-1', since, until, Path(file))).toMatchObject({
    family: 'test',
    errors: 2,
    level: 'hint',
    knownFailedMs: 60000,
  })
  const job = { chat: 'chat-1', role: '测试工程师', since, ref: 'msg_one' }
  expect(observe(job)).toMatchObject({ family: 'test', level: 'lead' })
  expect(observe(job)).toBeNull()
  const db = new Connection(p.db)
  try {
    for (const op of ['reserve', 'attach', 'release']) {
      const payload = { ...job, job: 'qa', op }
      db.run(
        'INSERT INTO events VALUES(?,?,?,?)',
        op,
        1,
        op === 'release' ? until : since,
        JSON.stringify(payload),
      )
    }
    const output = report(db, { item: 1 })
    expect(output).toMatchObject({
      coverage: 1,
      attempts: [{ role: job.role, since, until, signal: { level: 'hint' } }],
    })
    expect(JSON.stringify(output)).not.toMatch(/chat-1|example.mjs|msg_one|AssertionError/)
  } finally {
    db.finish(false)
  }
})
it('requires a bound role and respects the QA and development progress thresholds', () => {
  const job = { ref: 'msg_test', role: '测试工程师', progressAt: new Date(0).toISOString() }
  expect(progress_hint(job, new Date(299999))).toBeNull()
  expect(progress_hint(job, new Date(300000))).toMatchObject({ minutes: 5 })
  expect(progress_hint({ ...job, role: '前端工程师' }, new Date(900000))).toBeNull()
  expect(progress_hint({ ...job, role: '前端工程师', development: true }, new Date(900000))).toMatchObject({
    minutes: 15,
  })
})
