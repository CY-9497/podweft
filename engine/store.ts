import { macProfile } from '../host/mac'
import { expandSystemPath } from './platform-path'
import { decodeLedger } from './codec'
export { canonicalJson } from './codec'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

export type Row = Record<string, any>
export type Cli = (...args: string[]) => Promise<Row>
export interface Paths {
  home: string
  base: string
  db: string
  cache: string
}
export function locations(profile: string, roaming?: string): Paths {
  const home = expandSystemPath(profile)
  const base = join(home, '.orca-rd')
  const cache =
    roaming === undefined && process.platform === 'darwin'
      ? macProfile(home)
      : join(roaming === undefined ? join(home, 'AppData', 'Roaming') : expandSystemPath(roaming), 'Orca')
  return { home, base, db: join(base, 'state.sqlite'), cache }
}
export interface Job extends Row {
  role: string
  ref?: string
  chat?: string
  resources?: string[]
}
export interface Ticket extends Row {
  nativeNumber?: number
  nativeOwner?: string
  teamScope?: import('./role-binding').TeamScope
  item: number
  title: string
  stage: string
  updated: string
  created?: string
  version?: number
  jobs?: Record<string, Job>
  coordinatorChat?: string
  coordinatorHistory?: string[]
  chats?: Record<string, string>
}
export type EventRow = [string, Row]
export const entries = (v: Row | undefined | null): [string, any][] => Object.entries(v || {})
export const values = (v: Row | undefined | null): any[] => Object.values(v || {})
export const any = (v: unknown) => (v && typeof v === 'object' ? Object.keys(v).length > 0 : !!v)
export const digest = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
export const uid = () => randomUUID().replaceAll('-', '')
export const iso = (stamp = Date.now()) =>
  new Date(stamp)
    .toISOString()
    .replace(/\.000Z$/, 'Z')
    .replace(/(\.\d{3})Z$/, (_, d) => d + '000Z')
    .replace('Z', '+00:00')
export function jsonFile(path: string): Row {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {}
  return {}
}
export function writeFileAtomic(path: string, data: Buffer | string) {
  const tmp = join(dirname(path), '.pw-' + uid() + '.tmp')
  const fd = openSync(tmp, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, data)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(tmp, path)
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
  }
}
export class Store {
  constructor(readonly db: DatabaseSync) {}
  all(sql: string, ...args: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...args)
  }
  one(sql: string, ...args: SQLInputValue[]): Row | undefined {
    return this.db.prepare(sql).get(...args)
  }
  run(sql: string, ...args: SQLInputValue[]) {
    return this.db.prepare(sql).run(...args)
  }
  has(table: string) {
    return !!this.one('SELECT 1 FROM sqlite_master WHERE name=?', table)
  }
  columns(table: 'items' | 'threads' | 'journal_items' | 'agent_session_records') {
    return new Set(this.all('PRAGMA table_info(' + table + ')').map((r) => r.name))
  }
  tickets(): Ticket[] {
    return this.all('SELECT data FROM tickets').map((r) => decodeLedger<Ticket>(r.data))
  }
  put(key: string, value: unknown) {
    this.run('INSERT OR REPLACE INTO config(name,data) VALUES(?,?)', key, JSON.stringify(value))
  }
}
export function withDb<T>(
  path: string,
  work: (db: Store) => T,
  mode: 'read' | 'write' | 'create' = 'read',
  readTimeoutMs = 450,
): T {
  if (mode !== 'create' && !existsSync(path)) throw Error('台账不存在')
  const ro = mode === 'read'
  const con = new DatabaseSync(path, { readOnly: ro })
  try {
    con.exec(
      ro
        ? 'PRAGMA busy_timeout=' + Math.max(0, Math.trunc(readTimeoutMs)) + ';PRAGMA query_only=ON;BEGIN'
        : 'PRAGMA busy_timeout=3000;BEGIN IMMEDIATE',
    )
    const result = work(new Store(con))
    if (result instanceof Promise) throw Error('Database transactions must be synchronous')
    con.exec('COMMIT')
    return result
  } finally {
    con.close()
  }
}
export function createLedgerTables({ db }: Store) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY,data TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS events (token TEXT PRIMARY KEY,item INTEGER,ts TEXT,data TEXT);' +
      'CREATE TABLE IF NOT EXISTS native (id INTEGER PRIMARY KEY,data TEXT,version INTEGER);' +
      'CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY,data TEXT);',
  )
}
export function initialize(p: Paths) {
  mkdirSync(p.base, { recursive: true })
  try {
    closeSync(openSync(p.db, 'wx', 0o600))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return { created: false }
    throw e
  }
  withDb(p.db, createLedgerTables, 'create')
  return { created: true }
}
