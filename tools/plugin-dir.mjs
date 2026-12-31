// Export trusted runtime files from this checkout, including local rebuilds.
// Never clear or reuse an existing directory, even for the same plugin ID.
import { execFileSync } from 'node:child_process'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = realpathSync.native(fileURLToPath(new URL('../', import.meta.url)))
const args = process.argv.slice(2)
if (args.length && (args.length !== 2 || args[0] !== '--out' || !args[1].trim()))
  throw Error('npm run plugin:dir -- [--out <new directory>]')
const manifest = JSON.parse(readFileSync(join(root, 'orca-plugin.json'), 'utf8'))
const names = new Set(['orca-plugin.json', 'LICENSE', 'THIRD-PARTY-NOTICES.md', manifest.main, manifest.icon])
for (const asset of [manifest.cover, ...manifest.screenshots]) names.add(asset.path)
function source(name) {
  const path = resolve(root, name)
  const rel = relative(root, path)
  if (
    !rel ||
    rel.startsWith('..') ||
    isAbsolute(rel) ||
    !lstatSync(path).isFile() ||
    realpathSync.native(path) !== path
  )
    throw Error('Expected an ordinary runtime file in the checkout: ' + name)
  return path
}
for (const { entry } of manifest.contributes.panels) {
  names.add(entry)
  const html = readFileSync(source(entry), 'utf8')
  for (const [, ref] of html.matchAll(/(?:href|src)=["']([^"']+)["']/g)) {
    if (!ref.startsWith('./')) throw Error('Expected a local panel asset')
    names.add(join(dirname(entry), ref.split(/[?#]/)[0]))
  }
}
// Local drafts, credentials, and test data must stay out of the export.
const skills = execFileSync('git', ['ls-files', '-z', '--', 'skills/', 'general-guides/*.md'], {
  cwd: root,
  encoding: 'utf8',
  windowsHide: true,
})
  .split('\0')
  .filter(Boolean)
if (!skills.includes('skills/rd-orchestrator/scripts/engine.cjs'))
  throw Error('Run in the Podweft Git checkout')
for (const name of skills) names.add(name)
const files = [...names].map((name) => source(name))
const entries = new Set()
let bytes = 0
for (const file of files) {
  bytes += lstatSync(file).size
  for (let key = relative(root, file); key !== '.'; key = dirname(key)) entries.add(key)
}
if (entries.size > 2000 || bytes > 50_000_000) throw Error('Orca plugin size limit exceeded')
const out = args.length ? resolve(args[1]) : mkdtempSync(join(tmpdir(), 'podweft-plugin-'))
if (args.length) mkdirSync(out)
for (const file of files) {
  const dest = join(out, relative(root, file))
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(file, dest)
}
console.log(out)
