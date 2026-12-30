import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'
import { schedulerFiles } from './scheduler-sync'
import { promisify } from 'node:util'

export function supportedNode(version: string) {
  const match = /^v?(\d+)\.(\d+)\.\d+$/.exec(version)
  return !!match && (+match[1] > 22 || (+match[1] === 22 && +match[2] >= 16))
}

// The desktop's embedded Node can differ from the one running coord.cjs.
// Resolve only absolute PATH entries, never an executable in a project folder.
export async function nodeVersion(path = process.env.PATH || '') {
  const file = process.platform === 'win32' ? 'node.exe' : 'node'
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const exe = join(dir, file)
    if (!(await stat(exe).catch(() => null))?.isFile()) continue
    const { stdout } = await promisify(execFile)(exe, ['--version'], {
      windowsHide: true,
      timeout: 3000,
      maxBuffer: 512,
      env: { ...process.env, NODE_OPTIONS: '' },
    })
    const version = stdout.trim()
    return /^v\d+\.\d+\.\d+$/.test(version) ? version : ''
  }
  return ''
}

export type Parity = 'match' | 'different' | 'missing' | 'unknown'
export type Diagnostics = {
  skill: Parity
  scripts: Parity
  references: Parity
  pending?: import('./scheduler-sync').PendingSync
}

// Routine checks report only category status. The explicit synchronization
// preview lists bundled names, never personal files or their contents.
export async function diagnostics(home: string, bundled: string): Promise<Diagnostics> {
  try {
    const files = schedulerFiles(home, bundled)
    function group(prefix: string): Parity {
      const statuses = new Set(files.filter((f) => f.name.startsWith(prefix)).map((f) => f.status))
      return (['unknown', 'missing', 'different', 'match'] as const).find((s) => statuses.has(s)) ?? 'unknown'
    }
    return { skill: group('SKILL.md'), scripts: group('scripts/'), references: group('references/') }
  } catch {
    return { skill: 'unknown', scripts: 'unknown', references: 'unknown' }
  }
}
