// Explicit, local opt-in. The normal build never expands the consent requested
// by an existing installation. Orca itself owns the approval prompt.
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const file = fileURLToPath(new URL('../orca-plugin.json', import.meta.url))
const flag = process.argv[2]
if (!['on', 'off'].includes(flag)) throw Error('npm run status-events -- on | off')
const enabled = flag === 'on'
const manifest = JSON.parse(readFileSync(file, 'utf8'))
const { contributes, capabilities } = manifest
const other = (contributes.events ?? []).filter((e) => e.on !== 'agent.status.changed')
if (enabled) other.push({ on: 'agent.status.changed' })
if (other.length) contributes.events = other
else delete contributes.events
manifest.capabilities = capabilities.filter((c) => c.kind !== 'agent:read')
if (enabled) manifest.capabilities.push({ kind: 'agent:read' })
const next = JSON.stringify(manifest, null, 2) + '\n'
if (next !== readFileSync(file, 'utf8')) {
  writeFileSync(file + '.tmp', next, { flag: 'wx' })
  renameSync(file + '.tmp', file)
}
console.log(
  enabled ? '已声明 agent:read，请在 Orca 中核对并同意新增权限后再使用。' : '已恢复默认文件事件模式。',
)
