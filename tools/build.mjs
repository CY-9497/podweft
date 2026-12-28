import { build } from 'esbuild'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('../', import.meta.url))
const buildOptions = {
  absWorkingDir: root,
  charset: 'utf8',
  resolveExtensions: ['.ts', '.js', '.mjs'],
  write: false,
  bundle: true,
  legalComments: 'inline',
  logLevel: 'warning',
}
const worker = await build({
  ...buildOptions,
  entryPoints: ['worker.ts'],
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'worker.mjs',
})
const panel = await build({
  ...buildOptions,
  entryPoints: ['src/app.ts'],
  define: {
    'process.env.NODE_ENV': '"production"',
    __VUE_OPTIONS_API__: 'false',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
  },
  platform: 'browser',
  format: 'iife',
  target: 'chrome120',
  minify: true,
  outfile: 'src/panel.js',
})
const scheduler = await build({
  ...buildOptions,
  entryPoints: ['scheduler/cli.ts'],
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: 'skills/rd-orchestrator/scripts/engine.cjs',
})
for (const file of [...worker.outputFiles, ...panel.outputFiles, ...scheduler.outputFiles]) {
  const old = await readFile(file.path).catch(() => null)
  if (old?.equals(file.contents)) continue
  await writeFile(file.path + '.tmp', file.contents)
  await rename(file.path + '.tmp', file.path)
}
