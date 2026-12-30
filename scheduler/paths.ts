import * as fs from 'node:fs'
import * as path from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { ValueError, ensure } from './collections'

// Git paths are relative to the real checkout. Resolve existing ancestors
// of a future file, including Windows junctions, before checking ownership.
function canonicalPath(p: string, strict = false): string {
  const absolute = path.resolve(p)
  if (strict || fs.existsSync(absolute)) return fs.realpathSync.native(absolute)
  const up = path.dirname(absolute)
  return up === absolute ? absolute : path.join(canonicalPath(up), path.basename(absolute))
}
export class FilePath {
  readonly value: string
  constructor(raw: unknown) {
    if (raw == null) throw new ValueError('路径缺失')
    this.value = String(raw).replaceAll('/', path.sep)
  }
  toString() {
    return this.value
  }
  toJSON() {
    return this.value
  }
  valueOf() {
    return this.value
  }
  get name() {
    return path.basename(this.value)
  }
  get parent() {
    return Path(path.dirname(this.value))
  }
  get anchor() {
    return path.parse(this.value).root
  }
  get parts() {
    return [this.anchor, ...this.value.slice(this.anchor.length).split(path.sep)].filter(Boolean)
  }
  isReserved() {
    return /^(?:CON|NUL|PRN|AUX|COM\d|LPT\d)(?:[.:]|$)/i.test(this.name)
  }
  resolve(opt: { strict?: boolean } = {}) {
    return Path(canonicalPath(this.value, !!opt.strict))
  }
  toPosix() {
    return this.value.replaceAll('\\', '/')
  }
  isAbsolute() {
    return path.isAbsolute(this.value)
  }
  exists() {
    return fs.existsSync(this.value)
  }
  isFile() {
    return fs.statSync(this.value, { throwIfNoEntry: false })?.isFile() || false
  }
  isDirectory() {
    return fs.statSync(this.value, { throwIfNoEntry: false })?.isDirectory() || false
  }
  isSymlink() {
    return fs.lstatSync(this.value, { throwIfNoEntry: false })?.isSymbolicLink() || false
  }
  isWithin(base: FilePath | string) {
    const rel = path.relative(String(base), this.value)
    return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
  }
  relativeTo(base: FilePath | string) {
    ensure(this.isWithin(base), '路径不属于当前目录')
    return Path(path.relative(String(base), this.value))
  }
  stat() {
    return fs.statSync(this.value)
  }
  mkdir() {
    fs.mkdirSync(this.value, { recursive: true })
  }
  readText() {
    return fs
      .readFileSync(this.value, 'utf8')
      .replace(/^\uFEFF/, '')
      .replaceAll('\r\n', '\n')
  }
  readBytes() {
    return fs.readFileSync(this.value)
  }
  glob(pattern: string) {
    return this.isDirectory() ? fs.globSync(pattern, { cwd: this.value }).map((s) => joinPath(this, s)) : []
  }
}
export const Path = Object.assign((p: unknown) => new FilePath(p), {
  home: () => new FilePath(homedir()),
})
export function joinPath(a: FilePath | string, b: string | FilePath): FilePath {
  return Path(path.isAbsolute(String(b)) ? String(b) : path.join(String(a), String(b)))
}
export function temporaryDirectory(prefix: string) {
  const name = fs.mkdtempSync(path.join(tmpdir(), prefix))
  return { value: name, finish: () => fs.rmSync(name, { recursive: true, force: true }) }
}
