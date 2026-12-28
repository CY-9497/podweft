import { DatabaseSync } from 'node:sqlite'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as env from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { ensure, ValueError, CliError, Exit } from './collections'
export * from './collections'
export * from './strings'

type Data = Record<string, any>
export const entryFile = typeof __filename === 'string' ? __filename : process.argv[1]
export const os = {
  name: process.platform === 'win32' ? 'nt' : 'posix',
  environ: process.env,
  getenv: (key: string, d?: string) => process.env[key] ?? d ?? null,
  path: { normcase: (v: string) => path.normalize(v).toLowerCase() },
  link: (a: any, b: any) => fs.linkSync(String(a), String(b)),
  replace: (a: any, b: any) => fs.renameSync(String(a), String(b)),
}
export const uuid4 = () => ({ hex: randomUUID().replaceAll('-', '') })
export const uuid = { uuid4 }
export function UUID(v: string) {
  const hex = v.replaceAll('-', '').toLowerCase()
  ensure(/^[0-9a-f]{32}$/.test(hex), '无效的会话 ID')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5')
}
export const sys = {
  stdin: { read: () => fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''), bytes: () => fs.readFileSync(0) },
  exit: (code: number) => {
    throw new Exit(code)
  },
}
export const print = (text: string) => process.stdout.write(text + '\n')
export const time = { time: () => Date.now() / 1000 }
class Instant {
  constructor(readonly ms: number) {
    ensure(Number.isFinite(ms), '日期格式不正确')
  }
  timestamp() {
    return this.ms / 1000
  }
  valueOf() {
    return this.ms
  }
  isoformat(opt?: Data) {
    return new Date(this.ms)
      .toISOString()
      .replace(/\.(\d{3})Z$/, (_, d) =>
        opt?.timespec === 'seconds' || d === '000' ? '+00:00' : '.' + d + '000+00:00',
      )
  }
}
export const dt = {
  timezone: { utc: 0 },
  datetime: {
    fromtimestamp: (n: number, _?: unknown) => new Instant(n * 1000),
    fromisoformat: (s: string) => new Instant(Date.parse(s)),
    now: (_?: unknown) => new Instant(Date.now()),
  },
}
export const datetime = dt
export const hashlib = {
  sha256: (data: Buffer) => ({ hexdigest: () => createHash('sha256').update(data).digest('hex') }),
  file_digest: (file: Data, _?: string) => hashlib.sha256(fs.readFileSync(file.name)),
}
export function fileDigest(paths: any[]) {
  const hash = createHash('sha256'),
    block = Buffer.alloc(524288)
  for (const file of paths) {
    const name = String(file)
    hash.update(name)
    const fd = fs.openSync(name, 'r')
    try {
      let n
      while ((n = fs.readSync(fd, block, 0, block.length, null))) hash.update(block.subarray(0, n))
    } finally {
      fs.closeSync(fd)
    }
  }
  return hash.digest('hex')
}
// Preserve 64-bit Windows process creation timestamps in the existing SQLite JSON.
export function parse(raw: string) {
  return JSON.parse(raw, ((_k: string, v: any, context: Data) =>
    typeof v === 'number' &&
    Number.isInteger(v) &&
    !Number.isSafeInteger(v) &&
    /^-?\d+$/.test(context?.source)
      ? BigInt(context.source)
      : v) as any)
}
function stringify(value: any, options: Data = {}): string {
  if (value == null) return 'null'
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof FilePath) return stringify(value.toString(), options)
  if (Array.isArray(value) || value instanceof Set)
    return '[' + [...value].map((x) => stringify(x, options)).join(', ') + ']'
  if (typeof value === 'object') {
    const keys = Object.keys(value)
    if (options.sort_keys) keys.sort()
    return '{' + keys.map((k) => stringify(k, options) + ': ' + stringify(value[k], options)).join(', ') + '}'
  }
  const encoded = JSON.stringify(value)
  return options.ensure_ascii === false
    ? encoded
    : encoded.replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}
export const json = { loads: parse, dumps: stringify, load: (stream: Data) => parse(stream.read()) }
export function readUnique(raw: string) {
  const doc = parse(raw),
    stack: Set<string>[] = []
  for (const m of raw.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    const token = m[0]
    if (token === '{') stack.push(new Set())
    else if (token === '}') stack.pop()
    else if (token.endsWith(':')) {
      const k = JSON.parse(token.slice(0, -1)),
        keys = stack.at(-1)!
      ensure(!keys.has(k) && k !== '__proto__', '配置包含重复或无效分组')
      keys.add(k)
    }
  }
  return doc
}
function canonicalPath(p: string, strict = false): string {
  const absolute = path.resolve(p)
  if (strict || fs.existsSync(absolute)) return fs.realpathSync.native(absolute)
  const up = path.dirname(absolute)
  return up === absolute ? absolute : path.join(canonicalPath(up), path.basename(absolute))
}
export class FilePath {
  readonly value: string
  constructor(raw: any) {
    if (raw == null) throw new ValueError('路径缺失')
    this.value = String(raw).replaceAll('/', path.sep)
  }
  toString() {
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
  get parents() {
    return [this.parent, this.parent.parent]
  }
  is_reserved() {
    return /^(?:CON|NUL|PRN|AUX|COM\d|LPT\d)(?:[.:]|$)/i.test(this.name)
  }
  resolve(opt: Data = {}) {
    return Path(canonicalPath(this.value, !!opt.strict))
  }
  as_uri() {
    return pathToFileURL(this.value).href
  }
  as_posix() {
    return this.value.replaceAll('\\', '/')
  }
  is_absolute() {
    return path.isAbsolute(this.value)
  }
  exists() {
    return fs.existsSync(this.value)
  }
  is_file() {
    return fs.statSync(this.value, { throwIfNoEntry: false })?.isFile() || false
  }
  is_dir() {
    return fs.statSync(this.value, { throwIfNoEntry: false })?.isDirectory() || false
  }
  is_symlink() {
    return fs.lstatSync(this.value, { throwIfNoEntry: false })?.isSymbolicLink() || false
  }
  is_relative_to(base: any) {
    const rel = path.relative(String(base), this.value)
    return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
  }
  relative_to(base: any) {
    ensure(this.is_relative_to(base), '路径不属于当前目录')
    return Path(path.relative(String(base), this.value))
  }
  stat() {
    const s = fs.statSync(this.value)
    return { st_mtime: s.mtimeMs / 1000, st_size: s.size }
  }
  mkdir(_opt?: Data) {
    fs.mkdirSync(this.value, { recursive: true })
  }
  unlink(opt?: Data) {
    if (opt?.missing_ok && !this.exists()) return
    fs.unlinkSync(this.value)
  }
  read_text(_opt?: Data) {
    return fs
      .readFileSync(this.value, 'utf8')
      .replace(/^\uFEFF/, '')
      .replaceAll('\r\n', '\n')
  }
  read_bytes() {
    return fs.readFileSync(this.value)
  }
  write_text(s: string, _opt?: Data) {
    fs.writeFileSync(this.value, s, { mode: 0o600 })
  }
  open(mode: string, _opt?: Data) {
    return stream(this.value, mode)
  }
  glob(pattern: string) {
    return this.is_dir() ? fs.globSync(pattern, { cwd: this.value }).map((s) => joinPath(this, s)) : []
  }
  rglob(pattern: string): FilePath[] {
    return this.glob('**/' + pattern)
  }
}
export const Path = Object.assign((p: any) => new FilePath(p), { home: () => new FilePath(env.homedir()) })
export const PureWindowsPath = (p: string) => ({ name: path.win32.basename(p) })
export function joinPath(a: any, b: any): FilePath {
  return Path(path.isAbsolute(String(b)) ? String(b) : path.join(String(a), String(b)))
}
function stream(name: string, mode: string) {
  const fd = fs.openSync(name, mode === 'rb' ? 'r' : 'wx', 0o600)
  return {
    name,
    write: (data: string | Buffer) => fs.writeFileSync(fd, data),
    finish: () => fs.closeSync(fd),
  }
}
export const tempfile = {
  gettempdir: env.tmpdir,
  NamedTemporaryFile: (...args: any[]) =>
    stream(path.join(String(args.at(-1).dir), '.rd-' + randomUUID() + '.tmp'), 'x'),
  TemporaryDirectory: ({ prefix }: Data) => {
    const name = fs.mkdtempSync(path.join(env.tmpdir(), prefix))
    return { value: name, finish: () => fs.rmSync(name, { recursive: true, force: true }) }
  },
}
export const scope = (val: any) => ({ value: val.value ?? val, finish: (ok: boolean) => val.finish(ok) })
export const closing = (x: any) => x
export const contextlib = { closing }
export class Connection {
  readonly db: DatabaseSync
  managed = false
  constructor(file: any, opts: Data = {}) {
    const url = opts.uri ? new URL(String(file)) : null
    const filename = url ? fileURLToPath(url) : String(file)
    const mode = url?.searchParams.get('mode')
    if (mode === 'rw' && !fs.existsSync(filename)) throw new ValueError('调度台账不存在')
    this.db = new DatabaseSync(filename, { readOnly: opts.readOnly || mode === 'ro' })
    this.db.exec('PRAGMA busy_timeout=' + Math.trunc((opts.timeout ?? 5) * 1000))
  }
  execute(sql: string, args: any[] = []): any {
    const st = this.db.prepare(sql) as any
    const params = args.map((a) => (typeof a === 'boolean' ? Number(a) : a))
    if (!st.columns().length) {
      const { changes } = st.run(...params)
      return { rowcount: Number(changes) }
    }
    st.setReturnArrays(true)
    const rows: any[] = st.all(...params)
    return Object.assign(rows, { fetchone: () => rows[0] ?? null, fetchall: () => rows })
  }
  commit() {
    if (this.db.isTransaction) this.db.exec('COMMIT')
  }
  rollback() {
    if (this.db.isTransaction) this.db.exec('ROLLBACK')
  }
  finish(ok: boolean) {
    try {
      if (this.managed && ok) this.commit()
      else this.rollback()
    } finally {
      this.db.close()
    }
  }
}
export const sqlite3 = { connect: (file: any, opt?: Data) => new Connection(file, opt) }
export function ledger(home: any, write = false) {
  const f = joinPath(home, 'state.sqlite')
  ensure(f.is_file(), '找不到调度台账')
  const db = new Connection(f, { readOnly: !write, timeout: 10 })
  try {
    db.execute(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
    db.managed = true
    return db
  } catch (e) {
    db.finish(false)
    throw e
  }
}
export const transaction = (home: any) => ledger(home, true)
function command(exe: string, args: string[], timeout: number, environment: NodeJS.ProcessEnv = process.env) {
  const r = spawnSync(exe, args, {
    encoding: 'utf8',
    timeout,
    env: environment,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (r.error) throw new ValueError('本机命令未完成，请先核实执行结果')
  return r
}
export function gitWithStatus(root: any, args: any[], ok: number[]) {
  const vars = { ...process.env }
  for (const k of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) delete vars[k]
  const r = command(
    'git',
    ['--no-optional-locks', '-c', 'core.quotepath=false', '-C', String(root), ...args.map(String)],
    100000,
    vars,
  )
  ensure(
    r.status !== null && ok.includes(r.status),
    'Git ' + args[0] + ' 未完成。核实分支、工作树和实际结果，禁止强制覆盖或重试未知写入',
  )
  return r.stdout.replace(/\n+$/, '')
}
export function git(root: any, ...args: any[]) {
  return gitWithStatus(root, args, [0])
}
export function orca(exe: string | null, ...args: any[]) {
  const selected = process.env.ORCA_CLI_COMMAND
  if (selected && exe) ensure(os.path.normcase(exe) === os.path.normcase(selected), '使用 Orca 指定的 CLI')
  const cmd =
    exe || selected || path.join(process.env.LOCALAPPDATA || '', 'Programs/orca/resources/bin/orca.exe')
  const r = command(cmd, [...args.map(String), '--environment', 'local', '--json'], 45000)
  let doc
  try {
    doc = parse(r.stdout.replace(/^\uFEFF/, ''))
  } catch {
    throw new CliError({ message: '命令未返回有效 JSON' })
  }
  if (r.status || !doc.ok) throw new CliError(doc.error || {})
  return doc.result
}
export function processUsing(dir: any) {
  if (process.platform !== 'win32') return true
  const cmd =
    "$ErrorActionPreference='Stop';$root=$env:RD_CHECK_TREE.Replace('/','\\');$busy=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Replace('/','\\').IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0} | Select-Object -First 1; if($busy){'busy'}else{'free'}"
  const r = command('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], 12000, {
    ...process.env,
    RD_CHECK_TREE: String(dir),
  })
  return r.status !== 0 || r.stdout.trim() !== 'free'
}
// Query only the referenced Windows PIDs, together. Never reuse a PID observation across checks.
export function processStamps(pids: number[]) {
  const ids = [...new Set(pids)]
  const stamps = new Map<number, bigint>()
  if (!ids.length) return stamps
  ensure(
    ids.every((pid) => Number.isInteger(pid) && pid > 0 && pid <= 4294967295),
    '无效 PID',
  )
  const code =
    'Get-Process -Id ' +
    ids.join(',') +
    " -ErrorAction SilentlyContinue | ForEach-Object { if ($_.StartTime){$_.Id.ToString() + '=' + $_.StartTime.ToUniversalTime().ToFileTimeUtc().ToString()} }"
  const r = command('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', code], 6000)
  if (r.status === 0)
    for (const line of r.stdout.trim().split(/\r?\n/)) {
      const m = /^(\d+)=(\d+)$/.exec(line)
      if (m) stamps.set(Number(m[1]), BigInt(m[2]))
    }
  return stamps
}
export function processStamp(pid: number) {
  return processStamps([pid]).get(pid) ?? null
}
