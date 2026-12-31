import { ensure } from './collections'

type Run = (
  exe: string,
  args: string[],
  timeout: number,
  env: NodeJS.ProcessEnv,
) => { status: number | null; stdout: string; stderr: string }
const environment = () => ({ ...process.env, LC_ALL: 'C', TZ: 'UTC' })
const uncertain = '无法核实 macOS 进程启动时间，请核对进程权限。'

// Keep the ledger's integer FILETIME representation. Darwin ps only reports seconds.
export function macStamps(pids: number[], run: Run) {
  const ids = new Set(pids)
  const stamps = new Map<number, bigint>()
  if (!ids.size) return stamps
  ensure(
    [...ids].every((pid) => Number.isInteger(pid) && pid > 0 && pid <= 2147483647),
    '无效 PID',
  )
  const r = run('/bin/ps', ['-p', [...ids].join(','), '-o', 'pid=', '-o', 'lstart='], 6000, environment())
  if (r.status === 1 && !r.stdout.trim() && !r.stderr.trim()) return stamps
  ensure(r.status === 0 && !r.stderr.trim(), uncertain)
  for (const row of r.stdout.trim().split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+([A-Za-z]{3} [A-Za-z]{3}\s+\d{1,2} \d\d:\d\d:\d\d \d{4})$/.exec(row)
    const pid = Number(match?.[1])
    const ms = Date.parse(match?.[2] + ' UTC')
    ensure(ids.has(pid) && !stamps.has(pid) && Number.isFinite(ms), uncertain)
    // Date.parse normalizes impossible dates such as February 31.
    const [weekday, month, day, time, year] = match![2].split(/\s+/)
    ensure(
      new Date(ms).toUTCString() ===
        weekday + ', ' + day.padStart(2, '0') + ' ' + month + ' ' + year + ' ' + time + ' GMT',
      uncertain,
    )
    stamps.set(pid, (BigInt(ms) + 11644473600000n) * 10000n)
  }
  return stamps
}

export function macTreeInUse(dir: string, run: Run) {
  if (!dir.startsWith('/') || dir === '/') return true
  try {
    const ps = run('/bin/ps', ['-axww', '-o', 'pid=', '-o', 'command='], 6000, environment())
    if (ps.status !== 0 || ps.stderr.trim() || !/^\s*\d+\s+\S/.test(ps.stdout)) return true
    const text = ps.stdout.normalize().toLowerCase()
    const root = dir.normalize().toLowerCase()
    const alias = root.replace(/^\/private\/(var|tmp)\//, '/$1/')
    if (text.includes(alias)) return true
    // +D includes descendant files and working directories. Only a clean
    // no-match exit permits reclamation. Never log process arguments.
    const files = run('/usr/sbin/lsof', ['-nP', '-Fp', '+D', dir], 12000, environment())
    return files.status !== 1 || !!files.stdout.trim() || !!files.stderr.trim()
  } catch {
    return true
  }
}
