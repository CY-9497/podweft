import { existsSync } from 'node:fs'
import { posix, win32 } from 'node:path'

export function macProfile(home: string, exists: (path: string) => boolean = existsSync) {
  const base = posix.join(home, 'Library', 'Application Support')
  const normal = posix.join(base, 'Orca')
  const lower = posix.join(base, 'orca')
  return !exists(normal) && exists(lower) ? lower : normal
}

export function macCliPaths(home: string, execPath: string) {
  // Electron helpers can themselves be nested .app bundles.
  const bundle = execPath.match(/^(.+?\.app\/Contents)\//)?.[1]
  const roots = bundle
    ? [bundle]
    : ['/Applications', posix.join(home, 'Applications')].map((p) => posix.join(p, 'Orca.app/Contents'))
  return roots.map((p) => posix.join(p, 'Resources/bin/orca'))
}

export function nodeDirectories(path: string, platform: NodeJS.Platform = process.platform) {
  const paths = platform === 'win32' ? win32 : posix
  const dirs = path.split(paths.delimiter).filter((d) => paths.isAbsolute(d))
  if (platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin')
  return [...new Set(dirs)]
}
