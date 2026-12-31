import { realpathSync } from 'node:fs'
import { relative } from 'node:path'

// On Windows the built-in realpath can preserve 8.3 names while Git and
// fs.promises.realpath expand them. Do not bless a redirected directory as
// a trusted root or require normal, possibly offline paths to exist.
export function expandSystemPath(path: string) {
  // macOS uses system aliases for temporary paths. Do not resolve
  // symlinks further down the tree when checking a trusted project root.
  if (process.platform === 'darwin') {
    const root = path.match(/^\/(var|tmp)(?=\/|$)/)?.[0]
    if (root)
      try {
        if (realpathSync.native(root) === '/private' + root) return '/private' + path
      } catch {
        /* offline */
      }
    return path
  }
  if (process.platform !== 'win32' || !/~\d+(?:\.[^\\/]*)?(?:[\\/]|$)/.test(path)) return path
  try {
    if (relative(path, realpathSync(path))) return path
    return realpathSync.native(path)
  } catch {
    return path
  }
}
