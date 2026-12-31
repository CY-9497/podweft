import { macTreeInUse, macStamps } from './mac-process'
import { runOrcaSync } from '../host/cli'
import { decodeLedger } from '../engine/codec'
import type { FilePath } from './paths'
export { Path, joinPath, FilePath, temporaryDirectory } from './paths'
export { Connection, ledger, transaction } from './ledger-connection'
import * as fs from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { ensure, ValueError } from './collections'
export * from './collections'
export * from './strings'

type Data = Record<string, unknown>
export const entryFile = typeof __filename === 'string' ? __filename : process.argv[1]
export function UUID(v: string) {
  const hex = v.replaceAll('-', '').toLowerCase()
  ensure(/^[0-9a-f]{32}$/.test(hex), '无效的会话 ID')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5')
}
export const stdin = { read: () => fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '') }
export const print = (text: string) => process.stdout.write(text + '\n')
export function fileDigest(paths: readonly (FilePath | string)[]) {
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
export const parse = <T = Data>(raw: string) => decodeLedger<T>(raw)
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
export function gitWithStatus(root: FilePath | string, args: unknown[], ok: number[]) {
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
export function git(root: FilePath | string, ...args: unknown[]) {
  return gitWithStatus(root, args, [0])
}
export function orca(exe: string | null, ...args: unknown[]) {
  return runOrcaSync(exe, args.map(String), parse)
}
export function processUsing(dir: FilePath | string) {
  if (process.platform === 'darwin') return macTreeInUse(String(dir), command)
  if (process.platform !== 'win32') return true
  const cmd =
    "$ErrorActionPreference='Stop';$root=$env:RD_CHECK_TREE.Replace('/','\\');$busy=Get-CimInstance Win32_Process | Where-Object {$_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Replace('/','\\').IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0} | Select-Object -First 1; if($busy){'busy'}else{'free'}"
  const r = command('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], 12000, {
    ...process.env,
    RD_CHECK_TREE: String(dir),
  })
  return r.status !== 0 || r.stdout.trim() !== 'free'
}
// Query only the referenced PIDs, together. Never reuse a PID observation across checks.
export function processStamps(pids: number[]) {
  if (process.platform === 'darwin') return macStamps(pids, command)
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
