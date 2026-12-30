import { it, expect } from 'vitest'
import { join } from 'node:path'
import { mkdirSync, writeFileSync, renameSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { sandbox } from './fixture'
import { type Row, withDb, digest } from '../engine/store'
import { usage, type Closed, frozenKey } from '../engine/usage'

const links = new Map([['chat-a', new Set([1])]])
const closed: Closed = new Map([[1, ['created', 'closed']]])
function setup() {
  const p = sandbox()
  const journal = join(p.cache, 'agent-session-domain.db')
  withDb(
    journal,
    (db) => {
      db.db.exec('CREATE TABLE journal_items(session_id,codex_thread_id,kind,payload_json)')
      for (let i = 0; i < 2; i++)
        db.run(
          "INSERT INTO journal_items VALUES ('chat-a','thread-a','tool-call',?)",
          JSON.stringify({
            body: { name: 'shell', state: 'failed', exitCode: 1, input: { command: 'Get-Content example' } },
          }),
        )
      db.run(
        "INSERT INTO journal_items VALUES ('chat-a','thread-a','turn',?)",
        JSON.stringify({ body: { contextUsage: { used: { usedTokens: 321 } } } }),
      )
    },
    'create',
  )
  const lookup = (range: Closed = new Map()): Row => usage(p, links, range, 1).stats.get('chat-a') || {}
  function add(dir: string, total: number, log = true) {
    const root = join(p.home, dir),
      path = join(root, 'sessions', 'rollout-x-thread-a.jsonl')
    mkdirSync(join(root, 'sessions'), { recursive: true })
    if (log) {
      const line = (n: number) =>
        JSON.stringify({
          type: 'event_msg',
          payload: {
            type: 'token_count',
            info: {
              total_token_usage: {
                total_tokens: n,
                input_tokens: 90,
                cached_input_tokens: 60,
                output_tokens: 10,
                reasoning_output_tokens: 4,
              },
            },
          },
        })
      writeFileSync(path, line(5) + '\n' + line(100) + '\n' + 'x'.repeat(96000) + '\n{"token_count":')
    }
    withDb(
      join(root, 'state_8.sqlite'),
      (db) => {
        db.db.exec('CREATE TABLE threads(id,tokens_used,rollout_path)')
        db.run("INSERT INTO threads VALUES ('thread-a',?,?)", total, path)
      },
      'create',
    )
    return root
  }
  function cache(n: number) {
    writeFileSync(
      join(p.cache, 'orca-codex-usage.json'),
      gzipSync(JSON.stringify({ sessions: [{ sessionId: 'thread-a', totalTokens: n }] })),
    )
  }
  return { p, journal, lookup, add, cache }
}
it('counts one thread across profiles and falls back to the latest complete log', () => {
  const { lookup, add, cache } = setup()
  add('.codex', 100)
  add('.codex-other', 96)
  cache(80)
  expect(lookup()).toMatchObject({
    usage: { total: 100, inputs: 90, cached: 60, outputs: 10, reasoning: 4 },
    activity: { failed: 2, reads: 2, repeat: 1, peak: 321 },
  })
  expect(lookup()).toEqual(lookup())
})
it('never reports context occupancy as token consumption', () => {
  const { lookup, add, p } = setup()
  const root = add('custom', 123, false)
  expect(lookup().usage).toBeUndefined()
  writeFileSync(join(p.base, 'podweft-usage.json'), JSON.stringify({ roots: [root] }))
  expect(lookup().usage).toMatchObject({ total: 123, inputs: null })
})
it('refreshes a closed snapshot when final reporting appends calls after the verdict', () => {
  const { lookup, add, journal, p } = setup()
  add('.codex', 100)
  expect(lookup(closed).activity.tools).toBe(2)
  withDb(
    journal,
    (db) => db.run("INSERT INTO journal_items VALUES('chat-a','thread-a','tool-call','{}')"),
    'write',
  )
  expect(lookup(closed).activity.tools).toBe(3)
  renameSync(journal, join(p.cache, 'closed.db'))
  expect(lookup(closed).activity.tools).toBe(3)
})
it('prefers newer totals and keeps unknown breakdowns empty', () => {
  const { lookup, add, cache } = setup()
  add('.codex', 80)
  expect(lookup().usage.total).toBe(100)
  add('.codex-alt', 120)
  expect(lookup().usage).toMatchObject({ total: 120, inputs: null })
  cache(140)
  expect(lookup().usage).toMatchObject({ total: 140, sources: ['Orca 缓存'] })
})
it('reads v2 closed records after the corresponding session has disappeared', () => {
  const { p, journal, lookup, add } = setup()
  add('.codex', 100)
  expect(lookup(closed).usage.total).toBe(100)
  const key = frozenKey(1, ['created', 'closed'], 'chat-a')
  expect(key).toBe(digest("(1, ('created', 'closed'), 'chat-a')"))
  const file = join(p.base, 'podweft-usage', 'closed', key + '.json')
  const saved = readFileSync(file, 'utf8')
  expect(saved).not.toMatch(/thread-a|Get-Content/)
  renameSync(journal, journal + '.gone')
  expect(lookup(closed).usage.total).toBe(100)
  expect(lookup().usage).toBeUndefined()
})
it('excludes ambiguous sessions including previously frozen counts', () => {
  const { p, journal, lookup, add } = setup()
  add('.codex', 100)
  lookup(closed)
  withDb(journal, (db) => db.run("INSERT INTO journal_items VALUES('other','thread-a','turn','{}')"), 'write')
  expect(lookup(closed).usage).toBeUndefined()
  expect(usage(p, new Map([['chat-a', new Set([1, 2])]]), closed).stats.get('chat-a')?.usage).toBeUndefined()
})
