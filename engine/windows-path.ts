import { realpathSync } from 'node:fs'
import { relative } from 'node:path'

// On Windows the built-in realpath can preserve 8.3 names while Git and
// fs.promises.realpath expand them. Do not bless a redirected directory as
// a trusted root or require normal, possibly offline paths to exist.
export function expandShortPath(path: string) {
  if (process.platform !== 'win32' || !/~\d+(?:\.[^\\/]*)?(?:[\\/]|$)/.test(path)) return path
  try {
    if (relative(path, realpathSync(path))) return path
    return realpathSync.native(path)
  } catch {
    return path
  }
}
