import {
  readFileSync,
  readdirSync,
  mkdirSync,
  realpathSync,
  statSync,
  openSync,
  readSync,
  closeSync,
} from 'node:fs'
import { join, relative, isAbsolute, basename, dirname } from 'node:path'
import { homedir } from 'node:os'
import { CallSignals } from './call-signals'
import { gunzipSync } from 'node:zlib'
import { type Row, type Store, type Paths, withDb, digest, iso, jsonFile, writeFileAtomic } from './store'

export type Links = Map<string, Set<number>>
export type Closed = Map<number, [string | undefined, string]>
export function saveCache(path: string, data: Row) {
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileAtomic(path, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}
const number = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null)
function* reverseLines(path: string) {
  const fd = openSync(path, 'r')
  try {
    let end = statSync(path).size,
      tail = Buffer.alloc(0)
    while (end > 0) {
      const size = Math.min(end, 65536)
      end -= size
      const chunk = Buffer.alloc(size)
      if (readSync(fd, chunk, 0, size, end) !== size) return
      let finish = chunk.length
      for (let i = chunk.length - 1; i >= 0; i--)
        if (chunk[i] === 10) {
          if (tail.length || chunk.subarray(i + 1, finish).includes('"token_count"'))
            yield Buffer.concat([chunk.subarray(i + 1, finish), tail])
          finish = i
          tail = Buffer.alloc(0)
        }
      tail = Buffer.concat([chunk.subarray(0, finish), tail])
    }
    yield tail
  } finally {
    closeSync(fd)
  }
}
function breakdown(root: string, file: string, key: string, folder: string): Row {
  if (!file) return {}
  try {
    const path = realpathSync(file.replace(/^\\\\\?\\/, ''))
    if (
      !basename(path).endsWith('-' + key + '.jsonl') ||
      !['sessions', 'archived_sessions'].some((d) => {
        const name = relative(join(realpathSync(root), d), path)
        return !!name && !isAbsolute(name) && !name.startsWith('..')
      })
    )
      return {}
    const st = statSync(path, { bigint: true }),
      stamp = st.size + ':' + st.mtimeNs
    const cache = join(folder, 'logs', digest(path + '\0' + key) + '.json')
    const old = jsonFile(cache)
    if (old.stamp === stamp && old.counts) return old.counts
    for (const line of reverseLines(path)) {
      if (!line.includes('"token_count"')) continue
      try {
        const { type, payload } = JSON.parse(line.toString())
        if (type !== 'event_msg' || payload?.type !== 'token_count') continue
        const v = payload.info.total_token_usage
        const counts = {
          total: number(v.total_tokens),
          inputs: number(v.input_tokens),
          cached: number(v.cached_input_tokens),
          outputs: number(v.output_tokens),
          reasoning: number(v.reasoning_output_tokens),
        }
        if (!counts.total) continue
        saveCache(cache, { stamp, counts })
        return counts
      } catch {}
    }
  } catch {}
  return {}
}
function provider(home: string, keys: string[], folder: string) {
  const result = new Map<string, Row>()
  if (!keys.length) return result
  const roots = new Set<string>()
  try {
    for (const r of readdirSync(home)) if (r.startsWith('.codex')) roots.add(join(home, r))
  } catch {}
  const extras = jsonFile(join(home, '.orca-rd', 'podweft-usage.json')).roots
  if (Array.isArray(extras))
    for (const p of extras) if (typeof p === 'string' && isAbsolute(p) && !/^[/\\]{2}/.test(p)) roots.add(p)
  if (home === homedir() && process.env.CODEX_HOME) roots.add(process.env.CODEX_HOME)
  for (const root of roots) {
    let names: string[]
    try {
      names = readdirSync(root).filter((n) => /^state_.*\.sqlite$/.test(n))
    } catch {
      continue
    }
    for (const name of names)
      try {
        const rows = withDb(join(root, name), (db) => {
          const column = db.columns('threads').has('rollout_path') ? 'rollout_path' : 'NULL'
          const rows: Row[] = []
          for (let i = 0; i < keys.length; i += 500) {
            const part = keys.slice(i, i + 500)
            rows.push(
              ...db.all(
                'SELECT id,tokens_used,' +
                  column +
                  ' AS path FROM threads WHERE id IN (' +
                  part.map(() => '?').join(',') +
                  ')',
                ...part,
              ),
            )
          }
          return rows
        })
        for (const r of rows) {
          const total = number(r.tokens_used) || 0
          let row = breakdown(root, r.path, r.id, folder)
          if (total > (row.total || 0)) row = { total }
          if (!row.total) continue
          row.source = total === row.total ? 'Codex 索引' : 'Codex 用量日志'
          const old = result.get(r.id)
          if (
            !old ||
            row.total > old.total ||
            (row.total === old.total && Object.keys(row).length > Object.keys(old).length)
          )
            result.set(r.id, row)
        }
      } catch {}
  }
  return result
}
// Only timestamps leave the journal. Keep these out of the panel payload and token snapshots.
export type TurnWindow = [number, number | null]
function executionWindows(db: Store, chat: string) {
  const rows = db.all(
    "SELECT json_extract(payload_json,'$.body.startedAt') start, json_extract(payload_json,'$.body.completedAt') finish, json_extract(payload_json,'$.body.state') state FROM journal_items WHERE session_id=? AND kind='turn' AND json_valid(payload_json) ORDER BY start",
    chat,
  )
  const windows: TurnWindow[] = []
  for (const [i, { start, finish, state }] of rows.entries()) {
    if (!Number.isSafeInteger(start) || start <= 0) continue
    if (Number.isSafeInteger(finish) && finish >= start) windows.push([start, finish])
    else if (state === 'running' && i === rows.length - 1) windows.push([start, null])
  }
  return { windows, incomplete: windows.length !== rows.length }
}

function activity(db: Store, chat: string) {
  const signals = new CallSignals()
  const seen = new Set<string>()
  let failed = 0,
    reads = 0,
    repeat = 0
  const stats = db.one(
    "SELECT count(*) n,sum(kind='tool-call') tools,sum(kind='turn') turns,MAX(CASE WHEN kind='turn' AND json_valid(payload_json) THEN json_extract(payload_json,'$.body.contextUsage.used.usedTokens') END) peak FROM journal_items WHERE session_id=? AND kind in ('tool-call','turn')",
    chat,
  )
  if (!stats?.n) return
  const sql =
    "SELECT json_extract(payload_json,'$.body.name') name,json_extract(payload_json,'$.body.state') state,json_extract(payload_json,'$.body.exitCode') code,json_extract(payload_json,'$.body.input') raw,json_extract(payload_json,'$.body.output.digest') hash,json_extract(payload_json,'$.body.output.byteLength') bytes,json_extract(payload_json,'$.body.durationMs') ms FROM journal_items WHERE session_id=? AND kind='tool-call' AND json_valid(payload_json) ORDER BY json_extract(payload_json,'$.observedAt')"
  for (const { name, state, code, raw, hash, bytes, ms } of db.db.prepare(sql).iterate(chat)) {
    if (state === 'failed' || (Number.isInteger(code) && code !== 0)) failed++
    let command = typeof raw === 'string' ? raw : ''
    try {
      command = JSON.parse(command)?.command || ''
    } catch {}
    signals.record({
      name,
      command,
      code: typeof code === 'number' ? code : null,
      state: typeof state === 'string' ? state : null,
      ms: typeof ms === 'number' ? ms : null,
      bytes: typeof bytes === 'number' ? bytes : null,
      digest: typeof hash === 'string' ? hash : null,
    })
    if (typeof raw !== 'string') continue
    if (
      name !== 'read' &&
      !(
        name === 'shell' &&
        typeof command === 'string' &&
        /(?:^|[\s;|"'])(Get-Content|cat|type|more|head|tail|sed\s+-n)\s/i.test(command)
      )
    )
      continue
    reads++
    const key = digest(raw)
    if (seen.has(key)) repeat++
    seen.add(key)
  }
  return {
    tools: stats.tools,
    turns: stats.turns,
    peak: number(stats.peak),
    failed,
    reads,
    repeat,
    signals: signals.counts(),
  }
}
function add(m: Map<string, Set<string>>, k: string, v: string) {
  if (!m.has(k)) m.set(k, new Set())
  m.get(k)!.add(v)
}
// Preserve version-2 snapshot keys even after an Orca chat is removed.
const stampPart = (v?: string) => (v == null ? 'None' : "'" + v + "'")
export function frozenKey(item: number, range: [string | undefined, string], chat: string) {
  return digest('(' + item + ', (' + range.map(stampPart).join(', ') + "), '" + chat + "')")
}
export function usage(p: Paths, links: Links, closed: Closed, focus?: number) {
  const stats = new Map<string, Row>(),
    ids = new Map<string, Set<string>>(),
    owners = new Map<string, Set<string>>()
  const folder = join(p.base, 'podweft-usage')
  const filtered = [...links].filter(([, items]) => focus === undefined || items.has(focus))
  if (!filtered.length) return { stats, at: null }
  try {
    withDb(join(p.cache, 'agent-session-domain.db'), (db) => {
      const cols = db.columns('journal_items'),
        hasRecords = db.has('agent_session_records')
      for (const { chat, k } of db.all(
        'SELECT DISTINCT session_id chat,codex_thread_id k FROM journal_items WHERE codex_thread_id IS NOT NULL',
      )) {
        if (!k) continue
        add(owners, k, chat)
        if (links.has(chat)) add(ids, chat, k)
      }
      for (const [chat, items] of filtered) {
        const s: Row = { gap: '该会话没有可读取的 Orca 运行记录' }
        if (items.size !== 1) s.gap = '同一会话关联多个需求，暂不归属'
        else {
          if (cols.has('kind') && cols.has('payload_json')) {
            s.activity = activity(db, chat)
            if (focus !== undefined) s.execution = executionWindows(db, chat)
            if (s.activity) s.gap = '已有活动记录，缺少 Codex 线程关联'
          }
          if (ids.has(chat)) s.gap = '已关联线程，Orca 用量缓存不可用'
        }
        if (hasRecords) {
          const r = db.one(
            "SELECT json_extract(record_json,'$.lastTurn.state') state,json_extract(record_json,'$.lastTurn.outcome') outcome FROM agent_session_records WHERE session_id=?",
            chat,
          )
          if (r)
            s.state =
              ({ success: '上一轮已结束', failure: '上一轮失败', cancellation: '上一轮已取消' } as Row)[
                r.outcome
              ] || (['running', 'active'].includes(r.state) ? '执行中' : '已关联')
        }
        stats.set(chat, s)
      }
    })
  } catch {
    stats.clear()
    ids.clear()
    owners.clear()
  }
  const now = iso(),
    byHash = new Map([...owners].map(([k, v]) => [digest(k), v]))
  const wanted = new Map<string, string[]>(),
    frozen = new Map<string, Row>(),
    paths = new Map<string, string>()
  for (const [chat, items] of filtered) {
    if (items.size !== 1) continue
    const [item] = items,
      keys = [...(ids.get(chat) || [])]
    const range = closed.get(item)
    if (range) {
      const path = join(folder, 'closed', frozenKey(item, range, chat) + '.json')
      paths.set(chat, path)
      const old = jsonFile(path)
      if (
        old.version === 2 &&
        old.usage &&
        Array.isArray(old.keys) &&
        old.keys.length &&
        old.keys.every((h: string) => {
          const s = byHash.get(h)
          return !s || (s.size === 1 && s.has(chat))
        })
      ) {
        frozen.set(chat, old)
        if (
          !keys.length ||
          (keys.length === old.keys.length &&
            keys.every((k) => old.keys.includes(digest(k))) &&
            focus === undefined &&
            !old.usage.partial &&
            old.usage.inputs != null)
        )
          continue
      }
    }
    if (keys.length) wanted.set(chat, keys)
  }
  const unique = new Set([...wanted.values()].flat().filter((k) => owners.get(k)?.size === 1))
  const indexed = provider(p.home, [...unique], folder),
    cache = new Map<string, Row>()
  if (unique.size)
    try {
      const raw = readFileSync(join(p.cache, 'orca-codex-usage.json'))
      for (const r of JSON.parse((raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw) : raw).toString())
        .sessions)
        if (unique.has(r.sessionId)) cache.set(r.sessionId, r)
    } catch {}
  for (const [chat, keys] of wanted) {
    const rows: Row[] = [],
      s = stats.get(chat)!
    for (const key of keys) {
      if (!unique.has(key)) continue
      const v = cache.get(key) || {}
      const fallback: Row = {
        total: number(v.totalTokens),
        cached: number(v.totalCachedInputTokens),
        inputs: number(v.totalInputTokens),
        outputs: number(v.totalOutputTokens),
        reasoning: number(v.totalReasoningOutputTokens),
        source: 'Orca 缓存',
      }
      let row = indexed.get(key) || fallback
      if ((fallback.total || 0) > (row.total || 0)) row = fallback
      if (!row.total) continue
      if (row.total === fallback.total) for (const k in fallback) row[k] ??= fallback[k]
      rows.push(row)
    }
    if (!rows.length) {
      s.gap = keys.some((k) => !unique.has(k))
        ? '线程跨会话复用，无法单独归属'
        : '已有线程关联，本地用量来源未收录这个线程'
      continue
    }
    const u: Row = {
      partial: rows.length !== keys.length,
      sources: [...new Set(rows.map((r) => r.source))].sort(),
    }
    for (const k of ['total', 'inputs', 'outputs', 'cached', 'reasoning'])
      u[k] = rows.every((r) => r[k] != null) ? rows.reduce((n, r) => n + r[k], 0) : null
    s.usage = u
    const path = paths.get(chat)
    if (path) {
      const old = frozen.get(chat)
      if (old && old.usage.total > u.total) continue
      if (
        old &&
        Object.keys(u).every((k) => JSON.stringify(old.usage[k]) === JSON.stringify(u[k])) &&
        JSON.stringify(old.activity) === JSON.stringify(s.activity)
      )
        continue
      const record = {
        version: 2,
        keys: keys.map(digest).sort(),
        usage: u,
        activity: s.activity ?? null,
        at: now,
      }
      if (saveCache(path, record)) frozen.set(chat, record)
      else frozen.delete(chat)
    }
  }
  for (const [chat, r] of frozen) {
    const live = stats.get(chat)
    const activity =
      live?.activity && (!r.activity || live.activity.tools >= r.activity.tools) ? live.activity : r.activity
    stats.set(chat, { ...live, usage: { ...r.usage, snapshot: r.at }, activity })
  }
  return { stats, at: [...stats.values()].some((s) => s.usage) ? now : null }
}
