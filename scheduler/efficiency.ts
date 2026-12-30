import { join } from 'node:path'
import { CallSignals, suggestions, type SignalCounts } from '../engine/call-signals'
import { orcaProfile } from '../host/cli'
import { decodeLedger } from '../engine/codec'
import { iso, Store } from '../engine/store'
import { Connection, type FilePath } from './runtime'
import { Exit, ValueError } from './collections'
import { ENGINEERS, QA } from './roles'

export const CMD = /^\s*"?(?:[a-z]:[\\/][^"]*?[\\/])?cmd(?:\.exe)?"?\s+(?:\/[dsq]\s+)*\/c\s+(.+)/is
export const PS =
  /\$(?:[a-z_][\p{L}\p{N}_]*|\{[^}]+\})|\b(?:Get-Content|Select-Object|ForEach-Object|Get-ChildItem|Select-String|Where-Object|Set-Location|Get-Item|Test-Path|ConvertFrom-Json)\b/iu
export const BRIDGE = /\b(?:powershell|pwsh)(?:\.exe)?\b/i
export const TIP =
  '同一轮出现 cmd 与 PowerShell 混用。由执行者选择合适的原生工具，禁止重复执行可能已写入的动作。'
export const LEVELS = ['ok', 'record', 'hint', 'lead'] as const
type Level = (typeof LEVELS)[number]
interface Summary {
  level: Level
  batches: number
  errors: number
  firstAlert?: string
}
type Invocation = readonly [when: number | null, cmd: string | null, code: number | null]
type ToolCall = readonly [
  ...Invocation,
  ms: number | null,
  head: string | null,
  state: string | null,
  digest?: string | null,
  bytes?: number | null,
  name?: string,
]
type Kind = 'interpreter' | 'timeout' | 'assertion' | 'script' | 'locator' | 'environment' | 'unclassified'
type Family = Kind | 'test'

export function mismatch(cmd: unknown, code: number | null) {
  if (typeof cmd !== 'string' || (code !== 1 && code !== 255 && code !== 9009)) return false
  const command = CMD.exec(cmd)?.[1]
  return !!command && !BRIDGE.test(command) && PS.test(command)
}
export function classify(events: readonly Invocation[]) {
  return summarize(events.filter(([, cmd, code]) => mismatch(cmd, code)).map(([time]) => time))
}
export function summarize(samples: readonly (number | null)[]): Summary {
  const times = samples.filter((t) => typeof t === 'number').sort((a, b) => a - b)
  const batches: number[] = []
  for (const time of times) {
    const last = batches.at(-1)
    if (last === undefined || time - last > 2000) batches.push(time)
  }
  const first = batches.find((v, i) => i >= 2 && v - batches[i - 2] <= 300000)
  const repeats = batches.some((v, i) => i > 0 && v - batches[i - 1] <= 300000)
  const level = first !== undefined ? 'lead' : repeats ? 'hint' : batches.length ? 'record' : 'ok'
  return {
    level,
    batches: batches.length,
    errors: samples.length,
    ...(first === undefined ? {} : { firstAlert: iso(first) }),
  }
}

const runner =
  /(?:^|[\s;&|"'])(?:node(?:\.exe)?(?:\s+|['"]\s+)|(?:npx|pnpm|bun)\s+(?:exec\s+)?playwright\s+test\b)/i
const reasons: readonly [RegExp, Kind][] = [
  [/timeout|timed out|超时/i, 'timeout'],
  [/AssertionError|ERR_ASSERTION|Scenario failed:\s*assertion/i, 'assertion'],
  [/SyntaxError|ReferenceError|TypeError|ParserError|script-error|regex parse error|parse error/i, 'script'],
  [/strict mode violation|selector|not a valid selector/i, 'locator'],
  [/Cannot find module|browser executable|failed to launch/i, 'environment'],
]
export function category(cmd: string, code: number | null, head: string): [Family, Kind] | [null, null] {
  if (mismatch(cmd, code)) return ['interpreter', 'interpreter']
  if (code === 1 && /(?:^|\W)(?:rg(?:\.exe)?\s|git\s+(?:diff|grep)\s)/i.test(cmd) && !head.trim())
    return [null, null]
  const test = runner.test(cmd) && !/regex parse error/i.test(head)
  const kind = reasons.find(([pattern]) => pattern.test(head))?.[1] ?? 'unclassified'
  return [test ? 'test' : kind, kind]
}

export const BUILD =
  /(?:^|[\s\\/'";&|])(?<tool>mvnw?(?:\.cmd)?|\$(?:maven|mvn)|(?:pnpm|npm|bun|yarn)(?:\.cmd)?|gradlew?(?:\.bat)?|dotnet)[\\'"]*\s+(?<args>[^\r\n;|>]+)/gi
export const GOAL = /(?:^|\s)(?:clean|test|verify|package|install|compile|build|typecheck)(?:\s|$)/i

// Include filters and goals so unrelated builds do not count as repetitions.
export function build_key(cmd: unknown): [string, string] | null {
  if (typeof cmd !== 'string') return null
  for (const match of cmd.matchAll(BUILD)) {
    if (!match.groups) continue
    let tool = match.groups.tool.toLowerCase().replace(/\.(?:cmd|bat)$/, '')
    const args = match.groups.args
      .trim()
      .replace(/^['"]+|['"]+$/g, '')
      .replace(/\s+(?:\d|\*|&{1,2})$/, '')
      .replace(/^['" ]+|['" ]+$/g, '')
    if (!GOAL.test(args)) continue
    if (tool.startsWith('$')) {
      const binding = new RegExp('\\$' + tool.slice(1) + '\\s*=[^;\\r\\n]*\\bmvnw?(?:\\.cmd)?\\b', 'i')
      if (!binding.test(cmd.slice(0, match.index))) continue
      tool = 'mvn'
    }
    return [tool, args]
  }
  return null
}

export const COST_TIP =
  '同一耗时构建或测试在本次派工重复至少三次，合计至少两分钟。核对中间改动和新假设，优先定向检查。保留项目规定的完整验证。'
interface Cost {
  count: number
  ms: number
}
interface Stats extends Summary {
  signals: SignalCounts
  family: Family | null
  groups: Partial<Record<Kind, number>>
  calls: number
  failedCalls: number
  knownFailedMs: number
  unknownDuration: number
  repeatedBuild?: Cost
}
export function aggregate(rows: Iterable<ToolCall>): Stats {
  const signals = new CallSignals()
  const groups: Stats['groups'] = {},
    samples = new Map<Family, (number | null)[]>(),
    costly = new Map<string, Cost>()
  let calls = 0,
    failedCalls = 0,
    knownFailedMs = 0,
    unknownDuration = 0
  for (const [when, cmd, rc, ms, head, state, digest, bytes, name] of rows) {
    signals.record({ command: cmd, code: rc, ms, state, digest, bytes, name })
    calls++
    if (state === 'running' || state === 'cancelled' || state === 'canceled') continue
    if (typeof ms === 'number' && ms >= 20000) {
      const key = build_key(cmd)
      if (key) {
        const id = JSON.stringify(key)
        const cost = costly.get(id) ?? { count: 0, ms: 0 }
        cost.count++
        cost.ms += ms
        costly.set(id, cost)
      }
    }
    if ((rc === 0 || rc === null) && state !== 'failed') continue
    failedCalls++
    if (typeof ms === 'number' && ms > 0) knownFailedMs += ms
    else unknownDuration++
    const [family, kind] = category(cmd || '', rc, head || '')
    if (!family) continue
    groups[kind] = (groups[kind] ?? 0) + 1
    if (family === 'unclassified') continue
    const times = samples.get(family) ?? []
    times.push(when)
    samples.set(family, times)
  }
  let top = summarize([]),
    family: Family | null = null
  for (const [name, times] of samples) {
    const summary = summarize(times)
    const rank = LEVELS.indexOf(summary.level) - LEVELS.indexOf(top.level)
    if (rank > 0 || (rank === 0 && summary.errors > top.errors)) {
      top = summary
      family = name
    }
  }
  const repeatedBuild = [...costly.values()]
    .filter((c) => c.count >= 3 && c.ms >= 120000)
    .sort((a, b) => b.count - a.count || b.ms - a.ms)[0]
  return {
    ...top,
    signals: signals.counts(),
    family,
    groups,
    calls,
    failedCalls,
    knownFailedMs,
    unknownDuration,
    ...(repeatedBuild ? { repeatedBuild } : {}),
  }
}

export function advice(stats: { family?: string | null }) {
  if (stats.family === undefined || stats.family === 'interpreter') return TIP
  if (stats.family === 'test')
    return '同一轮多批测试工具失败。先定位失败组、页面实际状态和首个异常。仅定向复测，保留原断言，最终同版回归。'
  return '同类异常重复出现。核对首错和实际环境，先验证最小步骤，不重放不确定的写入。'
}

const journalQuery =
  "SELECT json_extract(payload_json,'$.observedAt')," +
  " json_extract(payload_json,'$.body.input.command')," +
  " json_extract(payload_json,'$.body.exitCode'),json_extract(payload_json,'$.body.durationMs')," +
  " substr(json_extract(payload_json,'$.body.output.head'),1,512),json_extract(payload_json,'$.body.state')" +
  ",json_extract(payload_json,'$.body.output.digest'),json_extract(payload_json,'$.body.output.byteLength'),json_extract(payload_json,'$.body.name')" +
  " FROM journal_items WHERE session_id=? AND kind='tool-call' AND hidden=0 AND json_valid(payload_json)" +
  " AND json_extract(payload_json,'$.observedAt') BETWEEN ? AND ? ORDER BY 1"
function milliseconds(stamp: string) {
  const time = Date.parse(stamp)
  if (!Number.isFinite(time)) throw new ValueError('日期格式不正确')
  return time
}
export function probe(
  chat?: string | null,
  since?: string | null,
  until?: string | null,
  path?: FilePath | null,
) {
  if (!chat || !since) return null
  try {
    const lo = milliseconds(since),
      hi = until ? milliseconds(until) + 999 : 2 ** 62
    const filename = path?.resolve() ?? join(orcaProfile(), 'agent-session-domain.db')
    const con = new Connection(filename, { readOnly: true, timeout: 0.12 })
    try {
      con.execute('PRAGMA query_only=ON')
      const rows: ToolCall[] = con.execute(journalQuery, [chat.replace(/^orca_session_id:/, ''), lo, hi])
      return aggregate(rows)
    } finally {
      con.finish(false)
    }
  } catch (error) {
    if (error instanceof Exit) throw error
    return null
  }
}

interface Job {
  role: string
  ref?: string
  chat?: string
  since?: string
  progressAt?: string
  jointCheck?: boolean
  development?: boolean
  costHint?: Cost & { role: string; advice: string }
  performanceAdvice?: string[]
  shellHealth?: Stats
}
export function progress_hint(job: Job, now?: { valueOf(): number } | null) {
  if (!job.ref || !job.progressAt) return null
  const elapsed = (now?.valueOf() ?? Date.now()) - milliseconds(job.progressAt)
  const minutes = Math.floor(elapsed / 60000)
  if (ENGINEERS.has(job.role) && (job.jointCheck || job.development) && minutes >= 15)
    return {
      minutes,
      advice: '开发或联调十五分钟未更新。核实已有差异、定向结果或具体阻塞，长构建按实际进度判断，无须重派。',
    }
  if (job.role === QA && minutes >= 5)
    return { minutes, advice: '超过五分钟没有新检查点。核实主路径进展和阻塞，不重复派工、不自动中断。' }
  return null
}

// Signal only on severity changes within an assignment. No scheduled work.
export function observe(job: Job) {
  const stats = probe(job.chat, job.since)
  if (!stats) return null
  let cost = null
  if (stats.repeatedBuild && job.development && !job.costHint) {
    cost = { role: job.role, advice: COST_TIP, ...stats.repeatedBuild }
    job.costHint = cost
  }
  const insights = suggestions(stats.signals)
  const newHints = insights.filter((x) => !job.performanceAdvice?.includes(x))
  if (newHints.length) {
    job.performanceAdvice = insights
    cost ??= { role: job.role, advice: newHints.join(''), signals: stats.signals }
  }
  if (!stats.errors) return cost
  const prev = job.shellHealth?.level ?? 'ok'
  job.shellHealth = stats
  if ((stats.level === 'hint' || stats.level === 'lead') && stats.level !== prev)
    return { role: job.role, advice: advice(stats), ...stats }
  return cost
}

interface Event {
  op: 'reserve' | 'attach' | 'release'
  job: string
  role?: string
  chat?: string
  ref?: string
}
interface Attempt {
  since: string
  role: string | null
  chat?: string
  ref?: string
  until?: string
}
export function report(db: Connection, t: { item: number }) {
  const pending = new Map<string, Attempt>(),
    runs: Attempt[] = []
  const events = new Store(db.db).all(
    "SELECT ts,data FROM events WHERE item=? AND json_extract(data,'$.op') in ('reserve','attach','release') ORDER BY rowid",
    t.item,
  )
  for (const { ts, data } of events) {
    const { op, job, role, chat, ref } = decodeLedger<Event>(data)
    const current = pending.get(job)
    if (op === 'reserve') pending.set(job, { role: role ?? null, since: ts })
    else if (current && op === 'attach') Object.assign(current, { chat, ref })
    else if (current && op === 'release') {
      pending.delete(job)
      if (current.ref && current.ref === ref) runs.push({ ...current, until: ts })
    }
  }
  runs.push(...[...pending.values()].filter((r) => r.ref))
  const attempts = runs.map(({ role, since, until, chat }) => ({
    role,
    since,
    ...(until ? { until } : {}),
    signal: probe(chat, since, until),
  }))
  return {
    item: t.item,
    attempts,
    coverage: attempts.filter((r) => r.signal !== null).length,
    timing:
      '按派工统计各类失败。batches 与 errors 对应最高级别一组，knownFailedMs 是有记录的失败调用耗时总和，不是可节省的墙钟时间。',
  }
}
