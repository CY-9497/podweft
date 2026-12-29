import { execFile } from 'node:child_process'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { delimiter, isAbsolute, join, relative } from 'node:path'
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
export type Diagnostics = { skill: Parity; scripts: Parity }

const text = async (file: string) =>
  (await readFile(file, 'utf8')).replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')

// Compare only files shipped by the plugin. Do not enumerate user files, follow
// redirected paths, apply overrides or send file names, hashes or text to the panel.
export async function diagnostics(home: string, bundled: string): Promise<Diagnostics> {
  const local = join(home, '.agents', 'skills', 'rd-orchestrator')
  async function compare(name: string): Promise<Parity> {
    const file = join(local, name)
    try {
      if (relative(file, await realpath(file)) || !(await stat(file)).isFile()) return 'unknown'
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unknown'
    }
    try {
      return (await text(join(bundled, name))) === (await text(file)) ? 'match' : 'different'
    } catch {
      return 'unknown'
    }
  }
  const skill = await compare('SKILL.md')
  try {
    const files = await readdir(join(bundled, 'scripts'), { withFileTypes: true })
    const results = new Set<Parity>()
    for (const file of files)
      if (file.isFile() && /\.(?:cjs|mjs|js|ps1)$/i.test(file.name))
        results.add(await compare(join('scripts', file.name)))
    for (const scripts of ['unknown', 'missing', 'different', 'match'] as const)
      if (results.has(scripts)) return { skill, scripts }
  } catch {
    // A missing or unreadable bundle cannot certify the user's installation.
  }
  return { skill, scripts: 'unknown' }
}
