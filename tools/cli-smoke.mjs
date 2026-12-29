// Opt-in only. Exercise the same pinned, local-only transport and output
// contracts as the worker, without starting it or opening either database.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  entryPoints: ['host/cli.ts'],
  write: false,
  bundle: true,
  target: 'node22',
  platform: 'node',
  format: 'esm',
})
const source = Buffer.from(outputFiles[0].contents).toString('base64')
const { createOrcaCli, CliShapeError, runtimeVersion } = await import('data:text/javascript;base64,' + source)
const run = createOrcaCli()
for (const args of [['status'], ['bot', 'list'], ['plugin', 'list']]) {
  const command = args.join(' ')
  try {
    const result = await run(...args)
    if (command === 'status') {
      if (!result.app.running || result.runtime?.reachable === false) {
        console.error('Orca local runtime unavailable. Check the running desktop instance.')
        process.exitCode = 1
        break
      }
      console.log('Orca runtime', runtimeVersion(result) ?? '(version not reported)')
    }
    console.log('PASS', command)
  } catch (error) {
    // Neither raw CLI output nor unfiltered exception text is safe to log.
    const reason =
      error instanceof CliShapeError
        ? 'incompatible result field ' + error.issue
        : 'check the selected Orca CLI, local runtime and permissions'
    console.error('FAIL', command, reason)
    process.exitCode = 1
    break
  }
}
