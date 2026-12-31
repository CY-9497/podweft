import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { nodeDirectories } from './mac'
import { join } from 'node:path'
import { schedulerFiles, versionBaseline, versionState } from './scheduler-sync'
import type { Storage } from './types'
import { promisify } from 'node:util'

export function supportedNode(version: string) {
  const match = /^v?(\d+)\.(\d+)\.\d+$/.exec(version)
  return !!match && (+match[1] > 22 || (+match[1] === 22 && +match[2] >= 16))
}

// The desktop's embedded Node can differ from the one running coord.cjs.
// Finder launches may omit Homebrew from PATH. Always skip relative entries.
export async function nodeVersion(path?: string) {
  if (path === '') return ''
  const file = process.platform === 'win32' ? 'node.exe' : 'node'
  for (const dir of nodeDirectories(path ?? process.env.PATH ?? '')) {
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
export type VersionGroup = 'skill' | 'scripts' | 'references'
export type VersionCounts = Partial<Record<Exclude<ReturnType<typeof versionState>, 'match'>, number>>
export type Diagnostics = {
  skill: Parity
  scripts: Parity
  references: Parity
  versions?: Partial<Record<VersionGroup, VersionCounts>>
  pending?: import('./scheduler-sync').PendingSync
}

// Routine checks report only category status. The explicit synchronization
// preview lists bundled names, never personal files or their contents.
export async function diagnostics(
  home: string,
  bundled: string,
  storage: Pick<Storage, 'get'>,
): Promise<Diagnostics> {
  try {
    const base = await versionBaseline(storage)
    const files = schedulerFiles(home, bundled)
    const versions: NonNullable<Diagnostics['versions']> = {}
    for (const file of files) {
      const state = versionState(file, base)
      if (state === 'match') continue
      const group =
        file.name === 'SKILL.md' ? 'skill' : file.name.startsWith('scripts/') ? 'scripts' : 'references'
      const counts: VersionCounts = (versions[group] ??= {})
      counts[state] = (counts[state] ?? 0) + 1
    }
    function group(prefix: string): Parity {
      const statuses = new Set(files.filter((f) => f.name.startsWith(prefix)).map((f) => f.status))
      return (['unknown', 'missing', 'different', 'match'] as const).find((s) => statuses.has(s)) ?? 'unknown'
    }
    return {
      skill: group('SKILL.md'),
      scripts: group('scripts/'),
      references: group('references/'),
      versions,
    }
  } catch {
    return { skill: 'unknown', scripts: 'unknown', references: 'unknown' }
  }
}
