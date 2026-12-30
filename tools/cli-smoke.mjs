// Opt-in only. Read the selected local instance, without sending messages,
// activating a plugin, touching the ledger or dumping real host responses.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
const { values } = parseArgs({
  options: {
    bot: { type: 'string' },
    item: { type: 'string' },
    run: { type: 'string' },
    snapshot: { type: 'boolean' },
    databases: { type: 'boolean' },
  },
})
const root = fileURLToPath(new URL('../', import.meta.url))
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './host/cli'
 export * from './host/contract-snapshot'
 export {checkSessions} from './host/sessions'
 export {cardPath} from './host/items'
 export {checkDatabase} from './engine/schema'`,
    resolveDir: root,
  },
  write: false,
  bundle: true,
  target: 'node22',
  platform: 'node',
  format: 'esm',
})
const api = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const cli = api.createOrcaCli()
const baseline = values.snapshot
  ? null
  : JSON.parse(await readFile(new URL('../tests/fixtures/orca-cli.json', import.meta.url), 'utf8'))
const report = { version: '', responses: {} }
const log = values.snapshot ? console.error : console.log
async function probe(name, ...extra) {
  const args = [...api.commands[name], ...extra]
  try {
    const result = await cli(...args)
    if (name === 'status') {
      if (!result.app.running || result.runtime?.reachable === false) throw Error()
      report.version = api.runtimeVersion(result) ?? 'unknown'
      log('Orca runtime', report.version)
    }
    const sample = api.projectContract(name, result)
    if (Object.values(sample).some((v) => Array.isArray(v) && !v.length)) {
      log('SKIP', name, 'empty list')
      if (values.snapshot) process.exitCode = 1
      return
    }
    report.responses[name] = sample
    const diff = baseline ? api.compareContract(baseline.responses[name], sample) : []
    if (diff.length) {
      console.error('DRIFT', name, diff.join(', '))
      process.exitCode = 1
    } else log('PASS', name)
    return result
  } catch (e) {
    console.error(
      'FAIL',
      name,
      e instanceof api.CliShapeError ? e.issue : 'check the local runtime and permissions',
    )
    process.exitCode = 1
  }
}
async function check() {
  if (!(await probe('status'))) return
  await probe('bot list')
  await probe('plugin list')
  if (values.bot && !values.bot.startsWith('-')) {
    await probe('bot chats', '--bot', values.bot)
    await probe('bot item list', '--bot', values.bot, '--all', '--limit', '3')
  } else if (values.bot !== undefined) throw Error()
  if (values.item) {
    if (!/^[1-9]\d*$/.test(values.item)) throw Error()
    await probe('bot item show', values.item)
  }
  if (values.run) {
    if (!/^run_[a-zA-Z0-9_-]+$/.test(values.run)) throw Error()
    await probe('orchestration inbox', '--run', values.run, '--limit', '3', '--full')
  }
  if (values.databases) {
    const cache = api.orcaProfile()
    for (const [key, data] of Object.entries({
      sessions: api.checkSessions(cache),
      items: api.checkDatabase(api.cardPath(cache), 'items'),
    })) {
      log(key, data.status, data.userVersion ?? 'unknown', data.issues.join(', '))
      if (data.status !== 'ready') process.exitCode = 1
    }
  }
  if (values.snapshot) {
    if (process.exitCode || Object.keys(report.responses).length !== Object.keys(api.commands).length) {
      console.error('No snapshot. Provide --bot, --item and --run with populated local examples.')
      process.exitCode = 1
      return
    }
    console.log(JSON.stringify(report, null, 2))
  }
}
await check().catch(() => {
  console.error('Check CLI probe arguments and local access.')
  process.exitCode = 1
})
